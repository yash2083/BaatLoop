import json
from datetime import date, timedelta

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthUser, get_current_user
from app.core.config import Settings, get_settings
from app.core.errors import CreditExhaustedError, NotFoundError, ProviderError, ValidationAppError
from app.db.base import utcnow
from app.db.session import get_db
from app.models.entities import (
    CallParticipant,
    CallRoom,
    Conversation,
    ConversationMember,
    FamilyMember,
    FamilyQuest,
    Message,
    MessageTranscript,
    Profile,
    QuestParticipant,
    QuestResponse,
    ThreeGenerationsActivity,
)
from app.schemas.api import (
    ConversationOut,
    FamilyQuestOut,
    QuestCreateIn,
    QuestGenerateIn,
    QuestParticipantOut,
    QuestResponseOut,
    QuestsDashboardOut,
)
from app.services.access import require_circle_member
from app.services.connection_score import record_connection_event
from app.services.sarvam.chat import ChatModelProvider, strip_json_fence
from app.services.sarvam.client import check_credit_reserve, record_job_run
from app.services.sarvam.decisions import DecisionService
from app.services.sarvam.speech_to_text import SpeechToTextService
from app.services.storage import ALLOWED_AUDIO_TYPES, storage_service

router = APIRouter(tags=["quests"])

QUEST_CATEGORIES = (
    "childhood_stories",
    "family_traditions",
    "daily_connection",
    "generational_learning",
    "family_trivia",
    "creativity_activities",
)


def get_quest_chat() -> ChatModelProvider:
    return ChatModelProvider()


def get_quest_decisions() -> DecisionService:
    return DecisionService()


def get_quest_stt() -> SpeechToTextService:
    return SpeechToTextService()


async def _serialize_quest(db: AsyncSession, q: FamilyQuest, viewer_id: str) -> FamilyQuestOut:
    part_rows = (
        await db.execute(
            select(QuestParticipant, Profile.display_name)
            .join(Profile, Profile.id == QuestParticipant.user_id)
            .where(QuestParticipant.quest_id == q.id)
        )
    ).all()
    resp_rows = (
        await db.execute(
            select(QuestResponse, Profile.display_name)
            .join(Profile, Profile.id == QuestResponse.user_id)
            .where(QuestResponse.quest_id == q.id)
            .order_by(QuestResponse.created_at.asc())
        )
    ).all()

    participants = [
        QuestParticipantOut(
            user_id=qp.user_id,
            display_name=name or "Family member",
            participation_status=qp.participation_status,
            completion_status=qp.completion_status,
            points_earned=qp.points_earned,
            completed_at=qp.completed_at.isoformat() if qp.completed_at else None,
        )
        for qp, name in part_rows
    ]
    responses: list[QuestResponseOut] = []
    for qr, name in resp_rows:
        audio_url = (
            await storage_service.create_signed_url("message-audio", qr.audio_path)
            if qr.audio_path
            else None
        )
        responses.append(
            QuestResponseOut(
                id=qr.id,
                user_id=qr.user_id,
                sender_name=name or "Family member",
                text_response=qr.text_response,
                audio_url=audio_url,
                duration_sec=qr.duration_sec,
                transcript=qr.transcript,
                language_code=qr.language_code,
                linked_conversation_id=qr.linked_conversation_id,
                created_at=qr.created_at.isoformat(),
            )
        )

    mine = next((p for p in participants if p.user_id == viewer_id), None)
    return FamilyQuestOut(
        id=q.id,
        circle_id=q.circle_id,
        title=q.title,
        description=q.description,
        category=q.category,
        instructions=list(q.instructions or []),
        difficulty=q.difficulty,
        quest_type=q.quest_type,
        status=q.status,
        due_date=q.due_date.isoformat() if q.due_date else None,
        points_reward=q.points_reward,
        ai_generated=q.ai_generated,
        created_by_model=q.created_by_model,
        source_conversation_id=q.source_conversation_id,
        source_activity_id=q.source_activity_id,
        source_memory_ids=list(q.source_memory_ids or []),
        challenge_kind=q.challenge_kind or "quest",
        verification_source=q.verification_source or "self_reported",
        objective_type=q.objective_type,
        linked_room_id=q.linked_room_id,
        participants=participants,
        responses=responses,
        my_status=mine.completion_status if mine else "not_joined",
        created_at=q.created_at.isoformat(),
    )


