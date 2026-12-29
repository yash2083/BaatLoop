"""In-app WebRTC Family Calling (LiveKit SFU — NOT PSTN/telephony) + AI Call Companion."""

import json
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthUser, get_current_user
from app.core.config import Settings, get_settings
from app.core.errors import AppError, ForbiddenError, NotFoundError, ProviderError, ValidationAppError
from app.db.base import new_id, utcnow
from app.db.session import get_db
from app.models.entities import (
    CallEvent,
    CallParticipant,
    CallRoom,
    FamilyMember,
    FamilyMemory,
    FamilyQuest,
    MemorySource,
    Profile,
)
from app.schemas.api import CamelModel
from app.services.access import require_circle_member
from app.services.connection_score import record_connection_event
from app.services.livekit import get_livekit_capabilities, mint_room_token
from app.services.memory.rag import hybrid_search
from app.services.sarvam.chat import ChatModelProvider, strip_json_fence
from app.services.sarvam.client import check_credit_reserve, record_job_run
from app.services.sarvam.embeddings import EmbeddingService

router = APIRouter(prefix="/calls", tags=["webrtc-calls"])


def get_calls_llm() -> ChatModelProvider:
    return ChatModelProvider()


def get_calls_embedder() -> EmbeddingService:
    return EmbeddingService()


class CreateCallRoomIn(CamelModel):
    circle_id: str = Field(min_length=1, max_length=128)
    title: str | None = Field(default=None, max_length=180)
    call_type: Literal["audio", "video", "group"] = "audio"
    participant_user_ids: list[str] = Field(default_factory=list)
    conversation_id: str | None = None
    scheduled_for: str | None = None


class CallRespondIn(CamelModel):
    action: Literal["accept", "decline", "join", "leave", "end", "cancel", "mark_missed"]
    recording_consent: bool | None = None


class CompanionIn(CamelModel):
    phase: Literal["before", "during", "after"] = "before"
    topic_hint: str | None = Field(default=None, max_length=240)


class PostCallNoteIn(CamelModel):
    note: str = Field(min_length=2, max_length=3000)
    propose_memory: bool = True
    memory_title: str | None = Field(default=None, max_length=200)


_FINAL_ROOM_STATUSES = {"ended", "missed", "declined", "cancelled"}
_RING_TIMEOUT_SECONDS = 60


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


async def _is_room_participant(db: AsyncSession, room: CallRoom, user_id: str) -> bool:
    if room.created_by == user_id:
        return True
    found = (
        await db.execute(
            select(CallParticipant.id).where(CallParticipant.room_id == room.id, CallParticipant.user_id == user_id)
        )
    ).scalar_one_or_none()
    return found is not None


async def _expire_stale_ringing(db: AsyncSession, rooms: list[CallRoom]) -> None:
    now = utcnow()
    changed = False
    for room in rooms:
        if room.status != "ringing":
            continue
        age = (now - _as_utc(room.created_at)).total_seconds()
        if age < _RING_TIMEOUT_SECONDS:
            continue
        non_creator_joined = (
            await db.execute(
                select(CallParticipant.id).where(
                    CallParticipant.room_id == room.id,
                    CallParticipant.user_id != room.created_by,
                    CallParticipant.invite_status.in_(("accepted", "joined")),
                )
            )
        ).scalars().first()
        if non_creator_joined is not None:
            continue
        room.status = "missed"
        room.ended_at = now
        room.updated_at = now
        parts = (await db.execute(select(CallParticipant).where(CallParticipant.room_id == room.id))).scalars().all()
        for cp in parts:
            if cp.invite_status in ("invited", "ringing"):
                cp.invite_status = "missed"
        db.add(CallEvent(room_id=room.id, actor_id=None, event_type="auto_missed"))
        changed = True
    if changed:
        await db.commit()


