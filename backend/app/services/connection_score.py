"""Transparent, explainable Family Connection Score (never rewards raw call duration)."""

from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import (
    CallParticipant,
    CallRoom,
    ConnectionActivityEvent,
    Conversation,
    FamilyMember,
    FamilyMemory,
    FamilyQuest,
    Message,
    UserSettings,
    WeeklyLearningActivity,
)


def current_week_key(d: date | None = None) -> str:
    ref = d or date.today()
    iso_year, iso_week, _ = ref.isocalendar()
    return f"{iso_year}-W{iso_week:02d}"


def previous_week_key(d: date | None = None) -> str:
    ref = (d or date.today()) - timedelta(days=7)
    return current_week_key(ref)


async def record_connection_event(
    db: AsyncSession,
    *,
    circle_id: str,
    user_id: str,
    event_type: str,
    ref_id: str | None = None,
    verification: str = "verified",
) -> None:
    """Record voluntary connection activity unless user opted out in privacy settings."""
    us = await db.get(UserSettings, user_id)
    if us is not None and not us.track_connection_activity:
        return
    wk = current_week_key()
    # Deduplicate identical (circle, user, event_type, ref_id) in same week.
    if ref_id:
        existing = (
            await db.execute(
                select(ConnectionActivityEvent.id).where(
                    ConnectionActivityEvent.circle_id == circle_id,
                    ConnectionActivityEvent.user_id == user_id,
                    ConnectionActivityEvent.event_type == event_type,
                    ConnectionActivityEvent.ref_id == ref_id,
                )
            )
        ).scalar_one_or_none()
        if existing is not None:
            return
    db.add(
        ConnectionActivityEvent(
            circle_id=circle_id,
            user_id=user_id,
            event_type=event_type,
            ref_id=ref_id,
            verification=verification,
            week_key=wk,
        )
    )


def _score_from_counts(
    *,
    calls_completed: int,
    voice_messages: int,
    members_participated: int,
    total_members: int,
    activities_completed: int,
    memories_contributed: int,
) -> tuple[int, dict[str, int]]:
    """Explainable 0–100 formula: breadth & meaningful participation, zero duration bonus."""
    denom = max(1, total_members)
    pts_breadth = min(25, round((members_participated / denom) * 25))
    pts_calls = min(25, calls_completed * 8)  # 3+ calls maxes this pillar (duration ignored!)
    pts_voice = min(20, voice_messages * 4)  # 5+ voice messages maxes this pillar
    pts_activities = min(15, activities_completed * 5)  # 3+ quests/learning maxes this pillar
    pts_memories = min(15, memories_contributed * 5)  # 3+ approved memories maxes this pillar
    total = min(100, pts_breadth + pts_calls + pts_voice + pts_activities + pts_memories)
    return total, {
        "membersBreadth": pts_breadth,
        "completedCalls": pts_calls,
        "voiceMessages": pts_voice,
        "activitiesCompleted": pts_activities,
        "memoriesContributed": pts_memories,
    }


