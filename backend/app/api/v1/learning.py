"""Ask Grandma — Weekly family-learning experience grounded in approved memories."""

import json

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from pydantic import Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthUser, get_current_user
from app.core.config import Settings, get_settings
from app.core.errors import CreditExhaustedError, ForbiddenError, NotFoundError, ProviderError, ValidationAppError
from app.db.base import utcnow
from app.db.session import get_db
from app.models.entities import FamilyMember, FamilyMemory, MemorySource, Profile, WeeklyLearningActivity
from app.schemas.api import CamelModel
from app.services.access import require_circle_member
from app.services.connection_score import current_week_key, record_connection_event
from app.services.sarvam.chat import ChatModelProvider, strip_json_fence
from app.services.sarvam.client import check_credit_reserve, record_job_run
from app.services.sarvam.speech_to_text import SpeechToTextService
from app.services.storage import ALLOWED_AUDIO_TYPES, storage_service

router = APIRouter(prefix="/learning", tags=["ask-grandma"])


def get_learning_llm() -> ChatModelProvider:
    return ChatModelProvider()


def get_learning_stt() -> SpeechToTextService:
    return SpeechToTextService()


class LearningGenerateIn(CamelModel):
    circle_id: str = Field(min_length=1, max_length=128)
    target_member_id: str | None = None
    category: str | None = None


async def _serialize_learning(db: AsyncSession, a: WeeklyLearningActivity) -> dict[str, object]:
    target = await db.get(Profile, a.target_member_id) if a.target_member_id else None
    rel_mem = await db.get(FamilyMemory, a.related_memory_id) if a.related_memory_id else None
    audio_url = (
        await storage_service.create_signed_url("message-audio", a.answer_audio_path)
        if a.answer_audio_path
        else None
    )
    return {
        "id": a.id,
        "circleId": a.circle_id,
        "weekKey": a.week_key,
        "targetMemberId": a.target_member_id,
        "targetMemberName": target.display_name if target else None,
        "relatedMemoryId": a.related_memory_id,
        "relatedMemoryTitle": rel_mem.title if rel_mem else None,
        "category": a.category,
        "question": a.question,
        "reason": a.reason,
        "status": a.status,
        "answerText": a.answer_text,
        "answerAudioUrl": audio_url,
        "answerTranscript": a.answer_transcript,
        "savedMemoryId": a.saved_memory_id,
        "aiGenerated": a.ai_generated,
        "createdAt": a.created_at.isoformat(),
        "completedAt": a.completed_at.isoformat() if a.completed_at else None,
    }


@router.get("")
async def list_learning(
    circle_id: str = Query(alias="circleId"),
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, object]]:
    await require_circle_member(db, circle_id, user.id)
    rows = (
        await db.execute(
            select(WeeklyLearningActivity)
            .where(WeeklyLearningActivity.circle_id == circle_id)
            .order_by(WeeklyLearningActivity.created_at.desc())
            .limit(30)
        )
    ).scalars().all()
    return [await _serialize_learning(db, r) for r in rows]


