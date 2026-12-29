import json
from datetime import date, timedelta

from fastapi import APIRouter, Depends, File, Form, Response, UploadFile
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthUser, get_current_user
from app.core.config import Settings, get_settings
from app.core.errors import AppError, CreditExhaustedError, ForbiddenError, NotFoundError, ProviderError, ValidationAppError
from app.db.base import utcnow
from app.db.session import get_db
from app.models.entities import (
    Conversation,
    ConversationMember,
    FamilyMember,
    FamilyQuest,
    FamilyRoundtable,
    GenerationParticipant,
    GenerationResponse,
    Message,
    PerspectiveComparison,
    Profile,
    QuestParticipant,
    ThreeGenerationsActivity,
)
from app.schemas.api import (
    ConversationOut,
    FamilyQuestOut,
    FamilyRoundtableOut,
    GenerationParticipantOut,
    GenerationResponseOut,
    PerspectiveComparisonOut,
    ThreeGenActivityOut,
    ThreeGenCreateIn,
)
from app.services.access import require_circle_member
from app.services.sarvam.chat import ChatModelProvider, strip_json_fence
from app.services.sarvam.client import check_credit_reserve, record_job_run
from app.services.sarvam.speech_to_text import SpeechToTextService
from app.services.sarvam.text_to_speech import TextToSpeechService
from app.services.sarvam.translation import TranslationService
from app.services.storage import ALLOWED_AUDIO_TYPES, storage_service

router = APIRouter(tags=["three-generations"])


def get_tg_chat() -> ChatModelProvider:
    return ChatModelProvider()


def get_tg_stt() -> SpeechToTextService:
    return SpeechToTextService()


def get_tg_translator() -> TranslationService:
    return TranslationService()


def get_tg_tts() -> TextToSpeechService:
    return TextToSpeechService()


