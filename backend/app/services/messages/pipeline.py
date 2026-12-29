from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.errors import CreditExhaustedError, ProviderError
from app.core.logging import logger
from app.db.session import get_session_factory
from app.models.entities import (
    Conversation,
    FamilyMember,
    Message,
    MessageAudioVariant,
    MessageReaction,
    MessageTranscript,
    MessageTranslation,
    Profile,
    UserSettings,
)
from app.schemas.api import ConversationMessageOut, MessageTranslationOut, ReactionOut, SenderOut
from app.services.languages import language_label
from app.services.sarvam.client import check_credit_reserve, record_job_run
from app.services.sarvam.speech_to_text import SpeechToTextService
from app.services.sarvam.text_to_speech import TextToSpeechService
from app.services.sarvam.translation import TranslationService
from app.services.storage import StorageService, storage_service


class MessageProcessingService:
    """Orchestrates Saaras STT -> Mayura/Sarvam-Translate -> Bulbul TTS with caching & safe retries."""

    def __init__(
        self,
        *,
        stt: SpeechToTextService | None = None,
        translator: TranslationService | None = None,
        tts: TextToSpeechService | None = None,
        storage: StorageService | None = None,
        settings: Settings | None = None,
    ):
        self.settings = settings or get_settings()
        self.stt = stt or SpeechToTextService(settings=self.settings)
        self.translator = translator or TranslationService(settings=self.settings)
        self.tts = tts or TextToSpeechService(settings=self.settings)
        self.storage = storage or storage_service

    async def process_voice_message(
        self,
        message_id: str,
        db: AsyncSession | None = None,
        *,
        notify_whatsapp: bool = True,
    ) -> None:
        if db is not None:
            await self._run_pipeline(db, message_id, notify_whatsapp=notify_whatsapp)
            return
        async with get_session_factory()() as session:
            await self._run_pipeline(session, message_id, notify_whatsapp=notify_whatsapp)

    async def process_text_message(self, message_id: str, db: AsyncSession | None = None) -> None:
        if db is not None:
            await self._run_text_translation(db, message_id)
            return
        async with get_session_factory()() as session:
            await self._run_text_translation(session, message_id)

    async def _run_text_translation(self, db: AsyncSession, message_id: str) -> None:
        msg = await db.get(Message, message_id)
        if msg is None or msg.deleted_at is not None or msg.message_type != "text" or not (msg.text_body or "").strip():
            return
        conv = await db.get(Conversation, msg.conversation_id)
        if conv is None:
            return
        targets = await self._recipient_targets(db, conv.circle_id, msg.sender_id, msg.source_language)
        if not targets:
            return
        for target_lang, style, _wants_audio, _speaker in targets:
            existing_tr = (
                await db.execute(
                    select(MessageTranslation).where(
                        MessageTranslation.message_id == msg.id,
                        MessageTranslation.recipient_language == target_lang,
                        MessageTranslation.style == style,
                    )
                )
            ).scalar_one_or_none()
            if existing_tr and existing_tr.status == "ready":
                continue
            try:
                await check_credit_reserve(db, self.settings)
                tr_res = await self.translator.translate(
                    msg.text_body or "",
                    source_language=msg.source_language or "en-IN",
                    target_language=target_lang,
                    style=style,
                )
                if not tr_res.translated_text or not tr_res.translated_text.strip():
                    continue
                if existing_tr is None:
                    db.add(
                        MessageTranslation(
                            message_id=msg.id,
                            recipient_language=target_lang,
                            translated_text=tr_res.translated_text.strip(),
                            translation_model=tr_res.model_id,
                            style=style,
                            status="ready",
                        )
                    )
                else:
                    existing_tr.translated_text = tr_res.translated_text.strip()
                    existing_tr.translation_model = tr_res.model_id
                    existing_tr.status = "ready"
                await record_job_run(
                    db,
                    job_type="translate",
                    model_id=tr_res.model_id,
                    status="ok",
                    user_id=msg.sender_id,
                    circle_id=conv.circle_id,
                    latency_ms=tr_res.latency_ms,
                    estimated_credits=0.25,
                    idempotency_key=f"tr:{msg.id}:{target_lang}:{style}",
                )
                await db.commit()
            except IntegrityError:
                await db.rollback()
            except Exception as exc:
                logger.warning(f"Text auto-translate skipped: {type(exc).__name__}", extra={"action": "text_translate_skip"})
                await db.rollback()

    async def _run_pipeline(self, db: AsyncSession, message_id: str, *, notify_whatsapp: bool = True) -> None:
        msg = await db.get(Message, message_id)
        if msg is None or msg.deleted_at is not None or msg.message_type != "voice":
            return

        conv = await db.get(Conversation, msg.conversation_id)
        if conv is None:
            return

        failed_steps: list[str] = []

        # 1) Transcription (skip if already saved — preserves completed stages on retry).
        raw_transcript = await self._latest_transcript(db, msg.id)
        if raw_transcript is None:
            msg.processing_status = "transcribing"
            await db.commit()
            try:
                await check_credit_reserve(db, self.settings)
                if not msg.original_audio_path:
                    raise ProviderError("Original audio file is missing.", retryable=False)
                audio_bytes = await self.storage.get_bytes("message-audio", msg.original_audio_path)
                if audio_bytes is None:
                    raise ProviderError("Original audio could not be loaded.", retryable=False)
                stt_res = await self.stt.transcribe(
                    audio_bytes,
                    filename=msg.original_audio_path.split("/")[-1],
                    language_hint=msg.source_language,
                )
                if not stt_res.text or not stt_res.text.strip():
                    raise ProviderError("We couldn't hear any clear speech in this recording.", retryable=True)
                msg.source_language = stt_res.language_code or msg.source_language
                raw_transcript = MessageTranscript(
                    message_id=msg.id,
                    transcript_text=stt_res.text.strip(),
                    language_code=msg.source_language or "unknown",
                    transcript_kind="raw",
                    provider_model=stt_res.model_id,
                )
                db.add(raw_transcript)
                await record_job_run(
                    db,
                    job_type="stt",
                    model_id=stt_res.model_id,
                    status="ok",
                    user_id=msg.sender_id,
                    circle_id=conv.circle_id,
                    latency_ms=stt_res.latency_ms,
                    estimated_credits=0.5,
                    idempotency_key=f"stt:{msg.id}",
                )
                await db.commit()
            except (ProviderError, CreditExhaustedError) as exc:
                logger.warning(
                    f"STT failed for message {msg.id}: {exc.code}",
                    extra={"action": "pipeline_stt_failed", "provider": "sarvam", "status": exc.code},
                )
                await record_job_run(
                    db,
                    job_type="stt",
                    model_id=self.settings.default_stt_model,
                    status="failed",
                    user_id=msg.sender_id,
                    circle_id=conv.circle_id,
                    error_code=exc.code,
                )
                msg.processing_status = "failed"
                msg.failed_steps = ["transcript", "translation", "audio"]
                await db.commit()
                return

        # 2) Resolve unique target languages + styles for circle recipients who want audio.
        targets = await self._recipient_targets(db, conv.circle_id, msg.sender_id, msg.source_language)
        if not targets:
            msg.processing_status = "ready"
            msg.failed_steps = []
            await db.commit()
            return

        # 3) Translate once per unique (message_id, target_language, style).
        msg.processing_status = "translating"
        await db.commit()
        ready_translations: list[MessageTranslation] = []

        for target_lang, style, _wants_audio, _speaker in targets:
            existing_tr = (
                await db.execute(
                    select(MessageTranslation).where(
                        MessageTranslation.message_id == msg.id,
                        MessageTranslation.recipient_language == target_lang,
                        MessageTranslation.style == style,
                    )
                )
            ).scalar_one_or_none()
            if existing_tr and existing_tr.status == "ready":
                ready_translations.append(existing_tr)
                continue

            try:
                await check_credit_reserve(db, self.settings)
                tr_res = await self.translator.translate(
                    raw_transcript.transcript_text,
                    source_language=msg.source_language or "en-IN",
                    target_language=target_lang,
                    style=style,
                )
                if not tr_res.translated_text or not tr_res.translated_text.strip():
                    raise ProviderError("Translation returned an empty result.", retryable=True)
                if existing_tr is None:
                    existing_tr = MessageTranslation(
                        message_id=msg.id,
                        recipient_language=target_lang,
                        translated_text=tr_res.translated_text.strip(),
                        translation_model=tr_res.model_id,
                        style=style,
                        status="ready",
                    )
                    db.add(existing_tr)
                else:
                    existing_tr.translated_text = tr_res.translated_text.strip()
                    existing_tr.translation_model = tr_res.model_id
                    existing_tr.status = "ready"
                await record_job_run(
                    db,
                    job_type="translate",
                    model_id=tr_res.model_id,
                    status="ok",
                    user_id=msg.sender_id,
                    circle_id=conv.circle_id,
                    latency_ms=tr_res.latency_ms,
                    estimated_credits=0.25,
                    idempotency_key=f"tr:{msg.id}:{target_lang}:{style}",
                )
                try:
                    await db.commit()
                except IntegrityError:
                    await db.rollback()
                    existing_tr = (
                        await db.execute(
                            select(MessageTranslation).where(
                                MessageTranslation.message_id == msg.id,
                                MessageTranslation.recipient_language == target_lang,
                                MessageTranslation.style == style,
                            )
                        )
                    ).scalar_one_or_none()
                    if existing_tr is None:
                        continue
                ready_translations.append(existing_tr)
            except (ProviderError, CreditExhaustedError) as exc:
                if "translation" not in failed_steps:
                    failed_steps.append("translation")
                if existing_tr is None:
                    db.add(
                        MessageTranslation(
                            message_id=msg.id,
                            recipient_language=target_lang,
                            translated_text="",
                            translation_model=self.settings.default_translation_model,
                            style=style,
                            status="failed",
                        )
                    )
                else:
                    existing_tr.status = "failed"
                await record_job_run(
                    db,
                    job_type="translate",
                    model_id=self.settings.default_translation_model,
                    status="failed",
                    user_id=msg.sender_id,
                    circle_id=conv.circle_id,
                    error_code=exc.code,
                )
                await db.commit()

        # 4) Generate Bulbul TTS once per unique target language if any recipient enabled it.
        audio_needed = {
            target_lang: (speaker, next((t for t in ready_translations if t.recipient_language == target_lang), None))
            for target_lang, _style, wants_audio, speaker in targets
            if wants_audio
        }
        if audio_needed:
            msg.processing_status = "generating_audio"
            await db.commit()
        for target_lang, (speaker, tr) in audio_needed.items():
            if tr is None or not tr.translated_text:
                continue
            existing_av = (
                await db.execute(
                    select(MessageAudioVariant).where(
                        MessageAudioVariant.message_id == msg.id,
                        MessageAudioVariant.recipient_language == target_lang,
                        MessageAudioVariant.tts_model == self.settings.default_tts_model,
                    )
                )
            ).scalar_one_or_none()
            if existing_av and existing_av.status == "ready" and existing_av.audio_path:
                continue
            try:
                await check_credit_reserve(db, self.settings)
                tts_res = await self.tts.synthesize(
                    tr.translated_text,
                    target_language=target_lang,
                    speaker=speaker,
                )
                key = self.storage.build_key(conv.circle_id, msg.id, f"{target_lang}.wav")
                await self.storage.put_bytes("generated-audio", key, tts_res.audio_bytes, tts_res.content_type)
                if existing_av is None:
                    db.add(
                        MessageAudioVariant(
                            message_id=msg.id,
                            recipient_language=target_lang,
                            audio_path=key,
                            audio_duration_sec=tts_res.duration_sec,
                            tts_model=tts_res.model_id,
                            status="ready",
                        )
                    )
                else:
                    existing_av.audio_path = key
                    existing_av.audio_duration_sec = tts_res.duration_sec
                    existing_av.status = "ready"
                await record_job_run(
                    db,
                    job_type="tts",
                    model_id=tts_res.model_id,
                    status="ok",
                    user_id=msg.sender_id,
                    circle_id=conv.circle_id,
                    latency_ms=tts_res.latency_ms,
                    estimated_credits=0.75,
                    idempotency_key=f"tts:{msg.id}:{target_lang}",
                )
                try:
                    await db.commit()
                except IntegrityError:
                    await db.rollback()
            except (ProviderError, CreditExhaustedError) as exc:
                if "audio" not in failed_steps:
                    failed_steps.append("audio")
                if existing_av is None:
                    db.add(
                        MessageAudioVariant(
                            message_id=msg.id,
                            recipient_language=target_lang,
                            audio_path=None,
                            audio_duration_sec=None,
                            tts_model=self.settings.default_tts_model,
                            status="failed",
                        )
                    )
                else:
                    existing_av.status = "failed"
                await record_job_run(
                    db,
                    job_type="tts",
                    model_id=self.settings.default_tts_model,
                    status="failed",
                    user_id=msg.sender_id,
                    circle_id=conv.circle_id,
                    error_code=exc.code,
                )
                await db.commit()

        msg.failed_steps = failed_steps
        msg.processing_status = "partial" if failed_steps else "ready"
        await db.commit()

        # Notify opted-in relatives on WhatsApp (never fails core message delivery).
        if notify_whatsapp and self.settings.whatsapp_configured and msg.processing_status in ("ready", "partial"):
            from app.services.whatsapp.handler import WhatsAppBotService

            try:
                await WhatsAppBotService(
                    translator=self.translator, tts=self.tts, storage=self.storage, settings=self.settings
                ).notify_circle_members(db, msg, conv)
            except Exception as exc:
                logger.warning(f"Post-pipeline WhatsApp notification failed: {type(exc).__name__}", extra={"action": "wa_notify_error"})

    async def _latest_transcript(self, db: AsyncSession, message_id: str) -> MessageTranscript | None:
        result = await db.execute(
            select(MessageTranscript)
            .where(MessageTranscript.message_id == message_id)
            .order_by(MessageTranscript.created_at.desc())
        )
        return result.scalars().first()

    async def _recipient_targets(
        self,
        db: AsyncSession,
        circle_id: str,
        sender_id: str,
        source_language: str | None,
    ) -> list[tuple[str, str, bool, str]]:
        rows = (
            await db.execute(
                select(Profile, UserSettings)
                .join(FamilyMember, FamilyMember.user_id == Profile.id)
                .outerjoin(UserSettings, UserSettings.user_id == Profile.id)
                .where(
                    FamilyMember.circle_id == circle_id,
                    FamilyMember.status == "active",
                    Profile.id != sender_id,
                )
            )
        ).all()

        # Deduplicate by (target_language, style) so we never translate twice for the same language.
        merged: dict[tuple[str, str], tuple[bool, str]] = {}
        for prof, prefs in rows:
            target = prof.preferred_spoken_language or "en-IN"
            if source_language and target == source_language:
                continue
            style = prefs.translation_style if prefs else "natural"
            wants_audio = bool(prefs.auto_translated_audio) if prefs else True
            speaker = prefs.default_voice if prefs else ""
            key = (target, style)
            prev_audio, prev_speaker = merged.get(key, (False, speaker))
            merged[key] = (prev_audio or wants_audio, prev_speaker or speaker)

        return [(lang, style, wants_audio, speaker) for (lang, style), (wants_audio, speaker) in merged.items()]


