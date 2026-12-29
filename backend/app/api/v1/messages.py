from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, Header, Query, Response, UploadFile
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthUser, get_current_user
from app.core.config import Settings, get_settings
from app.core.errors import CreditExhaustedError, ProviderError, ValidationAppError
from app.db.base import utcnow
from app.db.session import get_db
from app.models.entities import (
    ConversationMember,
    Message,
    MessageAudioVariant,
    MessageReaction,
    MessageTranscript,
    MessageTranslation,
    Profile,
    UserSettings,
)
from app.schemas.api import (
    AudioVariantRequestIn,
    ConversationMessageOut,
    DictateOut,
    MessageTranslationOut,
    ReactionIn,
    ReactionOut,
    TextMessageCreateIn,
    TranslateRequestIn,
)
from app.services.access import require_conversation_member, require_message_member
from app.services.languages import language_label
from app.services.messages.pipeline import MessageProcessingService, serialize_message
from app.services.sarvam.chat import ChatModelProvider
from app.services.sarvam.client import check_credit_reserve, record_job_run
from app.services.sarvam.dictate import DictateService
from app.services.sarvam.text_to_speech import TextToSpeechService
from app.services.sarvam.translation import TranslationService
from app.services.storage import ALLOWED_AUDIO_TYPES, storage_service

router = APIRouter(tags=["messages"])


def get_pipeline_service() -> MessageProcessingService:
    return MessageProcessingService()


def get_chat_provider() -> ChatModelProvider:
    return ChatModelProvider()


def get_translation_service() -> TranslationService:
    return TranslationService()


def get_tts_service() -> TextToSpeechService:
    return TextToSpeechService()


def get_dictate_service() -> DictateService:
    return DictateService()


def _looks_like_audio(data: bytes) -> bool:
    if len(data) < 12:
        return False
    head = data[:16]
    if head.startswith(b"\x1a\x45\xdf\xa3"):  # WebM / Matroska
        return True
    if head.startswith(b"OggS"):  # Ogg Opus / Vorbis
        return True
    if head.startswith(b"RIFF") and head[8:12] == b"WAVE":  # WAV
        return True
    if head.startswith(b"ID3") or (head[0] == 0xFF and (head[1] & 0xE0) == 0xE0):  # MP3 / AAC ADTS
        return True
    if b"ftyp" in head[:12]:  # MP4 / M4A
        return True
    if head.startswith(b"fLaC"):
        return True
    return False


def _audio_ext_for_type(content_type: str) -> str:
    return {
        "audio/mp4": "m4a",
        "audio/m4a": "m4a",
        "audio/ogg": "ogg",
        "audio/mpeg": "mp3",
        "audio/mp3": "mp3",
        "audio/wav": "wav",
        "audio/x-wav": "wav",
        "audio/aac": "aac",
        "audio/webm": "webm",
    }.get(content_type, "webm")


@router.get("/conversations/{conversation_id}/messages", response_model=list[ConversationMessageOut])
async def list_messages(
    conversation_id: str,
    response: Response,
    cursor: str | None = Query(default=None),
    before: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=100),
    latest: bool = Query(default=False),
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ConversationMessageOut]:
    await require_conversation_member(db, conversation_id, user.id)
    stmt = (
        select(Message)
        .where(Message.conversation_id == conversation_id, Message.deleted_at.is_(None))
        .order_by(Message.created_at.asc(), Message.id.asc())
        .limit(limit + 1)
    )
    if before:
        anchor = await db.get(Message, before)
        if anchor is not None and anchor.conversation_id == conversation_id:
            b_stmt = (
                select(Message)
                .where(
                    Message.conversation_id == conversation_id,
                    Message.deleted_at.is_(None),
                    Message.created_at < anchor.created_at,
                )
                .order_by(Message.created_at.desc(), Message.id.desc())
                .limit(limit + 1)
            )
            older = list((await db.execute(b_stmt)).scalars().all())
            if len(older) > limit:
                response.headers["X-Has-Older"] = "true"
                older = older[:limit]
            return [await serialize_message(db, m, viewer_id=user.id) for m in reversed(older)]
    if cursor:
        anchor = await db.get(Message, cursor)
        if anchor is not None and anchor.conversation_id == conversation_id:
            stmt = stmt.where(Message.created_at > anchor.created_at)
    elif latest:
        stmt = stmt.order_by(None).order_by(Message.created_at.desc(), Message.id.desc()).limit(limit + 1)
        newest = list((await db.execute(stmt)).scalars().all())
        if len(newest) > limit:
            response.headers["X-Has-Older"] = "true"
            newest = newest[:limit]
        return [await serialize_message(db, m, viewer_id=user.id) for m in reversed(newest)]
    rows = list((await db.execute(stmt)).scalars().all())
    if len(rows) > limit:
        response.headers["X-Next-Cursor"] = rows[limit - 1].id
        rows = rows[:limit]
    return [await serialize_message(db, m, viewer_id=user.id) for m in rows]