@router.post("/generate", status_code=201)
async def generate_weekly_learning(
    body: LearningGenerateIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
    llm: ChatModelProvider = Depends(get_learning_llm),
) -> dict[str, object]:
    """Generate a personalized weekly Ask Grandma question grounded in existing approved memories."""
    await require_circle_member(db, body.circle_id, user.id)
    if body.target_member_id:
        target_member = (
            await db.execute(
                select(FamilyMember).where(
                    FamilyMember.circle_id == body.circle_id,
                    FamilyMember.user_id == body.target_member_id,
                    FamilyMember.status == "active",
                )
            )
        ).scalar_one_or_none()
        if target_member is None:
            raise ValidationAppError("Target family member must belong to this circle.")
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
            .limit(8)
        )
    ).scalars().all()
    prior_qs = list(
        (
            await db.execute(
                select(WeeklyLearningActivity.question)
                .where(WeeklyLearningActivity.circle_id == body.circle_id)
                .order_by(WeeklyLearningActivity.created_at.desc())
                .limit(12)
            )
        )
        .scalars()
        .all()
    )
    mem_ctx = "\n".join(f"- id={m.id} | title={m.title} | cat={m.category}" for m in memories)
    valid_cats = ("recipe", "hometown", "language", "tradition", "childhood", "photo_story", "festival", "first_job", "family_history")

    await check_credit_reserve(db, settings)
    res = await llm.generate(
        model_id=settings.interactive_chat_model,
        messages=[
            {
                "role": "system",
                "content": (
                    "Generate ONE warm weekly 'Ask Grandma' family-learning question to explore a topic not yet covered. "
                    "Never claim the family has never discussed something unless supported by the provided list. "
                    "Avoid repeating prior questions. "
                    'Return ONLY JSON: {"category": "tradition", "question": "...", "reason": "...", "relatedMemoryId": null}.'
                ),
            },
            {
                "role": "user",
                "content": (
                    f"Preferred category: {body.category or 'any'}\n"
                    f"Approved memories saved so far:\n{mem_ctx or '(none yet)'}\n\n"
                    f"Avoid repeating:\n" + ("\n".join(f"- {q}" for q in prior_qs) or "(none)")
                ),
            },
        ],
        max_tokens=260,
    )

    category = body.category if body.category in valid_cats else "family_history"
    question = "What is one childhood game or song from your hometown that you still remember?"
    reason = "Exploring hometown memories helps younger generations learn family roots."
    rel_mem_id = memories[0].id if memories else None
    try:
        parsed = json.loads(strip_json_fence(res.text))
        if parsed.get("category") in valid_cats:
            category = str(parsed["category"])
        if parsed.get("question"):
            question = str(parsed["question"]).strip()[:300]
        if parsed.get("reason"):
            reason = str(parsed["reason"]).strip()[:300]
        rm = parsed.get("relatedMemoryId")
        if rm and any(m.id == rm for m in memories):
            rel_mem_id = str(rm)
    except json.JSONDecodeError:
        pass

    act = WeeklyLearningActivity(
        circle_id=body.circle_id,
        created_by=user.id,
        target_member_id=body.target_member_id,
        related_memory_id=rel_mem_id,
        week_key=current_week_key(),
        category=category,
        question=question,
        reason=reason,
        status="active",
        ai_generated=True,
        model_id=res.model_id,
    )
    db.add(act)
    await record_job_run(
        db,
        job_type="ask_grandma_generate",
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
    await db.refresh(act)
    return await _serialize_learning(db, act)


@router.post("/{activity_id}/complete")
async def complete_learning(
    activity_id: str,
    answer_text: str | None = Form(default=None, alias="answerText"),
    save_as_memory: bool = Form(default=False, alias="saveAsMemory"),
    audio: UploadFile | None = File(default=None),
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
    stt: SpeechToTextService = Depends(get_learning_stt),
) -> dict[str, object]:
    act = await db.get(WeeklyLearningActivity, activity_id)
    if act is None:
        raise NotFoundError("Learning activity not found.")
    await require_circle_member(db, act.circle_id, user.id)
    if act.status == "completed":
        raise ForbiddenError("This weekly question has already been completed.")

    clean_text = (answer_text or "").strip() or None
    if not clean_text and audio is None:
        raise ValidationAppError("Please share a written or voice answer before completing this question.")
    audio_path: str | None = None
    transcript: str | None = None
    if audio is not None:
        ctype = (audio.content_type or "audio/webm").split(";")[0].strip().lower()
        if ctype not in ALLOWED_AUDIO_TYPES:
            raise ValidationAppError(f"Unsupported audio format: {ctype}")
        data = await audio.read()
        audio_path = storage_service.build_key(act.circle_id, act.id, audio.filename or "learning-answer.webm")
        await storage_service.put_bytes("message-audio", audio_path, data, ctype)
        try:
            await check_credit_reserve(db, settings)
            stt_res = await stt.transcribe(data, filename=audio.filename or "learning.webm", content_type=ctype)
            transcript = stt_res.text
        except (ProviderError, CreditExhaustedError):
            pass

    act.status = "completed"
    act.answer_text = clean_text or act.answer_text
    act.answer_audio_path = audio_path or act.answer_audio_path
    act.answer_transcript = transcript or act.answer_transcript
    act.completed_at = utcnow()

    if save_as_memory and (clean_text or transcript):
        content = (clean_text or transcript or "").strip()
        src = MemorySource(
            circle_id=act.circle_id,
            source_type="voice" if audio_path else "text",
            source_ref_id=act.id,
            contributor_id=user.id,
            title=f"Ask Grandma: {act.question[:120]}",
            original_text=content,
            original_audio_path=audio_path,
            visibility="circle",
            processing_status="ready",
        )
        db.add(src)
        await db.flush()
        mem = FamilyMemory(
            circle_id=act.circle_id,
            source_id=src.id,
            title=f"Ask Grandma: {act.question[:120]}",
            content=content,
            memory_type="episodic",
            category="tradition" if act.category in ("tradition", "festival") else ("recipe" if act.category == "recipe" else "story"),
            contributor_id=user.id,
            visibility="circle",
            approval_status="pending",
            confidence=0.9,
        )
        db.add(mem)
        await db.flush()
        act.saved_memory_id = mem.id

    await record_connection_event(
        db,
        circle_id=act.circle_id,
        user_id=user.id,
        event_type="ask_grandma_completed",
        ref_id=act.id,
        verification="verified" if audio_path else "self_reported",
    )
    await db.commit()
    await db.refresh(act)
    return await _serialize_learning(db, act)


@router.post("/{activity_id}/skip")
async def skip_learning(
    activity_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    act = await db.get(WeeklyLearningActivity, activity_id)
    if act is None:
        raise NotFoundError("Learning activity not found.")
    await require_circle_member(db, act.circle_id, user.id)
    act.status = "skipped"
    await db.commit()
    await db.refresh(act)
    return await _serialize_learning(db, act)
