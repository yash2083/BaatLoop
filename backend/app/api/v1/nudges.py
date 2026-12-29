"""AI-Powered Conversation Nudges grounded strictly in authorised approved family memories."""

import hashlib
import json
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Query
from pydantic import Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthUser, get_current_user
from app.core.config import Settings, get_settings
from app.core.errors import ForbiddenError, NotFoundError
from app.db.base import utcnow
from app.db.session import get_db
from app.models.entities import ConversationNudge, FamilyMember, FamilyMemory, Profile, UserSettings
from app.schemas.api import CamelModel
from app.services.access import require_circle_member
from app.services.sarvam.chat import ChatModelProvider, strip_json_fence
from app.services.sarvam.client import check_credit_reserve, record_job_run

router = APIRouter(prefix="/nudges", tags=["nudges"])


def get_nudge_llm() -> ChatModelProvider:
    return ChatModelProvider()


class NudgeGenerateIn(CamelModel):
    circle_id: str = Field(min_length=1, max_length=128)


class NudgePatchIn(CamelModel):
    status: str = Field(pattern="^(active|dismissed|completed|saved|snoozed)$")
    snooze_hours: int | None = Field(default=None, ge=1, le=336)


async def _serialize_nudge(db: AsyncSession, n: ConversationNudge) -> dict[str, object]:
    target = await db.get(Profile, n.target_member_id) if n.target_member_id else None
    mem = await db.get(FamilyMemory, n.related_memory_id) if n.related_memory_id else None
    return {
        "id": n.id,
        "circleId": n.circle_id,
        "targetMemberId": n.target_member_id,
        "targetMemberName": target.display_name if target else None,
        "relatedMemoryId": n.related_memory_id,
        "relatedMemoryTitle": mem.title if mem else None,
        "title": n.title,
        "reason": n.reason,
        "suggestedQuestion": n.suggested_question,
        "nudgeType": n.nudge_type,
        "status": n.status,
        "snoozedUntil": n.snoozed_until.isoformat() if n.snoozed_until else None,
        "aiGenerated": n.ai_generated,
        "createdAt": n.created_at.isoformat(),
    }


@router.get("")
async def list_nudges(
    circle_id: str = Query(alias="circleId"),
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, object]]:
    await require_circle_member(db, circle_id, user.id)
    rows = (
        await db.execute(
            select(ConversationNudge)
            .where(
                ConversationNudge.circle_id == circle_id,
                ConversationNudge.user_id == user.id,
                ConversationNudge.status.in_(("active", "saved", "snoozed")),
            )
            .order_by(ConversationNudge.created_at.desc())
            .limit(20)
        )
    ).scalars().all()
    now = utcnow()
    out: list[dict[str, object]] = []
    reactivated = False
    for n in rows:
        if n.status == "snoozed" and n.snoozed_until:
            su = n.snoozed_until if n.snoozed_until.tzinfo else n.snoozed_until.replace(tzinfo=timezone.utc)
            if su > now:
                continue
            n.status = "active"
            n.snoozed_until = None
            n.updated_at = now
            reactivated = True
        out.append(await _serialize_nudge(db, n))
    if reactivated:
        await db.commit()
    return out