async def compute_weekly_connection_score(db: AsyncSession, circle_id: str) -> dict[str, object]:
    wk = current_week_key()
    prev_wk = previous_week_key()

    total_members = int(
        (
            await db.execute(
                select(func.count(FamilyMember.id)).where(
                    FamilyMember.circle_id == circle_id, FamilyMember.status == "active"
                )
            )
        ).scalar_one()
        or 1
    )

    events_cur = (
        await db.execute(
            select(ConnectionActivityEvent).where(
                ConnectionActivityEvent.circle_id == circle_id,
                ConnectionActivityEvent.week_key == wk,
            )
        )
    ).scalars().all()
    events_prev = (
        await db.execute(
            select(ConnectionActivityEvent).where(
                ConnectionActivityEvent.circle_id == circle_id,
                ConnectionActivityEvent.week_key == prev_wk,
            )
        )
    ).scalars().all()

    def tally(evts: list[ConnectionActivityEvent]) -> dict[str, int]:
        call_keys = {e.ref_id or e.id for e in evts if e.event_type == "call_completed"}
        return {
            "calls": len(call_keys),
            "voice": sum(1 for e in evts if e.event_type == "voice_message"),
            "activities": sum(1 for e in evts if e.event_type in ("quest_completed", "ask_grandma_completed")),
            "memories": sum(1 for e in evts if e.event_type == "memory_approved"),
            "chains": sum(1 for e in evts if e.event_type == "chain_forwarded"),
            "members": len({e.user_id for e in evts}),
        }

    cur_t = tally(list(events_cur))
    prev_t = tally(list(events_prev))

    # Count only real completed calls with at least 2 joined participants for milestones.
    ended_call_ids = list(
        (
            await db.execute(
                select(CallRoom.id).where(CallRoom.circle_id == circle_id, CallRoom.status == "ended")
            )
        )
        .scalars()
        .all()
    )
    all_calls = 0
    if ended_call_ids:
        joined_counts = (
            await db.execute(
                select(CallParticipant.room_id, func.count(CallParticipant.id))
                .where(CallParticipant.room_id.in_(ended_call_ids), CallParticipant.joined_at.is_not(None))
                .group_by(CallParticipant.room_id)
            )
        ).all()
        all_calls = sum(1 for _, cnt in joined_counts if int(cnt) >= 2)
    all_memories = int(
        (
            await db.execute(
                select(func.count(FamilyMemory.id)).where(
                    FamilyMemory.circle_id == circle_id,
                    FamilyMemory.is_active.is_(True),
                    FamilyMemory.approval_status == "approved",
                )
            )
        ).scalar_one()
        or 0
    )
    all_learning = int(
        (
            await db.execute(
                select(func.count(WeeklyLearningActivity.id)).where(
                    WeeklyLearningActivity.circle_id == circle_id,
                    WeeklyLearningActivity.status == "completed",
                )
            )
        ).scalar_one()
        or 0
    )
    all_quests_done = int(
        (
            await db.execute(
                select(func.count(FamilyQuest.id)).where(
                    FamilyQuest.circle_id == circle_id, FamilyQuest.status == "completed"
                )
            )
        ).scalar_one()
        or 0
    )
    all_chains = int(
        (
            await db.execute(
                select(func.count(Message.id))
                .join(Conversation, Conversation.id == Message.conversation_id)
                .where(
                    Conversation.circle_id == circle_id,
                    Message.forwarded_from_message_id.is_not(None),
                )
            )
        ).scalar_one()
        or 0
    )

    score, breakdown = _score_from_counts(
        calls_completed=cur_t["calls"],
        voice_messages=cur_t["voice"],
        members_participated=cur_t["members"],
        total_members=total_members,
        activities_completed=cur_t["activities"],
        memories_contributed=cur_t["memories"],
    )
    prev_score, _ = _score_from_counts(
        calls_completed=prev_t["calls"],
        voice_messages=prev_t["voice"],
        members_participated=prev_t["members"],
        total_members=total_members,
        activities_completed=prev_t["activities"],
        memories_contributed=prev_t["memories"],
    )

    milestones = [
        {"key": "first_call", "label": "First family call completed", "achieved": all_calls >= 1},
        {"key": "five_interactions", "label": "Five meaningful connections recorded", "achieved": len(events_cur) + len(events_prev) >= 5},
        {"key": "ten_memories", "label": "Ten family memories preserved", "achieved": all_memories >= 10},
        {"key": "first_chain", "label": "First voice message chain forwarded", "achieved": all_chains >= 1},
        {"key": "first_learning", "label": "First Ask Grandma activity completed", "achieved": all_learning >= 1},
        {"key": "first_challenge", "label": "First family challenge completed", "achieved": all_quests_done >= 1},
    ]

    return {
        "weekKey": wk,
        "previousWeekKey": prev_wk,
        "score": score,
        "previousScore": prev_score,
        "delta": score - prev_score,
        "totalMembers": total_members,
        "metrics": {
            "completedCalls": cur_t["calls"],
            "voiceMessagesExchanged": cur_t["voice"],
            "membersParticipated": cur_t["members"],
            "activitiesCompleted": cur_t["activities"],
            "memoriesContributed": cur_t["memories"],
            "chainsForwarded": cur_t["chains"],
        },
        "breakdown": breakdown,
        "explanation": (
            "Score reflects breadth of participating family members (25 pts), completed calls count — never duration (25 pts), "
            "voice messages exchanged (20 pts), completed activities (15 pts), and approved memories saved (15 pts). "
            "It never infers emotional closeness or compares families."
        ),
        "milestones": milestones,
    }