@router.post("/conversations/{conversation_id}/messages/text", response_model=ConversationMessageOut, status_code=201)
async def send_text_message(
    conversation_id: str,
    body: TextMessageCreateIn,
    background_tasks: BackgroundTasks,
    idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
    pipeline: MessageProcessingService = Depends(get_pipeline_service),
) -> ConversationMessageOut:
    conv, _ = await require_conversation_member(db, conversation_id, user.id)
    if idempotency_key:
        existing = (
            await db.execute(
                select(Message).where(
                    Message.conversation_id == conversation_id,
                    Message.sender_id == user.id,
                    Message.idempotency_key == idempotency_key,
                )
            )
        ).scalar_one_or_none()
        if existing is not None:
            return await serialize_message(db, existing)

    reply_id: str | None = None
    if body.reply_to_message_id:
        target_msg = await db.get(Message, body.reply_to_message_id)
        if target_msg is not None and target_msg.conversation_id == conversation_id:
            reply_id = target_msg.id

    prof = await db.get(Profile, user.id)
    msg = Message(
        conversation_id=conversation_id,
        sender_id=user.id,
        message_type="text",
        text_body=body.text.strip(),
        attachment_name=body.attachment_name,
        source_language=prof.preferred_spoken_language if prof else "en-IN",
        processing_status="ready",
        idempotency_key=idempotency_key,
        reply_to_message_id=reply_id,
    )
    db.add(msg)
    if await db.get(ConversationMember, (conversation_id, user.id)) is None:
        db.add(ConversationMember(conversation_id=conversation_id, user_id=user.id))
    conv.updated_at = utcnow()
    await db.commit()
    await db.refresh(msg)
    if settings.sarvam_configured:
        background_tasks.add_task(pipeline.process_text_message, msg.id)
    if settings.whatsapp_configured:
        from app.db.session import get_session_factory
        from app.models.entities import Conversation as ConvModel
        from app.services.whatsapp.handler import WhatsAppBotService

        async def _notify() -> None:
            async with get_session_factory()() as session:
                m_row = await session.get(Message, msg.id)
                c_row = await session.get(ConvModel, conv.id)
                if m_row and c_row:
                    await WhatsAppBotService(settings=settings).notify_circle_members(session, m_row, c_row)

        background_tasks.add_task(_notify)
    return await serialize_message(db, msg)