async def serialize_message(
    db: AsyncSession,
    msg: Message,
    storage: StorageService = storage_service,
    viewer_id: str | None = None,
) -> ConversationMessageOut:
    sender = await db.get(Profile, msg.sender_id)
    transcript = (
        await db.execute(
            select(MessageTranscript)
            .where(MessageTranscript.message_id == msg.id)
            .order_by(MessageTranscript.created_at.desc())
        )
    ).scalars().first()

    translations = (
        await db.execute(
            select(MessageTranslation)
            .where(MessageTranslation.message_id == msg.id)
            .order_by(MessageTranslation.created_at.asc())
        )
    ).scalars().all()

    audio_variants = (
        await db.execute(select(MessageAudioVariant).where(MessageAudioVariant.message_id == msg.id))
    ).scalars().all()
    audio_by_lang = {av.recipient_language: av for av in audio_variants if av.status == "ready" and av.audio_path}

    tr_outs: list[MessageTranslationOut] = []
    for tr in translations:
        av = audio_by_lang.get(tr.recipient_language)
        audio_url = (
            await storage.create_signed_url("generated-audio", av.audio_path)
            if av and av.audio_path
            else None
        )
        tr_outs.append(
            MessageTranslationOut(
                id=tr.id,
                language_code=tr.recipient_language,
                language_label=language_label(tr.recipient_language),
                translated_text=tr.translated_text,
                style=tr.style or "natural",
                status=tr.status,  # type: ignore[arg-type]
                audio_url=audio_url,
                audio_duration_sec=av.audio_duration_sec if av else None,
            )
        )

    raw_reactions = (
        await db.execute(select(MessageReaction).where(MessageReaction.message_id == msg.id))
    ).scalars().all()
    grouped_rx: dict[str, list[str]] = {}
    for rx in raw_reactions:
        grouped_rx.setdefault(rx.reaction, []).append(rx.user_id)
    reactions_out = [
        ReactionOut(emoji=emoji, count=len(uids), reacted_by_me=bool(viewer_id and viewer_id in uids))
        for emoji, uids in grouped_rx.items()
    ]

    original_url = (
        await storage.create_signed_url("message-audio", msg.original_audio_path)
        if msg.original_audio_path
        else None
    )

    return ConversationMessageOut(
        id=msg.id,
        conversation_id=msg.conversation_id,
        sender=SenderOut(
            id=msg.sender_id,
            display_name=(sender.display_name if sender else "") or "Family member",
            avatar_url=None,
        ),
        type=msg.message_type,  # type: ignore[arg-type]
        text_body=msg.text_body,
        attachment_name=msg.attachment_name,
        original_audio_url=original_url,
        duration_sec=msg.duration_sec,
        original_transcript=transcript.transcript_text if transcript else None,
        source_language=msg.source_language,
        translations=tr_outs,
        reactions=reactions_out,
        processing_status=msg.processing_status,  # type: ignore[arg-type]
        failed_steps=list(msg.failed_steps or []),  # type: ignore[arg-type]
        reply_to_message_id=msg.reply_to_message_id,
        forwarded_from_message_id=msg.forwarded_from_message_id,
        chain_note=msg.chain_note,
        created_at=msg.created_at.isoformat(),
    )