def _compute_badges_and_streak(completed_dates: list[date], collective_points: int, completed_count: int) -> tuple[int, list[str]]:
    streak = 0
    if completed_dates:
        weeks = {d.isocalendar()[:2] for d in completed_dates}
        today_iso = date.today().isocalendar()[:2]
        # Walk backwards cleanly without punishing a missed day inside the same week.
        cur = date.today()
        if today_iso not in weeks:
            cur = cur - timedelta(days=7)
        while cur.isocalendar()[:2] in weeks:
            streak += 1
            cur = cur - timedelta(days=7)

    badges: list[str] = []
    if completed_count >= 1:
        badges.append("First Quest Shared")
    if completed_count >= 3:
        badges.append("Conversation Keeper")
    if collective_points >= 100:
        badges.append("100 Family Points")
    if streak >= 2:
        badges.append("Weekly Regular")
    return streak, badges


@router.get("/circles/{circle_id}/quests", response_model=QuestsDashboardOut)
async def list_quests(
    circle_id: str,
    quest_type: str | None = Query(default=None, alias="questType"),
    category: str | None = Query(default=None),
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> QuestsDashboardOut:
    await require_circle_member(db, circle_id, user.id)
    stmt = select(FamilyQuest).where(FamilyQuest.circle_id == circle_id)
    if quest_type:
        stmt = stmt.where(FamilyQuest.quest_type == quest_type)
    if category:
        stmt = stmt.where(FamilyQuest.category == category)
    rows = list((await db.execute(stmt.order_by(FamilyQuest.created_at.desc()).limit(50))).scalars().all())
    quests_out = [await _serialize_quest(db, q, user.id) for q in rows]

    # Collective circle rewards (non-competitive).
    all_parts = (
        await db.execute(
            select(QuestParticipant)
            .join(FamilyQuest, FamilyQuest.id == QuestParticipant.quest_id)
            .where(FamilyQuest.circle_id == circle_id)
        )
    ).scalars().all()
    collective_points = sum(p.points_earned for p in all_parts)
    completed_parts = [p for p in all_parts if p.completion_status == "completed" and p.completed_at]
    completed_count = len(completed_parts)
    completed_dates = [p.completed_at.date() for p in completed_parts if p.completed_at]
    streak, badges = _compute_badges_and_streak(completed_dates, collective_points, completed_count)

    return QuestsDashboardOut(
        quests=quests_out,
        collective_points=collective_points,
        completed_count=completed_count,
        weekly_streak=streak,
        badges=badges,
    )


@router.post("/circles/{circle_id}/quests", response_model=FamilyQuestOut, status_code=201)
async def create_custom_quest(
    circle_id: str,
    body: QuestCreateIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FamilyQuestOut:
    await require_circle_member(db, circle_id, user.id)
    parsed_due: date | None = None
    if body.due_date:
        try:
            parsed_due = date.fromisoformat(body.due_date)
        except ValueError as exc:
            raise ValidationAppError("dueDate must be YYYY-MM-DD.") from exc
        if parsed_due < date.today():
            raise ValidationAppError("Due date cannot be in the past.")
    # Always derive points server-side from difficulty to prevent point farming.
    points_reward = {"easy": 15, "medium": 25, "deep": 40}.get(body.difficulty, 15)
    q = FamilyQuest(
        circle_id=circle_id,
        title=body.title.strip(),
        description=body.description.strip(),
        category=body.category,
        instructions=[i.strip() for i in body.instructions if i.strip()][:5] or ["Share a short voice note or text reply."],
        difficulty=body.difficulty,
        quest_type=body.quest_type,
        due_date=parsed_due,
        points_reward=points_reward,
        ai_generated=False,
        created_by=user.id,
        challenge_kind=body.challenge_kind if body.challenge_kind in ("quest", "call_challenge") else "quest",
        objective_type=body.objective_type or "custom",
    )
    db.add(q)
    await db.flush()
    db.add(QuestParticipant(quest_id=q.id, user_id=user.id, participation_status="joined"))
    await db.commit()
    await db.refresh(q)
    return await _serialize_quest(db, q, user.id)


@router.post("/circles/{circle_id}/quests/generate", response_model=FamilyQuestOut, status_code=201)
async def generate_ai_quest(
    circle_id: str,
    body: QuestGenerateIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
    chat: ChatModelProvider = Depends(get_quest_chat),
    decisions: DecisionService = Depends(get_quest_decisions),
) -> FamilyQuestOut:
    """Use Sarvam 105B + Prism to generate a contextual, non-repeating family quest."""
    await require_circle_member(db, circle_id, user.id)
    member_rows = (
        await db.execute(
            select(FamilyMember, Profile)
            .join(Profile, Profile.id == FamilyMember.user_id)
            .where(FamilyMember.circle_id == circle_id, FamilyMember.status == "active")
        )
    ).all()
    prior_titles = list(
        (
            await db.execute(
                select(FamilyQuest.title)
                .where(FamilyQuest.circle_id == circle_id)
                .order_by(FamilyQuest.created_at.desc())
                .limit(12)
            )
        )
        .scalars()
        .all()
    )

    context_parts = [
        f"Family size: {len(member_rows)}",
        "Languages: " + ", ".join(sorted({p.preferred_spoken_language for _, p in member_rows})),
        "Relationships: " + ", ".join(sorted({fm.relationship or fm.generation_label or "family" for fm, _ in member_rows})),
    ]
    if prior_titles:
        context_parts.append("Avoid repeating these existing quests: " + "; ".join(prior_titles))
    if body.context_note:
        context_parts.append(f"Topic note: {body.context_note.strip()[:240]}")
    if body.source_activity_id:
        act = await db.get(ThreeGenerationsActivity, body.source_activity_id)
        if act and act.circle_id == circle_id:
            context_parts.append(f"Follow-up from Three Generations question: {act.question}")
    if body.source_conversation_id:
        conv = await db.get(Conversation, body.source_conversation_id)
        if conv and conv.circle_id == circle_id:
            msgs = (
                await db.execute(
                    select(Message)
                    .where(Message.conversation_id == conv.id, Message.deleted_at.is_(None))
                    .order_by(Message.created_at.desc())
                    .limit(3)
                )
            ).scalars().all()
            snippets: list[str] = []
            for m in msgs:
                if m.text_body:
                    snippets.append(m.text_body[:120])
                elif m.message_type == "voice":
                    tr = (
                        await db.execute(
                            select(MessageTranscript.transcript_text)
                            .where(MessageTranscript.message_id == m.id)
                            .order_by(MessageTranscript.created_at.desc())
                            .limit(1)
                        )
                    ).scalar_one_or_none()
                    if tr:
                        snippets.append(tr[:120])
            if snippets:
                context_parts.append(f"Conversation '{conv.title}': " + " | ".join(snippets))

    # Optionally choose best category via Sarvam Prism if user left it unset.
    chosen_category = body.category
    if not chosen_category:
        chosen_category = "daily_connection"
        try:
            rank = await decisions.score_choices(
                text="\n".join(context_parts),
                choices=list(QUEST_CATEGORIES),
                criteria="Choose the best family quest category for this circle's context.",
                model_id=settings.default_decision_model,
            )
            if rank.label in QUEST_CATEGORIES:
                chosen_category = rank.label
            await record_job_run(
                db,
                job_type="quest_category_rank",
                model_id=rank.model_id,
                status="ok",
                user_id=user.id,
                circle_id=circle_id,
                latency_ms=rank.latency_ms,
                estimated_credits=0.1,
            )
        except (ProviderError, CreditExhaustedError):
            pass

    await check_credit_reserve(db, settings)
    res = await chat.generate(
        model_id=settings.interactive_chat_model,
        messages=[
            {
                "role": "system",
                "content": (
                    "Design one warm, realistic, non-childish family bonding quest. "
                    "Never infer emotions, conflict, or stereotypes. "
                    'Return ONLY JSON: {"title": "...", "description": "...", "instructions": ["step 1", "step 2", "step 3"]}.'
                ),
            },
            {
                "role": "user",
                "content": (
                    f"Quest type: {body.quest_type}\nCategory: {chosen_category}\nDifficulty: {body.difficulty}\n"
                    + "\n".join(context_parts)
                ),
            },
        ],
        max_tokens=360,
    )
    title = "Share a family memory together"
    description = "Ask one family member about a small story they still love telling."
    instructions = [
        "Send a short voice note or text message with your question.",
        "Listen or read their response in your preferred language.",
        "Ask one follow-up question to keep the story going.",
    ]
    try:
        parsed = json.loads(strip_json_fence(res.text))
        if parsed.get("title"):
            title = str(parsed["title"]).strip()[:180]
        if parsed.get("description"):
            description = str(parsed["description"]).strip()[:600]
        if isinstance(parsed.get("instructions"), list) and parsed["instructions"]:
            instructions = [str(x).strip() for x in parsed["instructions"] if str(x).strip()][:5]
    except json.JSONDecodeError:
        pass

    points = {"easy": 15, "medium": 25, "deep": 40}.get(body.difficulty, 20)
    due = date.today() + timedelta(days=7 if body.quest_type == "weekly" else 1)
    q = FamilyQuest(
        circle_id=circle_id,
        title=title,
        description=description,
        category=chosen_category,
        instructions=instructions,
        difficulty=body.difficulty,
        quest_type=body.quest_type,
        due_date=due,
        points_reward=points,
        ai_generated=True,
        created_by_model=res.model_id,
        source_conversation_id=body.source_conversation_id,
        source_activity_id=body.source_activity_id,
        created_by=user.id,
    )
    db.add(q)
    await db.flush()
    db.add(QuestParticipant(quest_id=q.id, user_id=user.id, participation_status="joined"))
    await record_job_run(
        db,
        job_type="quest_generate",
        model_id=res.model_id,
        status="ok",
        user_id=user.id,
        circle_id=circle_id,
        input_tokens=res.input_tokens,
        output_tokens=res.output_tokens,
        latency_ms=res.latency_ms,
        estimated_credits=0.4,
    )
    await db.commit()
    await db.refresh(q)
    return await _serialize_quest(db, q, user.id)


@router.post("/quests/{quest_id}/join", response_model=FamilyQuestOut)
async def join_quest(
    quest_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FamilyQuestOut:
    q = await db.get(FamilyQuest, quest_id)
    if q is None:
        raise NotFoundError("Quest not found.")
    await require_circle_member(db, q.circle_id, user.id)
    # Deduplicate repeated "Start conversation" clicks for the same quest.
    existing_conv = (
        await db.execute(
            select(Conversation).where(Conversation.circle_id == q.circle_id, Conversation.linked_quest_id == q.id)
        )
    ).scalars().first()
    if existing_conv is not None:
        return ConversationOut(
            id=existing_conv.id,
            circle_id=existing_conv.circle_id,
            title=existing_conv.title,
            conversation_type=existing_conv.conversation_type,
            status=existing_conv.status,
            linked_quest_id=existing_conv.linked_quest_id,
            member_ids=[user.id],
        )
    existing = (
        await db.execute(
            select(QuestParticipant).where(QuestParticipant.quest_id == q.id, QuestParticipant.user_id == user.id)
        )
    ).scalar_one_or_none()
    if existing is None:
        db.add(QuestParticipant(quest_id=q.id, user_id=user.id, participation_status="joined"))
        try:
            await db.commit()
        except IntegrityError:
            await db.rollback()
    return await _serialize_quest(db, q, user.id)


@router.post("/quests/{quest_id}/responses", response_model=FamilyQuestOut, status_code=201)
async def submit_quest_response(
    quest_id: str,
    text_response: str | None = Form(default=None, alias="textResponse"),
    duration_sec: int = Form(default=0, alias="durationSec"),
    audio: UploadFile | None = File(default=None),
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
    stt: SpeechToTextService = Depends(get_quest_stt),
) -> FamilyQuestOut:
    q = await db.get(FamilyQuest, quest_id)
    if q is None:
        raise NotFoundError("Quest not found.")
    await require_circle_member(db, q.circle_id, user.id)
    # Deduplicate repeated "Start conversation" clicks for the same quest.
    existing_conv = (
        await db.execute(
            select(Conversation).where(Conversation.circle_id == q.circle_id, Conversation.linked_quest_id == q.id)
        )
    ).scalars().first()
    if existing_conv is not None:
        return ConversationOut(
            id=existing_conv.id,
            circle_id=existing_conv.circle_id,
            title=existing_conv.title,
            conversation_type=existing_conv.conversation_type,
            status=existing_conv.status,
            linked_quest_id=existing_conv.linked_quest_id,
            member_ids=[user.id],
        )

    if q.due_date is not None and q.due_date < date.today():
        raise ValidationAppError("This quest has passed its due date.")

    clean_text = (text_response or "").strip() or None
    if audio is None and not clean_text:
        raise ValidationAppError("Write a short response or upload a voice recording.")
    if audio is None and clean_text and len(clean_text) < 3:
        raise ValidationAppError("Please share at least a short phrase (3+ characters) or a voice note.")
    if audio is None and q.objective_type in ("call", "group_call"):
        ended_ids = list(
            (
                await db.execute(
                    select(CallRoom.id).where(CallRoom.circle_id == q.circle_id, CallRoom.status == "ended")
                )
            )
            .scalars()
            .all()
        )
        real_call = False
        if ended_ids:
            counts = (
                await db.execute(
                    select(CallParticipant.room_id, func.count(CallParticipant.id))
                    .where(CallParticipant.room_id.in_(ended_ids), CallParticipant.joined_at.is_not(None))
                    .group_by(CallParticipant.room_id)
                )
            ).all()
            real_call = any(int(c) >= 2 for _, c in counts)
        if not real_call:
            raise ValidationAppError("Complete a real family call with at least one relative in Connect first to finish this call challenge.")

    prof = await db.get(Profile, user.id)
    lang = prof.preferred_spoken_language if prof else "en-IN"
    audio_path: str | None = None
    transcript: str | None = None

    if audio is not None:
        content_type = (audio.content_type or "audio/webm").split(";")[0].strip().lower()
        if content_type not in ALLOWED_AUDIO_TYPES:
            raise ValidationAppError(f"Unsupported audio format: {content_type}")
        data = await audio.read()
        if not data or len(data) > settings.max_audio_upload_mb * 1024 * 1024:
            raise ValidationAppError("Invalid audio size.")
        audio_path = storage_service.build_key(q.circle_id, q.id, audio.filename or "quest-voice.webm")
        await storage_service.put_bytes("message-audio", audio_path, data, content_type)
        try:
            await check_credit_reserve(db, settings)
            stt_res = await stt.transcribe(data, filename=audio.filename or "quest.webm", content_type=content_type, language_hint=lang)
            transcript = stt_res.text
            lang = stt_res.language_code or lang
            await record_job_run(
                db,
                job_type="quest_stt",
                model_id=stt_res.model_id,
                status="ok",
                user_id=user.id,
                circle_id=q.circle_id,
                latency_ms=stt_res.latency_ms,
                estimated_credits=0.5,
            )
        except (ProviderError, CreditExhaustedError):
            pass

    # Guard against accidental rapid double-submits of identical text replies.
    if audio is None and clean_text:
        recent_dup = (
            await db.execute(
                select(QuestResponse)
                .where(
                    QuestResponse.quest_id == q.id,
                    QuestResponse.user_id == user.id,
                    QuestResponse.text_response == clean_text,
                    QuestResponse.audio_path.is_(None),
                )
                .order_by(QuestResponse.created_at.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        if recent_dup is not None:
            recent_at = recent_dup.created_at
            if recent_at.tzinfo is None:
                from datetime import timezone

                recent_at = recent_at.replace(tzinfo=timezone.utc)
            if (utcnow() - recent_at).total_seconds() < 10:
                return await _serialize_quest(db, q, user.id)

    db.add(
        QuestResponse(
            quest_id=q.id,
            user_id=user.id,
            text_response=clean_text,
            audio_path=audio_path,
            duration_sec=duration_sec if audio is not None else None,
            transcript=transcript,
            language_code=lang,
        )
    )

    # Award points ONCE per (quest_id, user_id) — never duplicate rewards on additional replies.
    qp = (
        await db.execute(
            select(QuestParticipant).where(QuestParticipant.quest_id == q.id, QuestParticipant.user_id == user.id)
        )
    ).scalar_one_or_none()
    if qp is None:
        qp = QuestParticipant(
            quest_id=q.id,
            user_id=user.id,
            participation_status="joined",
            completion_status="completed",
            points_earned=q.points_reward,
            completed_at=utcnow(),
        )
        db.add(qp)
        q.verification_source = "verified_voice" if audio_path else "self_reported"
        await record_connection_event(
            db,
            circle_id=q.circle_id,
            user_id=user.id,
            event_type="quest_completed",
            ref_id=q.id,
            verification="verified" if audio_path else "self_reported",
        )
    elif qp.completion_status != "completed":
        qp.completion_status = "completed"
        qp.points_earned = q.points_reward
        qp.completed_at = utcnow()
        q.verification_source = "verified_voice" if audio_path else "self_reported"
        await record_connection_event(
            db,
            circle_id=q.circle_id,
            user_id=user.id,
            event_type="quest_completed",
            ref_id=q.id,
            verification="verified" if audio_path else "self_reported",
        )

    if q.quest_type == "individual":
        q.status = "completed"
    elif q.quest_type == "group":
        done_count = int(
            (
                await db.execute(
                    select(func.count(QuestParticipant.id)).where(
                        QuestParticipant.quest_id == q.id,
                        QuestParticipant.completion_status == "completed",
                    )
                )
            ).scalar_one()
            or 0
        )
        if done_count >= 2:
            q.status = "completed"
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
    return await _serialize_quest(db, q, user.id)


@router.post("/quests/{quest_id}/start-conversation", response_model=ConversationOut, status_code=201)
async def start_conversation_from_quest(
    quest_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ConversationOut:
    """Connect Family Quest -> Conversation Relay."""
    q = await db.get(FamilyQuest, quest_id)
    if q is None:
        raise NotFoundError("Quest not found.")
    await require_circle_member(db, q.circle_id, user.id)
    # Deduplicate repeated "Start conversation" clicks for the same quest.
    existing_conv = (
        await db.execute(
            select(Conversation).where(Conversation.circle_id == q.circle_id, Conversation.linked_quest_id == q.id)
        )
    ).scalars().first()
    if existing_conv is not None:
        return ConversationOut(
            id=existing_conv.id,
            circle_id=existing_conv.circle_id,
            title=existing_conv.title,
            conversation_type=existing_conv.conversation_type,
            status=existing_conv.status,
            linked_quest_id=existing_conv.linked_quest_id,
            member_ids=[user.id],
        )

    conv = Conversation(
        circle_id=q.circle_id,
        title=q.title[:140],
        conversation_type="quest",
        linked_quest_id=q.id,
        created_by=user.id,
    )
    db.add(conv)
    await db.flush()
    db.add(ConversationMember(conversation_id=conv.id, user_id=user.id))
    desc = (q.description or "").strip()
    seed_body = f"[Family Quest] {q.title}" + (f" — {desc}" if desc else "")
    db.add(
        Message(
            conversation_id=conv.id,
            sender_id=user.id,
            message_type="system",
            text_body=seed_body,
            processing_status="ready",
        )
    )
    await db.commit()
    return ConversationOut(
        id=conv.id,
        circle_id=conv.circle_id,
        title=conv.title,
        conversation_type=conv.conversation_type,
        status=conv.status,
        linked_quest_id=conv.linked_quest_id,
        member_ids=[user.id],
    )


CALL_CHALLENGE_PRESETS = [
    {
        "key": "five_minute_connect",
        "title": "5-Minute Connect",
        "description": "Call one family member for a quick, unhurried check-in.",
        "category": "daily_connection",
        "objectiveType": "call",
        "questType": "daily",
        "difficulty": "easy",
    },
    {
        "key": "grandmas_stories",
        "title": "Grandma's Stories",
        "description": "Learn one childhood story from a grandparent or elder.",
        "category": "childhood_stories",
        "objectiveType": "ask_grandma",
        "questType": "weekly",
        "difficulty": "medium",
    },
    {
        "key": "sunday_family_hour",
        "title": "Sunday Family Hour",
        "description": "Organise a group family conversation with 2+ relatives.",
        "category": "daily_connection",
        "objectiveType": "group_call",
        "questType": "group",
        "difficulty": "medium",
    },
    {
        "key": "recipe_exchange",
        "title": "Recipe Exchange",
        "description": "Call or send a voice note to learn one traditional family recipe.",
        "category": "family_traditions",
        "objectiveType": "recipe",
        "questType": "weekly",
        "difficulty": "medium",
    },
    {
        "key": "generations_connect",
        "title": "Generations Connect",
        "description": "Ask three generations the same question inside Three Generations.",
        "category": "generational_learning",
        "objectiveType": "voice_chain",
        "questType": "group",
        "difficulty": "deep",
    },
    {
        "key": "just_checking_in",
        "title": "Just Checking In",
        "description": "Reach out to someone in your circle without needing a special reason.",
        "category": "daily_connection",
        "objectiveType": "call",
        "questType": "daily",
        "difficulty": "easy",
    },
]


@router.get("/circles/{circle_id}/challenge-presets")
async def list_call_challenge_presets(
    circle_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, str]]:
    await require_circle_member(db, circle_id, user.id)
    return CALL_CHALLENGE_PRESETS