@router.post("/conversations/{conversation_id}/messages/voice", response_model=ConversationMessageOut, status_code=201)
async def send_voice_message(
    conversation_id: str,
    background_tasks: BackgroundTasks,
    audio: UploadFile = File(...),
    duration_sec: int = Form(default=0, alias="durationSec"),
    caption: str | None = Form(default=None),
    reply_to_message_id: str | None = Form(default=None, alias="replyToMessageId"),
    idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
    pipeline: MessageProcessingService = Depends(get_pipeline_service),
) -> ConversationMessageOut:
    conv, _ = await require_conversation_member(db, conversation_id, user.id)
    if idempotency_key:
        existing = (
            await db.execute(
                select(Message).where(
                    Message.conversation_id == conversation_id,
                    Message.sender_id == user.id,
                    Message.idempotency_key == idempotency_key,
                )
            )
        ).scalar_one_or_none()
        if existing is not None:
            return await serialize_message(db, existing)

    content_type = (audio.content_type or "audio/webm").split(";")[0].strip().lower()
    if content_type not in ALLOWED_AUDIO_TYPES:
        raise ValidationAppError(f"Unsupported audio format: {content_type}")
    if duration_sec < 0 or duration_sec > settings.max_audio_duration_seconds:
        raise ValidationAppError(f"Audio duration must be between 0 and {settings.max_audio_duration_seconds} seconds.")

    data = await audio.read()
    max_bytes = settings.max_audio_upload_mb * 1024 * 1024
    if not data:
        raise ValidationAppError("Audio file is empty.")
    if len(data) > max_bytes:
        raise ValidationAppError(f"Audio exceeds maximum size of {settings.max_audio_upload_mb} MB.")
    if not _looks_like_audio(data):
        raise ValidationAppError("Uploaded file does not appear to be a valid audio recording.")

    prof = await db.get(Profile, user.id)
    valid_reply_id: str | None = None
    if reply_to_message_id:
        parent = await db.get(Message, reply_to_message_id)
        if parent is not None and parent.conversation_id == conversation_id and parent.deleted_at is None:
            valid_reply_id = parent.id
    msg = Message(
        conversation_id=conversation_id,
        sender_id=user.id,
        message_type="voice",
        text_body=caption.strip() if caption and caption.strip() else None,
        duration_sec=duration_sec,
        source_language=prof.preferred_spoken_language if prof else "en-IN",
        processing_status="queued",
        idempotency_key=idempotency_key,
        reply_to_message_id=valid_reply_id,
    )
    db.add(msg)
    if await db.get(ConversationMember, (conversation_id, user.id)) is None:
        db.add(ConversationMember(conversation_id=conversation_id, user_id=user.id))
    await db.flush()

    ext = _audio_ext_for_type(content_type)
    key = storage_service.build_key(conv.circle_id, msg.id, f"voice-message.{ext}")
    await storage_service.put_bytes("message-audio", key, data, content_type)
    msg.original_audio_path = key
    conv.updated_at = utcnow()
    from app.services.connection_score import record_connection_event

    await record_connection_event(
        db,
        circle_id=conv.circle_id,
        user_id=user.id,
        event_type="voice_message",
        ref_id=msg.id,
        verification="verified",
    )
    await db.commit()
    await db.refresh(msg)

    background_tasks.add_task(pipeline.process_voice_message, msg.id)
    return await serialize_message(db, msg)