async def _serialize_room(db: AsyncSession, room: CallRoom) -> dict[str, object]:
    p_rows = (
        await db.execute(
            select(CallParticipant, Profile)
            .join(Profile, Profile.id == CallParticipant.user_id)
            .where(CallParticipant.room_id == room.id)
        )
    ).all()
    participants = [
        {
            "userId": cp.user_id,
            "displayName": prof.display_name or "Family member",
            "inviteStatus": cp.invite_status,
            "joinedAt": cp.joined_at.isoformat() if cp.joined_at else None,
            "leftAt": cp.left_at.isoformat() if cp.left_at else None,
        }
        for cp, prof in p_rows
    ]
    return {
        "id": room.id,
        "circleId": room.circle_id,
        "createdBy": room.created_by,
        "conversationId": room.conversation_id,
        "title": room.title,
        "callType": room.call_type,
        "livekitRoomName": room.livekit_room_name,
        "status": room.status,
        "scheduledFor": room.scheduled_for.isoformat() if room.scheduled_for else None,
        "startedAt": room.started_at.isoformat() if room.started_at else None,
        "endedAt": room.ended_at.isoformat() if room.ended_at else None,
        "durationSeconds": room.duration_seconds,
        "recordingConsentAll": room.recording_consent_all,
        "aiCompanionNotes": room.ai_companion_notes,
        "participants": participants,
        "createdAt": room.created_at.isoformat(),
    }


@router.get("/capabilities")
async def call_capabilities(
    _user: AuthUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> dict[str, object]:
    caps = get_livekit_capabilities(settings)
    return {
        "provider": "livekit",
        "configured": caps.configured,
        "livekitUrl": caps.url,
        "missingEnvVars": caps.missing,
        "message": (
            "LiveKit WebRTC SFU ready for 1:1 and group audio/video family calls."
            if caps.configured
            else "LiveKit media credentials are not configured yet. Add LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET to backend/.env to enable live audio/video streams. Room scheduling, call history, and AI Call Companion are active."
        ),
    }


@router.get("/rooms")
async def list_rooms(
    circle_id: str = Query(alias="circleId"),
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, object]]:
    await require_circle_member(db, circle_id, user.id)
    rows = list(
        (
            await db.execute(
                select(CallRoom)
                .where(CallRoom.circle_id == circle_id)
                .order_by(CallRoom.created_at.desc())
                .limit(40)
            )
        )
        .scalars()
        .all()
    )
    await _expire_stale_ringing(db, rows)
    out: list[dict[str, object]] = []
    for r in rows:
        data = await _serialize_room(db, r)
        participants = data.get("participants", [])
        is_invited = any(isinstance(p, dict) and p.get("userId") == user.id for p in participants)
        # Keep 1:1 calls private to creator & invited participants; circle members may see group calls.
        if r.call_type == "group" or r.created_by == user.id or is_invited:
            out.append(data)
    return out