@router.post("/generate", status_code=201)
async def generate_nudge(
    body: NudgeGenerateIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
    llm: ChatModelProvider = Depends(get_nudge_llm),
) -> dict[str, object]:
    """Generate a non-repeating, memory-grounded Conversation Nudge without guilt phrasing."""
    await require_circle_member(db, body.circle_id, user.id)
    us = await db.get(UserSettings, user.id)
    if us is not None and us.nudge_frequency == "off":
        raise ForbiddenError("Conversation nudges are turned off in your settings.")

    memories = (
        await db.execute(
            select(FamilyMemory)
            .where(
                FamilyMemory.circle_id == body.circle_id,
                FamilyMemory.is_active.is_(True),
                FamilyMemory.approval_status == "approved",
                (FamilyMemory.visibility == "circle") | (FamilyMemory.contributor_id == user.id),
            )
            .order_by(FamilyMemory.created_at.desc())
            .limit(6)
        )
    ).scalars().all()

    others = (
        await db.execute(
            select(FamilyMember, Profile)
            .join(Profile, Profile.id == FamilyMember.user_id)
            .where(FamilyMember.circle_id == body.circle_id, FamilyMember.status == "active", FamilyMember.user_id != user.id)
        )
    ).all()
    prior_titles = list(
        (
            await db.execute(
                select(ConversationNudge.title)
                .where(ConversationNudge.circle_id == body.circle_id, ConversationNudge.user_id == user.id)
                .order_by(ConversationNudge.created_at.desc())
                .limit(10)
            )
        )
        .scalars()
        .all()
    )

    mem_ctx = "\n".join(f"- id={m.id} | title={m.title} | cat={m.category}: {m.content[:180]}" for m in memories)
    members_ctx = "\n".join(f"- id={p.id} | name={p.display_name} | rel={fm.relationship or fm.generation_label or 'family'}" for fm, p in others)

    await check_credit_reserve(db, settings)
    res = await llm.generate(
        model_id=settings.interactive_chat_model,
        messages=[
            {
                "role": "system",
                "content": (
                    "Create ONE warm, specific conversation nudge grounded strictly in the provided family memories. "
                    "Never fabricate family history, never use guilt-inducing language (no 'you haven't called in X days'), "
                    "and avoid repeating prior titles. "
                    'Return ONLY JSON: {"title": "...", "reason": "...", "suggestedQuestion": "...", "relatedMemoryId": null, "targetMemberId": null, "nudgeType": "memory_followup"}.'
                ),
            },
            {
                "role": "user",
                "content": (
                    f"Approved memories:\n{mem_ctx or '(none yet — suggest a warm first check-in or recipe question)'}\n\n"
                    f"Other circle members:\n{members_ctx or '(solo circle for now)'}\n\n"
                    f"Avoid repeating: {', '.join(prior_titles) or 'none'}"
                ),
            },
        ],
        max_tokens=280,
    )

    title = "Share a quick family story"
    reason = "Starting a gentle conversation keeps family memories alive."
    question = "What small tradition or favorite dish from home comes to mind today?"
    rel_mem_id = memories[0].id if memories else None
    target_id = others[0][1].id if others else None
    nudge_type = "memory_followup" if memories else "checkin"

    try:
        parsed = json.loads(strip_json_fence(res.text))
        if parsed.get("title"):
            title = str(parsed["title"]).strip()[:180]
        if parsed.get("reason"):
            reason = str(parsed["reason"]).strip()[:300]
        if parsed.get("suggestedQuestion"):
            question = str(parsed["suggestedQuestion"]).strip()[:300]
        rm = parsed.get("relatedMemoryId")
        if rm and any(m.id == rm for m in memories):
            rel_mem_id = str(rm)
        tm = parsed.get("targetMemberId")
        if tm and any(p.id == tm for _, p in others):
            target_id = str(tm)
        nt = str(parsed.get("nudgeType") or "")
        if nt in ("memory_followup", "story_prompt", "recipe_followup", "group_call", "checkin"):
            nudge_type = nt
    except json.JSONDecodeError:
        pass

    fp = hashlib.sha256(f"{title.lower()}|{question.lower()}".encode()).hexdigest()[:24]
    nudge = ConversationNudge(
        circle_id=body.circle_id,
        user_id=user.id,
        target_member_id=target_id,
        related_memory_id=rel_mem_id,
        title=title,
        reason=reason,
        suggested_question=question,
        nudge_type=nudge_type,
        status="active",
        source_fingerprint=fp,
        ai_generated=True,
        model_id=res.model_id,
    )
    db.add(nudge)
    await record_job_run(
        db,
        job_type="nudge_generate",
        model_id=res.model_id,
        status="ok",
        user_id=user.id,
        circle_id=body.circle_id,
        input_tokens=res.input_tokens,
        output_tokens=res.output_tokens,
        latency_ms=res.latency_ms,
        estimated_credits=0.3,
    )
    await db.commit()
    await db.refresh(nudge)
    return await _serialize_nudge(db, nudge)


@router.patch("/{nudge_id}")
async def update_nudge(
    nudge_id: str,
    body: NudgePatchIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    nudge = await db.get(ConversationNudge, nudge_id)
    if nudge is None:
        raise NotFoundError("Nudge not found.")
    if nudge.user_id != user.id:
        raise ForbiddenError("Only the owner can update this nudge.")
    nudge.status = body.status
    if body.status == "snoozed":
        hrs = body.snooze_hours or 24
        nudge.snoozed_until = datetime.now(timezone.utc) + timedelta(hours=hrs)
    else:
        nudge.snoozed_until = None
    nudge.updated_at = utcnow()
    await db.commit()
    await db.refresh(nudge)
    return await _serialize_nudge(db, nudge)