@router.get("/messages/{message_id}", response_model=ConversationMessageOut)
async def get_message(
    message_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ConversationMessageOut:
    msg, _, _ = await require_message_member(db, message_id, user.id)
    return await serialize_message(db, msg)


@router.post("/messages/{message_id}/retry", response_model=ConversationMessageOut)
async def retry_message(
    message_id: str,
    background_tasks: BackgroundTasks,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    pipeline: MessageProcessingService = Depends(get_pipeline_service),
) -> ConversationMessageOut:
    msg, _, _ = await require_message_member(db, message_id, user.id)
    if msg.message_type != "voice":
        raise ValidationAppError("Only voice messages can be reprocessed.")
    msg.processing_status = "queued"
    msg.failed_steps = []
    await db.commit()
    await db.refresh(msg)
    background_tasks.add_task(pipeline.process_voice_message, msg.id)
    return await serialize_message(db, msg)


@router.delete("/messages/{message_id}", status_code=204)
async def delete_message(
    message_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    msg, _, member = await require_message_member(db, message_id, user.id)
    if msg.sender_id != user.id and member.role not in ("owner", "admin"):
        from app.core.errors import ForbiddenError

        raise ForbiddenError("Only the sender or a circle admin can delete this message.")

    if msg.original_audio_path:
        await storage_service.delete("message-audio", msg.original_audio_path)
    variants = (
        await db.execute(select(MessageAudioVariant).where(MessageAudioVariant.message_id == msg.id))
    ).scalars().all()
    for av in variants:
        if av.audio_path:
            await storage_service.delete("generated-audio", av.audio_path)
    msg.deleted_at = utcnow()
    msg.original_audio_path = None
    await db.commit()
    return Response(status_code=204)


@router.post("/messages/{message_id}/translate", response_model=MessageTranslationOut)
async def translate_message(
    message_id: str,
    body: TranslateRequestIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    translator: TranslationService = Depends(get_translation_service),
    settings: Settings = Depends(get_settings),
) -> MessageTranslationOut:
    msg, conv, _ = await require_message_member(db, message_id, user.id)
    existing = (
        await db.execute(
            select(MessageTranslation).where(
                MessageTranslation.message_id == msg.id,
                MessageTranslation.recipient_language == body.target_language,
                MessageTranslation.style == body.style,
            )
        )
    ).scalar_one_or_none()
    if existing is not None and existing.status == "ready":
        return MessageTranslationOut(
            id=existing.id,
            language_code=existing.recipient_language,
            language_label=language_label(existing.recipient_language),
            translated_text=existing.translated_text,
            status="ready",
        )

    transcript = (
        await db.execute(
            select(MessageTranscript)
            .where(MessageTranscript.message_id == msg.id)
            .order_by(MessageTranscript.created_at.desc())
        )
    ).scalars().first()
    source_text = (transcript.transcript_text if transcript else None) or msg.text_body
    if not source_text:
        raise ValidationAppError("Message has no transcript or text to translate.")

    await check_credit_reserve(db, settings)
    tr_res = await translator.translate(
        source_text,
        source_language=msg.source_language or "en-IN",
        target_language=body.target_language,
        style=body.style,
    )
    if existing is None:
        existing = MessageTranslation(
            message_id=msg.id,
            recipient_language=body.target_language,
            translated_text=tr_res.translated_text,
            translation_model=tr_res.model_id,
            style=body.style,
            status="ready",
        )
        db.add(existing)
    else:
        existing.translated_text = tr_res.translated_text
        existing.translation_model = tr_res.model_id
        existing.status = "ready"
    await record_job_run(
        db,
        job_type="translate",
        model_id=tr_res.model_id,
        status="ok",
        user_id=user.id,
        circle_id=conv.circle_id,
        latency_ms=tr_res.latency_ms,
        estimated_credits=0.25,
    )
    await db.commit()
    await db.refresh(existing)
    return MessageTranslationOut(
        id=existing.id,
        language_code=existing.recipient_language,
        language_label=language_label(existing.recipient_language),
        translated_text=existing.translated_text,
        status="ready",
    )


@router.post("/messages/{message_id}/audio-variant")
async def create_audio_variant(
    message_id: str,
    body: AudioVariantRequestIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    tts: TextToSpeechService = Depends(get_tts_service),
    settings: Settings = Depends(get_settings),
) -> dict[str, object]:
    msg, conv, _ = await require_message_member(db, message_id, user.id)
    tr = (
        await db.execute(
            select(MessageTranslation).where(
                MessageTranslation.message_id == msg.id,
                MessageTranslation.recipient_language == body.target_language,
                MessageTranslation.status == "ready",
            )
        )
    ).scalars().first()
    if tr is None or not tr.translated_text:
        raise ValidationAppError("Translate this message into the target language first.")

    existing = (
        await db.execute(
            select(MessageAudioVariant).where(
                MessageAudioVariant.message_id == msg.id,
                MessageAudioVariant.recipient_language == body.target_language,
                MessageAudioVariant.tts_model == settings.default_tts_model,
            )
        )
    ).scalar_one_or_none()
    if existing is None or existing.status != "ready" or not existing.audio_path:
        await check_credit_reserve(db, settings)
        prefs = await db.get(UserSettings, user.id)
        speaker = prefs.default_voice if prefs else ""
        res = await tts.synthesize(tr.translated_text, target_language=body.target_language, speaker=speaker)
        key = storage_service.build_key(conv.circle_id, msg.id, f"{body.target_language}.wav")
        await storage_service.put_bytes("generated-audio", key, res.audio_bytes, res.content_type)
        if existing is None:
            existing = MessageAudioVariant(
                message_id=msg.id,
                recipient_language=body.target_language,
                audio_path=key,
                audio_duration_sec=res.duration_sec,
                tts_model=res.model_id,
                status="ready",
            )
            db.add(existing)
        else:
            existing.audio_path = key
            existing.audio_duration_sec = res.duration_sec
            existing.status = "ready"
        await record_job_run(
            db,
            job_type="tts",
            model_id=res.model_id,
            status="ok",
            user_id=user.id,
            circle_id=conv.circle_id,
            latency_ms=res.latency_ms,
            estimated_credits=0.75,
        )
        await db.commit()
        await db.refresh(existing)

    url = await storage_service.create_signed_url("generated-audio", existing.audio_path or "")
    return {
        "languageCode": body.target_language,
        "audioUrl": url,
        "audioDurationSec": existing.audio_duration_sec,
        "status": existing.status,
    }


@router.post("/messages/{message_id}/suggestions", response_model=list[str])
async def suggest_replies(
    message_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    chat: ChatModelProvider = Depends(get_chat_provider),
    settings: Settings = Depends(get_settings),
) -> list[str]:
    msg, conv, _ = await require_message_member(db, message_id, user.id)
    transcript = (
        await db.execute(
            select(MessageTranscript)
            .where(MessageTranscript.message_id == msg.id)
            .order_by(MessageTranscript.created_at.desc())
        )
    ).scalars().first()
    context = (transcript.transcript_text if transcript else None) or msg.text_body or ""
    if not context.strip():
        raise ValidationAppError("Message has no text or transcript yet.")

    prof = await db.get(Profile, user.id)
    lang = prof.preferred_spoken_language if prof else "en-IN"
    await check_credit_reserve(db, settings)
    try:
        suggestions = await chat.suggest_replies(context, lang)
    except (ProviderError, CreditExhaustedError) as exc:
        await record_job_run(
            db,
            job_type="suggestions",
            model_id="sarvam-105b-conversations",
            status="failed",
            user_id=user.id,
            circle_id=conv.circle_id,
            error_code=exc.code,
        )
        await db.commit()
        raise

    await record_job_run(
        db,
        job_type="suggestions",
        model_id="sarvam-105b-conversations",
        status="ok",
        user_id=user.id,
        circle_id=conv.circle_id,
        estimated_credits=0.3,
    )
    await db.commit()
    return suggestions


@router.post("/dictate", response_model=DictateOut)
async def dictate_audio(
    audio: UploadFile = File(...),
    language_code: str = Form(default="en-IN", alias="languageCode"),
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    dictate: DictateService = Depends(get_dictate_service),
    settings: Settings = Depends(get_settings),
) -> DictateOut:
    content_type = (audio.content_type or "audio/webm").split(";")[0].strip().lower()
    if content_type not in ALLOWED_AUDIO_TYPES:
        raise ValidationAppError(f"Unsupported audio format: {content_type}")
    data = await audio.read()
    if not data or len(data) > settings.max_audio_upload_mb * 1024 * 1024:
        raise ValidationAppError("Invalid audio size.")
    await check_credit_reserve(db, settings)
    res = await dictate.dictate(data, filename=audio.filename or "dictation.webm", content_type=content_type, language_code=language_code)
    await record_job_run(
        db,
        job_type="dictate",
        model_id=res.model_id,
        status="ok",
        user_id=user.id,
        latency_ms=res.latency_ms,
        estimated_credits=0.4,
    )
    await db.commit()
    return DictateOut(
        raw_transcript=res.raw_transcript,
        polished_text=res.polished_text,
        language_code=res.language_code,
        model_id=res.model_id,
    )


@router.post("/messages/{message_id}/translations/flag")
async def flag_translation(
    message_id: str,
    body: TranslateRequestIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, object]:
    """Record a redacted quality flag for a poor translation (never stores message text in logs)."""
    msg, conv, _ = await require_message_member(db, message_id, user.id)
    tr = (
        await db.execute(
            select(MessageTranslation).where(
                MessageTranslation.message_id == msg.id,
                MessageTranslation.recipient_language == body.target_language,
            )
        )
    ).scalars().first()
    flagged_model = tr.translation_model if tr and tr.translation_model else settings.default_formal_translation_model
    await record_job_run(
        db,
        job_type="translation_flag",
        model_id=flagged_model,
        status="flagged",
        user_id=user.id,
        circle_id=conv.circle_id,
        error_code=f"user_flagged_quality:{body.target_language}",
        idempotency_key=f"flag:{msg.id}:{user.id}:{body.target_language}",
    )
    await db.commit()
    return {"flagged": True, "messageId": msg.id, "languageCode": body.target_language}


@router.post("/messages/{message_id}/reactions", response_model=list[ReactionOut])
async def toggle_reaction(
    message_id: str,
    body: ReactionIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ReactionOut]:
    msg, _, _ = await require_message_member(db, message_id, user.id)
    emoji = body.reaction.strip()
    existing = (
        await db.execute(
            select(MessageReaction).where(
                MessageReaction.message_id == msg.id,
                MessageReaction.user_id == user.id,
                MessageReaction.reaction == emoji,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        await db.delete(existing)
    else:
        db.add(MessageReaction(message_id=msg.id, user_id=user.id, reaction=emoji))
    await db.commit()
    serialized = await serialize_message(db, msg, viewer_id=user.id)
    return serialized.reactions


@router.post("/messages/{message_id}/propose-memory", status_code=201)
async def propose_memory_from_message(
    message_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    """Explicitly propose a pending structured family memory from one voice/text message."""
    from app.api.v1.memories import _serialize_memory
    from app.models.entities import FamilyMemory, MemorySource
    from app.services.memory.extractor import MemoryExtractor

    msg, conv, _ = await require_message_member(db, message_id, user.id)
    # Deduplicate repeated "Save memory" taps by the same user on the same message.
    existing_src = (
        await db.execute(
            select(MemorySource).where(
                MemorySource.circle_id == conv.circle_id,
                MemorySource.source_ref_id == msg.id,
                MemorySource.contributor_id == msg.sender_id,
            )
        )
    ).scalars().first()
    if existing_src is not None:
        existing_mem = (
            await db.execute(
                select(FamilyMemory).where(
                    FamilyMemory.source_id == existing_src.id,
                    FamilyMemory.approval_status == "pending",
                    FamilyMemory.is_active.is_(True),
                )
            )
        ).scalars().first()
        if existing_mem is not None:
            return await _serialize_memory(db, existing_mem)
    transcript = (
        await db.execute(
            select(MessageTranscript)
            .where(MessageTranscript.message_id == msg.id)
            .order_by(MessageTranscript.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    source_text = ((transcript.transcript_text if transcript else None) or msg.text_body or "").strip()
    if not source_text:
        raise ValidationAppError("This message has no text or transcript yet to extract a memory from.")

    sender = await db.get(Profile, msg.sender_id)
    await check_credit_reserve(db, settings)
    draft = await MemoryExtractor(settings=settings).extract(
        source_text,
        contributor_name=sender.display_name if sender else "Family member",
        original_language=msg.source_language or "en-IN",
        hint_title=conv.title,
    )
    src = MemorySource(
        circle_id=conv.circle_id,
        source_type="voice" if msg.message_type == "voice" else "conversation",
        source_ref_id=msg.id,
        contributor_id=msg.sender_id,
        title=draft.title,
        original_text=source_text,
        original_language=msg.source_language or "en-IN",
        original_audio_path=msg.original_audio_path,
        source_metadata={"conversationId": conv.id, "messageId": msg.id},
        processing_status="ready",
        visibility="circle",
    )
    db.add(src)
    await db.flush()

    mem = FamilyMemory(
        circle_id=conv.circle_id,
        source_id=src.id,
        title=draft.title,
        content=draft.content,
        facts_json=draft.facts,
        memory_type=draft.memory_type,
        category=draft.category,
        contributor_id=user.id,
        original_language=msg.source_language or "en-IN",
        visibility="circle",
        approval_status="pending",
        confidence=draft.confidence,
    )
    db.add(mem)
    await record_job_run(
        db,
        job_type="memory_extract",
        model_id=draft.model_id,
        status="ok",
        user_id=user.id,
        circle_id=conv.circle_id,
        input_tokens=draft.input_tokens,
        output_tokens=draft.output_tokens,
        latency_ms=draft.latency_ms,
        estimated_credits=0.45,
    )
    await db.commit()
    await db.refresh(mem)
    return await _serialize_memory(db, mem)