@router.post("/rooms", status_code=201)
async def create_room(
    body: CreateCallRoomIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    await require_circle_member(db, body.circle_id, user.id)

    if body.conversation_id:
        from app.models.entities import Conversation

        conv = await db.get(Conversation, body.conversation_id)
        if conv is None or conv.circle_id != body.circle_id:
            raise ValidationAppError("Selected conversation does not belong to this family circle.")

    active_ids = set(
        (
            await db.execute(
                select(FamilyMember.user_id).where(
                    FamilyMember.circle_id == body.circle_id, FamilyMember.status == "active"
                )
            )
        )
        .scalars()
        .all()
    )
    invitees = [uid for uid in dict.fromkeys(body.participant_user_ids) if uid in active_ids and uid != user.id]
    if not body.scheduled_for and body.participant_user_ids and not invitees:
        raise ValidationAppError("Selected participants must be active members of this family circle.")

    scheduled_dt: datetime | None = None
    status = "ringing"
    if body.scheduled_for:
        try:
            scheduled_dt = datetime.fromisoformat(body.scheduled_for.replace("Z", "+00:00"))
            if scheduled_dt.tzinfo is None:
                scheduled_dt = scheduled_dt.replace(tzinfo=timezone.utc)
        except ValueError as exc:
            raise ValidationAppError("scheduledFor must be an ISO-8601 timestamp.") from exc
        if scheduled_dt < utcnow() - timedelta(minutes=2):
            raise ValidationAppError("Please choose a future date and time to schedule this call.")
        status = "scheduled"

    # Reuse an existing ringing call ONLY when call type and exact invited participants match;
    # otherwise cancel the stale ringing call so a new call never lands in the wrong person's room.
    if status == "ringing":
        prior_ringing = (
            await db.execute(
                select(CallRoom).where(
                    CallRoom.circle_id == body.circle_id,
                    CallRoom.created_by == user.id,
                    CallRoom.status == "ringing",
                )
            )
        ).scalars().all()
        desired_set = set(invitees)
        now = utcnow()
        cancelled_any = False
        for existing_room in prior_ringing:
            existing_invitees = set(
                (
                    await db.execute(
                        select(CallParticipant.user_id).where(
                            CallParticipant.room_id == existing_room.id,
                            CallParticipant.user_id != user.id,
                        )
                    )
                )
                .scalars()
                .all()
            )
            if existing_room.call_type == body.call_type and existing_invitees == desired_set:
                if cancelled_any:
                    await db.commit()
                return await _serialize_room(db, existing_room)
            existing_room.status = "cancelled"
            existing_room.ended_at = now
            existing_room.updated_at = now
            db.add(CallEvent(room_id=existing_room.id, actor_id=user.id, event_type="replaced_by_new_call"))
            cancelled_any = True
        if cancelled_any:
            await db.flush()

    room = CallRoom(
        circle_id=body.circle_id,
        created_by=user.id,
        conversation_id=body.conversation_id,
        title=(body.title or ("Group family call" if body.call_type == "group" else "Family call")).strip()[:180],
        call_type=body.call_type,
        livekit_room_name=f"baatloop-{body.circle_id[:8]}-{new_id()[:12]}",
        status=status,
        scheduled_for=scheduled_dt,
    )
    db.add(room)
    await db.flush()

    db.add(CallParticipant(room_id=room.id, user_id=user.id, invite_status="accepted" if status == "ringing" else "invited"))
    for uid in invitees:
        db.add(CallParticipant(room_id=room.id, user_id=uid, invite_status="ringing" if status == "ringing" else "invited"))
    db.add(CallEvent(room_id=room.id, actor_id=user.id, event_type=f"room_{status}", payload_json={"callType": body.call_type}))
    await db.commit()
    await db.refresh(room)
    return await _serialize_room(db, room)


@router.get("/rooms/{room_id}")
async def get_room(
    room_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    room = await db.get(CallRoom, room_id)
    if room is None:
        raise NotFoundError("Call room not found.")
    await require_circle_member(db, room.circle_id, user.id)
    await _expire_stale_ringing(db, [room])
    if room.call_type != "group" and not await _is_room_participant(db, room, user.id):
        raise ForbiddenError("You are not invited to this private call.")
    return await _serialize_room(db, room)


@router.post("/rooms/{room_id}/token")
async def get_room_token(
    room_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, object]:
    """Mint a short-lived LiveKit room JWT strictly for authorised circle/room participants."""
    room = await db.get(CallRoom, room_id)
    if room is None:
        raise NotFoundError("Call room not found.")
    await require_circle_member(db, room.circle_id, user.id)
    await _expire_stale_ringing(db, [room])
    if room.status in _FINAL_ROOM_STATUSES:
        raise AppError(409, "call_ended", "This call has already ended.")

    part = (
        await db.execute(
            select(CallParticipant).where(CallParticipant.room_id == room.id, CallParticipant.user_id == user.id)
        )
    ).scalar_one_or_none()
    if part is None and room.created_by != user.id:
        if room.call_type == "group":
            db.add(CallParticipant(room_id=room.id, user_id=user.id, invite_status="joined"))
            await db.commit()
        else:
            raise ForbiddenError("You are not invited to this family call.")

    caps = get_livekit_capabilities(settings)
    if not caps.configured:
        raise AppError(
            503,
            "livekit_not_configured",
            "Live calling isn't set up on this server right now. You can still schedule calls and use Voice Chains.",
        )

    prof = await db.get(Profile, user.id)
    token, url, exp = mint_room_token(
        room_name=room.livekit_room_name,
        identity=user.id,
        display_name=(prof.display_name if prof else user.display_name) or "Family member",
        settings=settings,
    )
    return {"token": token, "url": url, "roomName": room.livekit_room_name, "expiresAt": exp}


@router.post("/rooms/{room_id}/respond")
async def respond_to_room(
    room_id: str,
    body: CallRespondIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    room = await db.get(CallRoom, room_id)
    if room is None:
        raise NotFoundError("Call room not found.")
    await require_circle_member(db, room.circle_id, user.id)
    await _expire_stale_ringing(db, [room])

    part = (
        await db.execute(
            select(CallParticipant).where(CallParticipant.room_id == room.id, CallParticipant.user_id == user.id)
        )
    ).scalar_one_or_none()
    if part is None:
        if room.call_type == "group" or room.created_by == user.id:
            part = CallParticipant(room_id=room.id, user_id=user.id, invite_status="invited")
            db.add(part)
            await db.flush()
        else:
            raise ForbiddenError("You are not invited to this call.")

    # Enforce strict final-state transitions (never reopen ended/missed/declined/cancelled rooms,
    # and never mutate duration_seconds on a repeated end).
    if room.status in _FINAL_ROOM_STATUSES:
        if body.action in ("leave", "end"):
            if body.action == "leave":
                part.invite_status = "left"
                part.left_at = part.left_at or utcnow()
                await db.commit()
            return await _serialize_room(db, room)
        raise AppError(409, "call_ended", f"This call is already {room.status}.")

    now = utcnow()
    if body.recording_consent is not None:
        # Track consent per participant; recording_consent_all is True only when >= 2 participants all consent.
        db.add(
            CallEvent(
                room_id=room.id,
                actor_id=user.id,
                event_type="recording_consent",
                payload_json={"consent": bool(body.recording_consent)},
            )
        )
        await db.flush()
        consent_events = (
            await db.execute(
                select(CallEvent)
                .where(CallEvent.room_id == room.id, CallEvent.event_type == "recording_consent")
                .order_by(CallEvent.created_at.asc())
            )
        ).scalars().all()
        consent_by_user: dict[str, bool] = {}
        for ev in consent_events:
            if ev.actor_id:
                consent_by_user[ev.actor_id] = bool((ev.payload_json or {}).get("consent"))
        all_parts = (
            await db.execute(select(CallParticipant.user_id).where(CallParticipant.room_id == room.id))
        ).scalars().all()
        required_users = set(all_parts)
        room.recording_consent_all = len(required_users) >= 2 and all(consent_by_user.get(uid) is True for uid in required_users)

    if body.action in ("accept", "join"):
        part.invite_status = "joined" if body.action == "join" else "accepted"
        part.joined_at = part.joined_at or now
        if room.status in ("ringing", "scheduled"):
            room.status = "active"
            room.started_at = room.started_at or now
            creator_part = (
                await db.execute(
                    select(CallParticipant).where(
                        CallParticipant.room_id == room.id, CallParticipant.user_id == room.created_by
                    )
                )
            ).scalar_one_or_none()
            if creator_part is not None and creator_part.joined_at is None:
                creator_part.joined_at = now
    elif body.action == "decline":
        part.invite_status = "declined"
        if room.call_type != "group":
            room.status = "declined"
            room.ended_at = now
    elif body.action == "leave":
        part.invite_status = "left"
        part.left_at = now
        if room.status == "ringing" and room.created_by == user.id:
            room.status = "cancelled"
            room.ended_at = now
    elif body.action == "cancel":
        if room.created_by != user.id:
            raise ForbiddenError("Only the host can cancel a scheduled or ringing call.")
        room.status = "cancelled"
        room.ended_at = now
    elif body.action == "mark_missed":
        if room.status != "ringing":
            raise AppError(409, "invalid_transition", "Only a ringing call can be marked missed.")
        room.status = "missed"
        room.ended_at = now
        part.invite_status = "missed"
    elif body.action == "end":
        if room.call_type == "group" and room.created_by != user.id:
            raise ForbiddenError("Only the host can end a group call for everyone. Use Leave to exit.")
        room.status = "ended"
        room.ended_at = now
        if room.started_at:
            room.duration_seconds = max(0, int((now - _as_utc(room.started_at)).total_seconds()))
        part.left_at = now
        joined_users = list(
            (
                await db.execute(
                    select(CallParticipant.user_id).where(
                        CallParticipant.room_id == room.id,
                        CallParticipant.joined_at.is_not(None),
                    )
                )
            )
            .scalars()
            .all()
        )
        if len(joined_users) >= 2:
            for uid in dict.fromkeys(joined_users):
                await record_connection_event(
                    db,
                    circle_id=room.circle_id,
                    user_id=uid,
                    event_type="call_completed",
                    ref_id=room.id,
                    verification="verified",
                )

    db.add(CallEvent(room_id=room.id, actor_id=user.id, event_type=body.action))
    room.updated_at = now
    await db.commit()
    await db.refresh(room)
    return await _serialize_room(db, room)


@router.post("/rooms/{room_id}/companion")
async def call_companion(
    room_id: str,
    body: CompanionIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
    llm: ChatModelProvider = Depends(get_calls_llm),
    embedder: EmbeddingService = Depends(get_calls_embedder),
) -> dict[str, object]:
    """Optional non-listening AI Call Companion grounded in approved memories & active quests."""
    room = await db.get(CallRoom, room_id)
    if room is None:
        raise NotFoundError("Call room not found.")
    member = await require_circle_member(db, room.circle_id, user.id)
    if room.call_type != "group" and not await _is_room_participant(db, room, user.id):
        raise ForbiddenError("You are not a participant in this private call.")

    q = body.topic_hint or room.title or "family stories recipes traditions"
    hits = await hybrid_search(
        db,
        circle_id=room.circle_id,
        user_id=user.id,
        is_admin=member.role in ("owner", "admin"),
        query=q,
        top_k=4,
        include_documents=False,
        embedder=embedder,
        settings=settings,
    )
    active_quests = (
        await db.execute(
            select(FamilyQuest.title).where(FamilyQuest.circle_id == room.circle_id, FamilyQuest.status == "active").limit(3)
        )
    ).scalars().all()

    mem_block = "\n".join(f"- {h.title}: {h.chunk_text[:180]}" for h in hits) or "(No saved memories matched yet.)"
    quest_block = "\n".join(f"- {t}" for t in active_quests) or "(No active quests.)"

    await check_credit_reserve(db, settings)
    res = await llm.generate(
        model_id=settings.interactive_chat_model,
        messages=[
            {
                "role": "system",
                "content": (
                    f"Generate 3 warm, brief conversation prompts for the '{body.phase}' phase of a family call. "
                    "STRICT GROUNDING: Reference only facts explicitly present in <memories>. Never invent family stories or pretend to have listened to the call. "
                    'Return ONLY JSON: {"starters": ["...", "...", "..."], "followUpIdeas": ["...", "..."]}.'
                ),
            },
            {
                "role": "user",
                "content": f"<memories>\n{mem_block}\n</memories>\nActive quests:\n{quest_block}",
            },
        ],
        max_tokens=300,
    )
    starters = ["How has your week been going?", "What is a small happy moment from the last few days?", "Is there a family story you'd love us to remember?"]
    follow_ups = ["Want to save one story from this call to Family Memories?"]
    try:
        parsed = json.loads(strip_json_fence(res.text))
        if isinstance(parsed.get("starters"), list) and parsed["starters"]:
            starters = [str(x).strip() for x in parsed["starters"] if str(x).strip()][:4]
        if isinstance(parsed.get("followUpIdeas"), list) and parsed["followUpIdeas"]:
            follow_ups = [str(x).strip() for x in parsed["followUpIdeas"] if str(x).strip()][:3]
    except (json.JSONDecodeError, ProviderError):
        pass

    await record_job_run(
        db,
        job_type="call_companion",
        model_id=res.model_id,
        status="ok",
        user_id=user.id,
        circle_id=room.circle_id,
        input_tokens=res.input_tokens,
        output_tokens=res.output_tokens,
        latency_ms=res.latency_ms,
        estimated_credits=0.3,
    )
    await db.commit()
    return {
        "phase": body.phase,
        "starters": starters,
        "followUpIdeas": follow_ups,
        "relatedMemories": [
            {"id": h.memory_id, "title": h.title, "snippet": h.chunk_text[:160], "contributorName": h.contributor_name}
            for h in hits
            if h.memory_id
        ],
        "activeQuests": list(active_quests),
        "audioMonitored": False,
    }


@router.post("/rooms/{room_id}/post-call-note", status_code=201)
async def save_post_call_note(
    room_id: str,
    body: PostCallNoteIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """Save an optional post-call note and optionally propose a PENDING family memory (never auto-approved)."""
    room = await db.get(CallRoom, room_id)
    if room is None:
        raise NotFoundError("Call room not found.")
    await require_circle_member(db, room.circle_id, user.id)
    if room.call_type != "group" and not await _is_room_participant(db, room, user.id):
        raise ForbiddenError("You are not a participant in this private call.")

    room.ai_companion_notes = body.note.strip()
    proposed_memory_id: str | None = None
    if body.propose_memory:
        title = (body.memory_title or f"Notes from {room.title}").strip()[:200]
        existing_src = (
            await db.execute(
                select(MemorySource).where(
                    MemorySource.circle_id == room.circle_id,
                    MemorySource.source_ref_id == room.id,
                    MemorySource.contributor_id == user.id,
                )
            )
        ).scalars().first()
        existing_mem = (
            (
                await db.execute(
                    select(FamilyMemory).where(
                        FamilyMemory.source_id == existing_src.id,
                        FamilyMemory.approval_status == "pending",
                    )
                )
            ).scalars().first()
            if existing_src is not None
            else None
        )
        if existing_mem is not None and existing_src is not None:
            existing_src.title = title
            existing_src.original_text = body.note.strip()
            existing_mem.title = title
            existing_mem.content = body.note.strip()
            existing_mem.updated_at = utcnow()
            proposed_memory_id = existing_mem.id
        else:
            src = MemorySource(
                circle_id=room.circle_id,
                source_type="conversation",
                source_ref_id=room.id,
                contributor_id=user.id,
                title=title,
                original_text=body.note.strip(),
                visibility="circle",
                processing_status="ready",
            )
            db.add(src)
            await db.flush()
            mem = FamilyMemory(
                circle_id=room.circle_id,
                source_id=src.id,
                title=title,
                content=body.note.strip(),
                memory_type="episodic",
                category="event",
                contributor_id=user.id,
                visibility="circle",
                approval_status="pending",
                confidence=0.9,
            )
            db.add(mem)
            await db.flush()
            proposed_memory_id = mem.id

    await db.commit()
    return {"roomId": room.id, "noteSaved": True, "proposedMemoryId": proposed_memory_id}