async def _serialize_activity(
    db: AsyncSession,
    act: ThreeGenerationsActivity,
    viewer_id: str,
    viewer_lang: str,
    translator: TranslationService | None = None,
) -> ThreeGenActivityOut:
    member_meta = {
        fm.user_id: fm
        for fm in (
            await db.execute(select(FamilyMember).where(FamilyMember.circle_id == act.circle_id))
        ).scalars().all()
    }
    part_rows = (
        await db.execute(
            select(GenerationParticipant, Profile)
            .join(Profile, Profile.id == GenerationParticipant.user_id)
            .where(GenerationParticipant.activity_id == act.id)
        )
    ).all()
    resp_rows = (
        await db.execute(
            select(GenerationResponse, Profile)
            .join(Profile, Profile.id == GenerationResponse.user_id)
            .where(GenerationResponse.activity_id == act.id)
            .order_by(GenerationResponse.created_at.asc())
        )
    ).all()

    participants = [
        GenerationParticipantOut(
            user_id=gp.user_id,
            display_name=prof.display_name or "Family member",
            relationship=member_meta.get(gp.user_id).relationship if member_meta.get(gp.user_id) else None,
            generation_label=member_meta.get(gp.user_id).generation_label if member_meta.get(gp.user_id) else None,
            preferred_language=prof.preferred_spoken_language,
            response_status=gp.response_status,
        )
        for gp, prof in part_rows
    ]

    responses: list[GenerationResponseOut] = []
    cache_dirty = False
    for gr, prof in resp_rows:
        fm = member_meta.get(gr.user_id)
        source_text = (gr.transcript or gr.response_text or "").strip()
        translated: str | None = None
        if source_text and gr.original_language != viewer_lang:
            cache = dict(gr.translations_json or {})
            if viewer_lang in cache:
                translated = str(cache[viewer_lang])
            elif translator is not None:
                try:
                    tr_res = await translator.translate(
                        source_text,
                        source_language=gr.original_language,
                        target_language=viewer_lang,
                        style="natural",
                    )
                    translated = tr_res.translated_text
                    cache[viewer_lang] = translated
                    gr.translations_json = cache
                    cache_dirty = True
                except ProviderError:
                    pass
        audio_url = (
            await storage_service.create_signed_url("message-audio", gr.audio_path)
            if gr.audio_path
            else None
        )
        responses.append(
            GenerationResponseOut(
                id=gr.id,
                user_id=gr.user_id,
                display_name=prof.display_name or "Family member",
                relationship=fm.relationship if fm else None,
                generation_label=fm.generation_label if fm else None,
                response_text=gr.response_text,
                original_audio_url=audio_url,
                duration_sec=gr.duration_sec,
                transcript=gr.transcript,
                original_language=gr.original_language,
                translated_text=translated,
                created_at=gr.created_at.isoformat(),
            )
        )
    if cache_dirty:
        await db.commit()

    comp = (
        await db.execute(select(PerspectiveComparison).where(PerspectiveComparison.activity_id == act.id))
    ).scalar_one_or_none()
    comp_out = (
        PerspectiveComparisonOut(
            shared_themes=list(comp.shared_themes or []),
            differences=list(comp.differences or []),
            highlights=list(comp.highlights or []),
            summary=comp.summary,
            suggested_followup_question=comp.suggested_followup_question,
            model_id=comp.model_id,
            generated_at=comp.generated_at.isoformat(),
        )
        if comp
        else None
    )

    rt = (
        await db.execute(
            select(FamilyRoundtable)
            .where(FamilyRoundtable.activity_id == act.id)
            .order_by(FamilyRoundtable.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    rt_out: FamilyRoundtableOut | None = None
    if rt is not None:
        audio_url = (
            await storage_service.create_signed_url("generated-audio", rt.narration_audio_path)
            if rt.narration_audio_path
            else None
        )
        rt_out = FamilyRoundtableOut(
            id=rt.id,
            title=rt.title,
            script=rt.script,
            narration_audio_url=audio_url,
            narration_language=rt.narration_language,
            narration_duration_sec=rt.narration_duration_sec,
            tts_model=rt.tts_model,
            status=rt.status,
            next_quest_suggestion=rt.next_quest_suggestion,
            created_at=rt.created_at.isoformat(),
        )

    return ThreeGenActivityOut(
        id=act.id,
        circle_id=act.circle_id,
        question=act.question,
        category=act.category,
        status=act.status,
        allow_partial_comparison=act.allow_partial_comparison,
        source_conversation_id=act.source_conversation_id,
        participants=participants,
        responses=responses,
        comparison=comp_out,
        roundtable=rt_out,
        created_at=act.created_at.isoformat(),
        completed_at=act.completed_at.isoformat() if act.completed_at else None,
    )


@router.get("/circles/{circle_id}/three-generations", response_model=list[ThreeGenActivityOut])
async def list_activities(
    circle_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ThreeGenActivityOut]:
    await require_circle_member(db, circle_id, user.id)
    if body.source_conversation_id:
        src_conv = await db.get(Conversation, body.source_conversation_id)
        if src_conv is None or src_conv.circle_id != circle_id:
            raise ValidationAppError("Source conversation does not belong to this family circle.")
    prof = await db.get(Profile, user.id)
    viewer_lang = prof.preferred_spoken_language if prof else "en-IN"
    rows = (
        await db.execute(
            select(ThreeGenerationsActivity)
            .where(ThreeGenerationsActivity.circle_id == circle_id)
            .order_by(ThreeGenerationsActivity.created_at.desc())
            .limit(30)
        )
    ).scalars().all()
    return [await _serialize_activity(db, a, user.id, viewer_lang) for a in rows]


@router.post("/circles/{circle_id}/three-generations", response_model=ThreeGenActivityOut, status_code=201)
async def create_activity(
    circle_id: str,
    body: ThreeGenCreateIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ThreeGenActivityOut:
    await require_circle_member(db, circle_id, user.id)
    if body.source_conversation_id:
        src_conv = await db.get(Conversation, body.source_conversation_id)
        if src_conv is None or src_conv.circle_id != circle_id:
            raise ValidationAppError("Source conversation does not belong to this family circle.")
    active_ids = list(
        (
            await db.execute(
                select(FamilyMember.user_id).where(
                    FamilyMember.circle_id == circle_id, FamilyMember.status == "active"
                )
            )
        )
        .scalars()
        .all()
    )
    selected = [uid for uid in body.participant_user_ids if uid in active_ids] or active_ids
    if user.id not in selected:
        selected.append(user.id)

    act = ThreeGenerationsActivity(
        circle_id=circle_id,
        question=body.question.strip(),
        category=body.category,
        allow_partial_comparison=body.allow_partial_comparison,
        source_conversation_id=body.source_conversation_id,
        created_by=user.id,
    )
    db.add(act)
    await db.flush()
    for uid in dict.fromkeys(selected):
        db.add(GenerationParticipant(activity_id=act.id, user_id=uid, response_status="pending"))
    await db.commit()
    await db.refresh(act)
    prof = await db.get(Profile, user.id)
    return await _serialize_activity(db, act, user.id, prof.preferred_spoken_language if prof else "en-IN")


@router.get("/three-generations/{activity_id}", response_model=ThreeGenActivityOut)
async def get_activity(
    activity_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    translator: TranslationService = Depends(get_tg_translator),
) -> ThreeGenActivityOut:
    act = await db.get(ThreeGenerationsActivity, activity_id)
    if act is None:
        raise NotFoundError("Three Generations activity not found.")
    await require_circle_member(db, act.circle_id, user.id)
    prof = await db.get(Profile, user.id)
    return await _serialize_activity(
        db, act, user.id, prof.preferred_spoken_language if prof else "en-IN", translator=translator
    )


@router.post("/three-generations/{activity_id}/responses", response_model=ThreeGenActivityOut, status_code=201)
async def submit_activity_response(
    activity_id: str,
    response_text: str | None = Form(default=None, alias="responseText"),
    duration_sec: int = Form(default=0, alias="durationSec"),
    language_code: str | None = Form(default=None, alias="languageCode"),
    audio: UploadFile | None = File(default=None),
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
    stt: SpeechToTextService = Depends(get_tg_stt),
    translator: TranslationService = Depends(get_tg_translator),
) -> ThreeGenActivityOut:
    act = await db.get(ThreeGenerationsActivity, activity_id)
    if act is None:
        raise NotFoundError("Three Generations activity not found.")
    await require_circle_member(db, act.circle_id, user.id)

    # If explicit participants were selected for this activity, only they may respond (T4).
    existing_parts = list(
        (await db.execute(select(GenerationParticipant.user_id).where(GenerationParticipant.activity_id == act.id)))
        .scalars()
        .all()
    )
    if existing_parts and user.id not in existing_parts:
        raise ForbiddenError("You are not a participant in this Three Generations activity.")

    clean_text = (response_text or "").strip() or None
    if audio is None and not clean_text:
        raise ValidationAppError("Write an answer or upload a voice recording.")

    prof = await db.get(Profile, user.id)
    lang = (language_code or (prof.preferred_spoken_language if prof else "en-IN")).strip()
    audio_path: str | None = None
    transcript: str | None = None

    if audio is not None:
        content_type = (audio.content_type or "audio/webm").split(";")[0].strip().lower()
        if content_type not in ALLOWED_AUDIO_TYPES:
            raise ValidationAppError(f"Unsupported audio format: {content_type}")
        data = await audio.read()
        if not data or len(data) > settings.max_audio_upload_mb * 1024 * 1024:
            raise ValidationAppError("Invalid audio size.")
        audio_path = storage_service.build_key(act.circle_id, act.id, f"{user.id}-{audio.filename or 'answer.webm'}")
        await storage_service.put_bytes("message-audio", audio_path, data, content_type)
        try:
            await check_credit_reserve(db, settings)
            stt_res = await stt.transcribe(
                data,
                filename=audio.filename or "answer.webm",
                content_type=content_type,
                language_hint=lang,
            )
            transcript = stt_res.text
            lang = stt_res.language_code or lang
            await record_job_run(
                db,
                job_type="three_gen_stt",
                model_id=stt_res.model_id,
                status="ok",
                user_id=user.id,
                circle_id=act.circle_id,
                latency_ms=stt_res.latency_ms,
                estimated_credits=0.5,
            )
        except (ProviderError, CreditExhaustedError):
            pass

    existing = (
        await db.execute(
            select(GenerationResponse).where(
                GenerationResponse.activity_id == act.id,
                GenerationResponse.user_id == user.id,
            )
        )
    ).scalar_one_or_none()
    if existing is None:
        db.add(
            GenerationResponse(
                activity_id=act.id,
                user_id=user.id,
                response_text=clean_text,
                audio_path=audio_path,
                duration_sec=duration_sec if audio is not None else None,
                transcript=transcript,
                original_language=lang,
                translations_json={},
            )
        )
    else:
        existing.response_text = clean_text
        if audio_path:
            existing.audio_path = audio_path
            existing.duration_sec = duration_sec
        else:
            existing.audio_path = None
            existing.duration_sec = None
        existing.transcript = transcript
        existing.original_language = lang
        existing.translations_json = {}

    # Clear stale comparison & roundtable when a response is updated after comparison/completion (T10).
    if act.status in ("compared", "completed"):
        await db.execute(delete(PerspectiveComparison).where(PerspectiveComparison.activity_id == act.id))
        await db.execute(delete(FamilyRoundtable).where(FamilyRoundtable.activity_id == act.id))
        act.status = "collecting"
        act.completed_at = None

    gp = (
        await db.execute(
            select(GenerationParticipant).where(
                GenerationParticipant.activity_id == act.id,
                GenerationParticipant.user_id == user.id,
            )
        )
    ).scalar_one_or_none()
    if gp is None:
        db.add(GenerationParticipant(activity_id=act.id, user_id=user.id, response_status="responded"))
    else:
        gp.response_status = "responded"

    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise AppError(409, "duplicate_response", "Your response was already submitted. Please refresh and try again.")
    return await _serialize_activity(
        db, act, user.id, prof.preferred_spoken_language if prof else "en-IN", translator=translator
    )


@router.post("/three-generations/{activity_id}/compare", response_model=ThreeGenActivityOut)
async def compare_perspectives(
    activity_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
    chat: ChatModelProvider = Depends(get_tg_chat),
) -> ThreeGenActivityOut:
    """Generate a grounded Family Perspective Map strictly from submitted answers."""
    act = await db.get(ThreeGenerationsActivity, activity_id)
    if act is None:
        raise NotFoundError("Three Generations activity not found.")
    await require_circle_member(db, act.circle_id, user.id)

    member_meta = {
        fm.user_id: fm
        for fm in (
            await db.execute(select(FamilyMember).where(FamilyMember.circle_id == act.circle_id))
        ).scalars().all()
    }
    resp_rows = (
        await db.execute(
            select(GenerationResponse, Profile)
            .join(Profile, Profile.id == GenerationResponse.user_id)
            .where(GenerationResponse.activity_id == act.id)
            .order_by(GenerationResponse.created_at.asc())
        )
    ).all()
    if len(resp_rows) < 2:
        raise ValidationAppError("At least 2 family responses are needed to compare perspectives.")

    entries: list[str] = []
    for gr, prof in resp_rows:
        content = (gr.transcript or gr.response_text or "").strip()
        if not content:
            continue
        fm = member_meta.get(gr.user_id)
        label = f"{prof.display_name or 'Member'}"
        if fm and (fm.relationship or fm.generation_label):
            label += f" ({fm.relationship or fm.generation_label})"
        entries.append(f"- {label} [{gr.original_language}]: {content[:400]}")

    await check_credit_reserve(db, settings)
    res = await chat.generate(
        model_id=settings.interactive_chat_model,
        messages=[
            {
                "role": "system",
                "content": (
                    "Compare these actual family responses respectfully. "
                    "STRICT RULES: Only reference ideas explicitly stated by participants. "
                    "Never invent opinions, never stereotype generations, and never make psychological inferences. "
                    'Return ONLY JSON: {"sharedThemes": ["..."], "differences": ["..."], "highlights": ["..."], '
                    '"summary": "...", "suggestedFollowupQuestion": "..."}.'
                ),
            },
            {"role": "user", "content": f"Question: {act.question}\n\nActual responses:\n" + "\n".join(entries)},
        ],
        max_tokens=500,
    )
    shared: list[str] = []
    diffs: list[str] = []
    highlights: list[str] = []
    summary = "Everyone shared thoughtful perspectives based on their own experience."
    followup: str | None = None
    try:
        parsed = json.loads(strip_json_fence(res.text))
        if isinstance(parsed.get("sharedThemes"), list):
            shared = [str(x).strip() for x in parsed["sharedThemes"] if str(x).strip()][:5]
        if isinstance(parsed.get("differences"), list):
            diffs = [str(x).strip() for x in parsed["differences"] if str(x).strip()][:5]
        if isinstance(parsed.get("highlights"), list):
            highlights = [str(x).strip() for x in parsed["highlights"] if str(x).strip()][:5]
        if parsed.get("summary"):
            summary = str(parsed["summary"]).strip()[:600]
        if parsed.get("suggestedFollowupQuestion"):
            followup = str(parsed["suggestedFollowupQuestion"]).strip()[:240]
    except json.JSONDecodeError:
        summary = res.text.strip()[:600]

    comp = (
        await db.execute(select(PerspectiveComparison).where(PerspectiveComparison.activity_id == act.id))
    ).scalar_one_or_none()
    if comp is None:
        db.add(
            PerspectiveComparison(
                activity_id=act.id,
                shared_themes=shared,
                differences=diffs,
                highlights=highlights,
                summary=summary,
                suggested_followup_question=followup,
                model_id=res.model_id,
            )
        )
    else:
        comp.shared_themes = shared
        comp.differences = diffs
        comp.highlights = highlights
        comp.summary = summary
        comp.suggested_followup_question = followup
        comp.model_id = res.model_id
        comp.generated_at = utcnow()

    act.status = "compared"
    await record_job_run(
        db,
        job_type="three_gen_compare",
        model_id=res.model_id,
        status="ok",
        user_id=user.id,
        circle_id=act.circle_id,
        input_tokens=res.input_tokens,
        output_tokens=res.output_tokens,
        latency_ms=res.latency_ms,
        estimated_credits=0.6,
    )
    await db.commit()
    prof = await db.get(Profile, user.id)
    return await _serialize_activity(db, act, user.id, prof.preferred_spoken_language if prof else "en-IN")


@router.post("/three-generations/{activity_id}/roundtable", response_model=ThreeGenActivityOut)
async def create_family_roundtable(
    activity_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
    chat: ChatModelProvider = Depends(get_tg_chat),
    tts: TextToSpeechService = Depends(get_tg_tts),
) -> ThreeGenActivityOut:
    """Create a clearly labelled AI narrator Family Roundtable recap (never clones family voices)."""
    act = await db.get(ThreeGenerationsActivity, activity_id)
    if act is None:
        raise NotFoundError("Three Generations activity not found.")
    await require_circle_member(db, act.circle_id, user.id)

    prof = await db.get(Profile, user.id)
    target_lang = prof.preferred_spoken_language if prof else "en-IN"
    resp_rows = (
        await db.execute(
            select(GenerationResponse, Profile)
            .join(Profile, Profile.id == GenerationResponse.user_id)
            .where(GenerationResponse.activity_id == act.id)
            .order_by(GenerationResponse.created_at.asc())
        )
    ).all()
    if len(resp_rows) < 2:
        raise ValidationAppError("At least 2 family responses are needed to create a Family Roundtable.")

    comp = (
        await db.execute(select(PerspectiveComparison).where(PerspectiveComparison.activity_id == act.id))
    ).scalar_one_or_none()
    quotes = "\n".join(
        f"- {p.display_name or 'Member'}: {(gr.transcript or gr.response_text or '')[:220]}"
        for gr, p in resp_rows
    )

    await check_credit_reserve(db, settings)
    res = await chat.generate(
        model_id=settings.interactive_chat_model,
        messages=[
            {
                "role": "system",
                "content": (
                    f"Write a short, warm 60–75 word (under 460 characters) narrator script in {target_lang} for a Family Roundtable audio recap. "
                    "Clearly begin as 'This is BaatLoop's AI narrator.' Never pretend to be a family member. "
                    "Introduce the question, highlight only the actual participant contributions provided, note shared themes and differences respectfully, "
                    "and end with one new discussion question for the next Family Quest. "
                    'Return ONLY JSON: {"title": "...", "script": "...", "nextQuestSuggestion": "..."}.'
                ),
            },
            {
                "role": "user",
                "content": f"Question: {act.question}\nActual quotes:\n{quotes}"
                + (f"\nComparison summary: {comp.summary}" if comp else ""),
            },
        ],
        max_tokens=450,
    )
    title = f"Family Roundtable: {act.question[:80]}"
    script = res.text.strip()
    next_quest: str | None = comp.suggested_followup_question if comp else None
    try:
        parsed = json.loads(strip_json_fence(res.text))
        if parsed.get("title"):
            title = str(parsed["title"]).strip()[:180]
        if parsed.get("script"):
            script = str(parsed["script"]).strip()[:1400]
        if parsed.get("nextQuestSuggestion"):
            next_quest = str(parsed["nextQuestSuggestion"]).strip()[:240]
    except json.JSONDecodeError:
        pass

    if not script:
        script = (
            f"This is BaatLoop's AI narrator. Today the family answered: {act.question} "
            + (comp.summary if comp else "Everyone shared thoughtful perspectives in their own words.")
        )[:1400]

    audio_path: str | None = None
    duration_sec: int | None = None
    tts_model: str | None = None
    rt_status = "text_only"
    try:
        tts_res = await tts.synthesize(script, target_language=target_lang)
        audio_path = storage_service.build_key(act.circle_id, act.id, f"roundtable-{target_lang}.wav")
        await storage_service.put_bytes("generated-audio", audio_path, tts_res.audio_bytes, tts_res.content_type)
        duration_sec = tts_res.duration_sec
        tts_model = tts_res.model_id
        rt_status = "ready"
        await record_job_run(
            db,
            job_type="roundtable_tts",
            model_id=tts_res.model_id,
            status="ok",
            user_id=user.id,
            circle_id=act.circle_id,
            latency_ms=tts_res.latency_ms,
            estimated_credits=0.75,
        )
    except ProviderError:
        rt_status = "text_only"

    db.add(
        FamilyRoundtable(
            activity_id=act.id,
            title=title,
            script=script,
            narration_audio_path=audio_path,
            narration_language=target_lang,
            narration_duration_sec=duration_sec,
            tts_model=tts_model,
            status=rt_status,
            next_quest_suggestion=next_quest,
        )
    )
    act.status = "completed"
    act.completed_at = utcnow()
    await record_job_run(
        db,
        job_type="roundtable_script",
        model_id=res.model_id,
        status="ok",
        user_id=user.id,
        circle_id=act.circle_id,
        input_tokens=res.input_tokens,
        output_tokens=res.output_tokens,
        latency_ms=res.latency_ms,
        estimated_credits=0.5,
    )
    await db.commit()
    return await _serialize_activity(db, act, user.id, target_lang)


@router.post("/three-generations/{activity_id}/next-quest", response_model=FamilyQuestOut, status_code=201)
async def create_quest_from_activity(
    activity_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FamilyQuestOut:
    """Complete the loop: Three Generations Roundtable -> new Family Quest."""
    act = await db.get(ThreeGenerationsActivity, activity_id)
    if act is None:
        raise NotFoundError("Three Generations activity not found.")
    await require_circle_member(db, act.circle_id, user.id)
    resp_count = len(
        (await db.execute(select(GenerationResponse.id).where(GenerationResponse.activity_id == act.id))).scalars().all()
    )
    if resp_count == 0:
        raise ValidationAppError("Add at least one family response before creating a follow-up quest.")
    existing_q = (
        await db.execute(
            select(FamilyQuest)
            .where(FamilyQuest.circle_id == act.circle_id, FamilyQuest.source_activity_id == act.id)
            .limit(1)
        )
    ).scalar_one_or_none()
    if existing_q is not None:
        return FamilyQuestOut(
            id=existing_q.id,
            circle_id=existing_q.circle_id,
            title=existing_q.title,
            description=existing_q.description,
            category=existing_q.category,
            instructions=list(existing_q.instructions or []),
            difficulty=existing_q.difficulty,
            quest_type=existing_q.quest_type,
            status=existing_q.status,
            due_date=existing_q.due_date.isoformat() if existing_q.due_date else None,
            points_reward=existing_q.points_reward,
            ai_generated=existing_q.ai_generated,
            created_by_model=existing_q.created_by_model,
            source_activity_id=existing_q.source_activity_id,
            participants=[],
            responses=[],
            my_status="pending",
            created_at=existing_q.created_at.isoformat(),
        )
    rt = (
        await db.execute(
            select(FamilyRoundtable)
            .where(FamilyRoundtable.activity_id == act.id)
            .order_by(FamilyRoundtable.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    comp = (
        await db.execute(select(PerspectiveComparison).where(PerspectiveComparison.activity_id == act.id))
    ).scalar_one_or_none()
    quest_title = (
        (rt.next_quest_suggestion if rt else None)
        or (comp.suggested_followup_question if comp else None)
        or f"Follow up on: {act.question[:80]}"
    )
    q = FamilyQuest(
        circle_id=act.circle_id,
        title=quest_title[:180],
        description=f"Inspired by your Three Generations discussion: “{act.question}”.",
        category="generational_learning",
        instructions=[
            "Pick one response from your Three Generations activity that surprised you.",
            "Record a short voice follow-up asking for a story behind it.",
            "Share what you discovered with the family.",
        ],
        difficulty="medium",
        quest_type="group",
        due_date=date.today() + timedelta(days=3),
        points_reward=25,
        ai_generated=True,
        created_by_model="three_generations_loop",
        source_activity_id=act.id,
        created_by=user.id,
    )
    db.add(q)
    await db.flush()
    db.add(QuestParticipant(quest_id=q.id, user_id=user.id, participation_status="joined"))
    await db.commit()
    await db.refresh(q)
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
        source_activity_id=q.source_activity_id,
        participants=[],
        responses=[],
        my_status="pending",
        created_at=q.created_at.isoformat(),
    )


@router.post("/three-generations/{activity_id}/continue-conversation", response_model=ConversationOut, status_code=201)
async def continue_activity_in_conversation(
    activity_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ConversationOut:
    """Connect Three Generations -> Conversation Relay."""
    act = await db.get(ThreeGenerationsActivity, activity_id)
    if act is None:
        raise NotFoundError("Three Generations activity not found.")
    await require_circle_member(db, act.circle_id, user.id)
    conv = Conversation(
        circle_id=act.circle_id,
        title=f"Perspectives: {act.question[:120]}",
        conversation_type="three_generations",
        linked_activity_id=act.id,
        created_by=user.id,
    )
    db.add(conv)
    await db.flush()
    db.add(ConversationMember(conversation_id=conv.id, user_id=user.id))
    db.add(
        Message(
            conversation_id=conv.id,
            sender_id=user.id,
            message_type="system",
            text_body=f"[Three Generations] Continuing our discussion: “{act.question}”",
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
        linked_activity_id=conv.linked_activity_id,
        member_ids=[user.id],
    )


@router.delete("/three-generations/{activity_id}", status_code=204)
async def delete_activity(
    activity_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    act = await db.get(ThreeGenerationsActivity, activity_id)
    if act is None:
        raise NotFoundError("Three Generations activity not found.")
    member = await require_circle_member(db, act.circle_id, user.id)
    if act.created_by != user.id and member.role not in ("owner", "admin"):
        raise ForbiddenError("Only the creator or a circle admin can delete this activity.")
    await db.delete(act)
    await db.commit()
    return Response(status_code=204)
