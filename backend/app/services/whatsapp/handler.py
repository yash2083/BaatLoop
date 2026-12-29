import hashlib
import secrets
from datetime import datetime, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.errors import CreditExhaustedError, ProviderError
from app.core.logging import logger
from app.db.base import new_id, utcnow
from app.models.entities import (
    Conversation,
    FamilyMember,
    Message,
    MessageAudioVariant,
    MessageTranscript,
    MessageTranslation,
    Profile,
    UserSettings,
    WhatsAppEvent,
    WhatsAppLink,
)
from app.services.languages import language_label
from app.services.messages.pipeline import MessageProcessingService
from app.services.sarvam.text_to_speech import TextToSpeechService
from app.services.sarvam.translation import TranslationService
from app.services.storage import StorageService, storage_service
from app.services.whatsapp.client import WhatsAppClient, normalize_phone_e164
from app.services.whatsapp.factory import get_whatsapp_client
from app.services.whatsapp.twilio_client import TwilioWhatsAppClient


def generate_verification_code() -> str:
    return f"{secrets.randbelow(900000) + 100000}"


def hash_verification_code(code: str) -> str:
    return hashlib.sha256(code.strip().encode("utf-8")).hexdigest()


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _in_quiet_hours(prefs: UserSettings | None, now: datetime | None = None, tz_name: str = "Asia/Kolkata") -> bool:
    if prefs is None or not prefs.quiet_hours_enabled:
        return False
    try:
        tz = ZoneInfo(tz_name or "Asia/Kolkata")
    except ZoneInfoNotFoundError:
        tz = ZoneInfo("Asia/Kolkata")
    local_now = _as_utc(now or utcnow()).astimezone(tz)
    cur = local_now.strftime("%H:%M")
    start, end = prefs.quiet_from, prefs.quiet_to
    if start <= end:
        return start <= cur < end
    return cur >= start or cur < end


class WhatsAppBotService:
    """Handles inbound WhatsApp commands/messages/voice notes and outbound translated family alerts."""

    def __init__(
        self,
        *,
        wa_client: WhatsAppClient | TwilioWhatsAppClient | None = None,
        translator: TranslationService | None = None,
        tts: TextToSpeechService | None = None,
        pipeline: MessageProcessingService | None = None,
        storage: StorageService | None = None,
        settings: Settings | None = None,
    ):
        self.settings = settings or get_settings()
        self.wa = wa_client or get_whatsapp_client(self.settings)
        self.translator = translator or TranslationService(settings=self.settings)
        self.tts = tts or TextToSpeechService(settings=self.settings)
        self.storage = storage or storage_service
        self.pipeline = pipeline or MessageProcessingService(
            translator=self.translator, tts=self.tts, storage=self.storage, settings=self.settings
        )

    async def _record_event(self, db: AsyncSession, wa_message_id: str, direction: str, user_id: str | None, status: str) -> bool:
        """Returns False if wa_message_id was already processed (idempotency guard)."""
        existing = (
            await db.execute(select(WhatsAppEvent).where(WhatsAppEvent.wa_message_id == wa_message_id))
        ).scalar_one_or_none()
        if existing is not None:
            return False
        db.add(WhatsAppEvent(wa_message_id=wa_message_id, direction=direction, user_id=user_id, status=status))
        await db.commit()
        return True

    async def _resolve_default_conversation(self, db: AsyncSession, link: WhatsAppLink) -> Conversation | None:
        if link.default_conversation_id:
            conv = await db.get(Conversation, link.default_conversation_id)
            if conv is not None:
                mem = (
                    await db.execute(
                        select(FamilyMember).where(
                            FamilyMember.circle_id == conv.circle_id,
                            FamilyMember.user_id == link.user_id,
                            FamilyMember.status == "active",
                        )
                    )
                ).scalar_one_or_none()
                if mem is not None:
                    return conv

        circle_id = link.default_circle_id
        if not circle_id:
            mem = (
                await db.execute(
                    select(FamilyMember).where(FamilyMember.user_id == link.user_id, FamilyMember.status == "active")
                )
            ).scalars().first()
            circle_id = mem.circle_id if mem else None
        if not circle_id:
            return None

        return (
            await db.execute(
                select(Conversation).where(Conversation.circle_id == circle_id).order_by(Conversation.updated_at.desc())
            )
        ).scalars().first()

    async def _safe_reply_text(self, phone: str, text: str) -> None:
        try:
            await self.wa.send_text(phone, text)
        except ProviderError as exc:
            logger.warning(f"WhatsApp reply failed: {exc.code}", extra={"action": "wa_reply_failed", "provider": "whatsapp"})

    async def _reply(
        self,
        phone: str,
        text: str,
        *,
        collected_replies: list[str] | None = None,
    ) -> None:
        if collected_replies is not None:
            collected_replies.append(text)
            return
        await self._safe_reply_text(phone, text)

    async def handle_inbound_message(
        self,
        db: AsyncSession,
        wa_msg: dict,
        *,
        defer_reply: bool = False,
    ) -> dict[str, object]:
        replies: list[str] | None = [] if defer_reply else None
        media_urls: list[str] = []
        wa_msg_id = str(wa_msg.get("id") or new_id())
        raw_from = str(wa_msg.get("from") or "")
        msg_type = str(wa_msg.get("type") or "")
        try:
            phone = normalize_phone_e164(raw_from)
        except ValueError:
            return {"status": "ignored_invalid_phone", "replies": replies or [], "mediaUrls": media_urls}

        link = (await db.execute(select(WhatsAppLink).where(WhatsAppLink.phone_e164 == phone))).scalar_one_or_none()
        if not await self._record_event(db, wa_msg_id, "inbound", link.user_id if link else None, "received"):
            return {"status": "duplicate", "replies": replies or [], "mediaUrls": media_urls}

        text_body = ""
        if msg_type == "text":
            text_body = str((wa_msg.get("text") or {}).get("body") or "").strip()
        upper = text_body.upper()

        # Immediate opt-out / opt-in commands (always respected).
        if upper == "STOP":
            if link is not None:
                link.notifications_enabled = False
                link.opted_out_at = utcnow()
                await db.commit()
            await self._reply(phone, "BaatLoop WhatsApp alerts are now paused. Reply START anytime to turn them back on.", collected_replies=replies)
            return {"status": "opted_out", "replies": replies or [], "mediaUrls": media_urls}

        if upper == "START":
            if link is not None:
                link.notifications_enabled = True
                link.opted_out_at = None
                await db.commit()
            await self._reply(phone, "BaatLoop WhatsApp alerts are back on. Reply HELP for commands.", collected_replies=replies)
            return {"status": "opted_in", "replies": replies or [], "mediaUrls": media_urls}

        if upper.startswith("VERIFY "):
            code = text_body.split(None, 1)[1].strip()
            if (
                link is not None
                and link.verification_code_hash
                and link.verification_expires_at is not None
                and _as_utc(link.verification_expires_at) > utcnow()
                and link.verification_code_hash == hash_verification_code(code)
            ):
                link.verified = True
                link.verification_code_hash = None
                link.verification_expires_at = None
                link.notifications_enabled = True
                link.opted_out_at = None
                await db.commit()
                await self._reply(
                    phone,
                    "Your WhatsApp is connected to BaatLoop! Send a voice note or text anytime to share with your family circle, or reply HELP for commands.",
                    collected_replies=replies,
                )
                return {"status": "verified", "replies": replies or [], "mediaUrls": media_urls}
            await self._reply(phone, "That verification code is invalid or expired. Generate a new code in BaatLoop Settings.", collected_replies=replies)
            return {"status": "verify_failed", "replies": replies or [], "mediaUrls": media_urls}

        if link is None or not link.verified:
            await self._reply(
                phone,
                "Please link and verify this number inside BaatLoop → Settings → WhatsApp before sending family messages.",
                collected_replies=replies,
            )
            return {"status": "unlinked", "replies": replies or [], "mediaUrls": media_urls}

        if upper == "HELP":
            await self._reply(
                phone,
                "BaatLoop on WhatsApp:\n"
                "• Send a voice note or text to share with your family circle\n"
                "• LAST — hear and read the latest family message in your language\n"
                "• STOP — pause WhatsApp alerts\n"
                "• START — resume WhatsApp alerts",
                collected_replies=replies,
            )
            return {"status": "help", "replies": replies or [], "mediaUrls": media_urls}

        conv = await self._resolve_default_conversation(db, link)
        if conv is None:
            await self._reply(phone, "No active family conversation is selected yet. Pick one in BaatLoop Settings.", collected_replies=replies)
            return {"status": "no_conversation", "replies": replies or [], "mediaUrls": media_urls}

        if upper == "LAST":
            res = await self._handle_last_command(db, link, conv, phone, collected_replies=replies, collected_media=media_urls if defer_reply else None)
            return {**res, "replies": replies or [], "mediaUrls": media_urls}

        if msg_type == "audio":
            audio_info = wa_msg.get("audio") or {}
            media_id = str(audio_info.get("id") or "")
            if not media_id:
                await self._reply(phone, "Couldn't read that voice note. Please try sending it again.", collected_replies=replies)
                return {"status": "audio_missing_id", "replies": replies or [], "mediaUrls": media_urls}
            res = await self._handle_inbound_voice(db, link, conv, phone, media_id, wa_msg_id)
            return {**res, "replies": replies or [], "mediaUrls": media_urls}

        if msg_type == "text" and text_body:
            res = await self._handle_inbound_text(db, link, conv, phone, text_body, wa_msg_id, collected_replies=replies)
            return {**res, "replies": replies or [], "mediaUrls": media_urls}

        await self._reply(phone, "Send a voice note or text message, or reply HELP to see options.", collected_replies=replies)
        return {"status": "unsupported_type", "replies": replies or [], "mediaUrls": media_urls}

    async def _handle_last_command(
        self,
        db: AsyncSession,
        link: WhatsAppLink,
        conv: Conversation,
        phone: str,
        *,
        collected_replies: list[str] | None = None,
        collected_media: list[str] | None = None,
    ) -> dict[str, str]:
        last = (
            await db.execute(
                select(Message, Profile.display_name)
                .join(Profile, Profile.id == Message.sender_id)
                .where(Message.conversation_id == conv.id, Message.deleted_at.is_(None))
                .order_by(Message.created_at.desc())
                .limit(1)
            )
        ).first()
        if last is None:
            await self._reply(phone, f"No messages in “{conv.title}” yet.", collected_replies=collected_replies)
            return {"status": "empty"}

        msg, sender_name = last
        text, lang_label, audio_bytes = await self._prepare_message_for_recipient(db, msg, link.preferred_language, link.send_voice_replies)
        await self._reply(phone, f"Latest in {conv.title} — from {sender_name} ({lang_label}):\n{text}", collected_replies=collected_replies)
        if audio_bytes is not None:
            try:
                mid = await self.wa.upload_media(audio_bytes, mime_type="audio/wav", filename="baatloop-latest.wav")
                if mid:
                    if collected_media is not None and mid.startswith("https://"):
                        collected_media.append(mid)
                    else:
                        await self.wa.send_audio(phone, mid)
            except ProviderError:
                pass
        return {"status": "last_sent"}

    async def _handle_inbound_text(
        self,
        db: AsyncSession,
        link: WhatsAppLink,
        conv: Conversation,
        phone: str,
        text_body: str,
        wa_msg_id: str,
        *,
        collected_replies: list[str] | None = None,
    ) -> dict[str, str]:
        msg = Message(
            conversation_id=conv.id,
            sender_id=link.user_id,
            message_type="text",
            text_body=text_body[:4000],
            source_language=link.preferred_language,
            processing_status="ready",
            idempotency_key=f"wa:{wa_msg_id}",
        )
        db.add(msg)
        conv.updated_at = utcnow()
        await db.commit()
        await db.refresh(msg)
        await self.notify_circle_members(db, msg, conv)
        await self._reply(phone, f"Shared with “{conv.title}” on BaatLoop.", collected_replies=collected_replies)
        return {"status": "text_relayed"}

    async def _handle_inbound_voice(
        self,
        db: AsyncSession,
        link: WhatsAppLink,
        conv: Conversation,
        phone: str,
        media_id: str,
        wa_msg_id: str,
    ) -> dict[str, str]:
        audio_bytes, mime_type = await self.wa.download_media(media_id)
        ext = "ogg" if "ogg" in mime_type else ("mp3" if "mpeg" in mime_type else "webm")
        msg = Message(
            conversation_id=conv.id,
            sender_id=link.user_id,
            message_type="voice",
            duration_sec=max(1, len(audio_bytes) // 4000),
            source_language=link.preferred_language,
            processing_status="queued",
            idempotency_key=f"wa:{wa_msg_id}",
        )
        db.add(msg)
        await db.flush()
        key = self.storage.build_key(conv.circle_id, msg.id, f"wa-voice.{ext}")
        await self.storage.put_bytes("message-audio", key, audio_bytes, mime_type)
        msg.original_audio_path = key
        conv.updated_at = utcnow()
        await db.commit()
        await db.refresh(msg)

        await self.pipeline.process_voice_message(msg.id, db=db, notify_whatsapp=False)
        await db.refresh(msg)
        await self.notify_circle_members(db, msg, conv)

        tr_row = (
            await db.execute(
                select(MessageTranscript)
                .where(MessageTranscript.message_id == msg.id)
                .order_by(MessageTranscript.created_at.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        preview = f"\nTranscript ({language_label(msg.source_language)}): {tr_row.transcript_text[:280]}" if tr_row else ""
        await self._safe_reply_text(phone, f"Shared your voice note in “{conv.title}” ({msg.processing_status}).{preview}")
        return {"status": "voice_relayed"}

    async def _prepare_message_for_recipient(
        self,
        db: AsyncSession,
        msg: Message,
        target_language: str,
        include_audio: bool,
    ) -> tuple[str, str, bytes | None]:
        source_lang = msg.source_language or "en-IN"
        tr_row = (
            await db.execute(
                select(MessageTranslation).where(
                    MessageTranslation.message_id == msg.id,
                    MessageTranslation.recipient_language == target_language,
                    MessageTranslation.status == "ready",
                )
            )
        ).scalars().first()
        if tr_row is not None and tr_row.translated_text:
            translated_text = tr_row.translated_text
        else:
            raw_text = msg.text_body or ""
            if not raw_text:
                tr_src = (
                    await db.execute(
                        select(MessageTranscript.transcript_text)
                        .where(MessageTranscript.message_id == msg.id)
                        .order_by(MessageTranscript.created_at.desc())
                        .limit(1)
                    )
                ).scalar_one_or_none()
                raw_text = tr_src or "(voice message)"
            translated_text = raw_text
            if raw_text and raw_text != "(voice message)" and source_lang != target_language:
                try:
                    res = await self.translator.translate(
                        raw_text,
                        source_language=source_lang,
                        target_language=target_language,
                        style="natural",
                    )
                    translated_text = res.translated_text or raw_text
                except (ProviderError, CreditExhaustedError):
                    translated_text = raw_text

        audio_bytes: bytes | None = None
        if include_audio and translated_text and translated_text != "(voice message)":
            av = (
                await db.execute(
                    select(MessageAudioVariant).where(
                        MessageAudioVariant.message_id == msg.id,
                        MessageAudioVariant.recipient_language == target_language,
                        MessageAudioVariant.status == "ready",
                    )
                )
            ).scalars().first()
            if av is not None and av.audio_path:
                audio_bytes = await self.storage.get_bytes("generated-audio", av.audio_path)
            else:
                try:
                    tts_res = await self.tts.synthesize(translated_text, target_language=target_language)
                    audio_bytes = tts_res.audio_bytes
                except (ProviderError, CreditExhaustedError):
                    audio_bytes = None

        return translated_text, language_label(target_language), audio_bytes

    async def notify_circle_members(self, db: AsyncSession, msg: Message, conv: Conversation) -> int:
        """Notify all other verified, opted-in circle members on WhatsApp in their preferred language."""
        if not self.settings.whatsapp_configured:
            return 0
        sender = await db.get(Profile, msg.sender_id)
        sender_name = (sender.display_name if sender else "") or "Family"
        rows = (
            await db.execute(
                select(WhatsAppLink, UserSettings)
                .join(FamilyMember, FamilyMember.user_id == WhatsAppLink.user_id)
                .outerjoin(UserSettings, UserSettings.user_id == WhatsAppLink.user_id)
                .where(
                    FamilyMember.circle_id == conv.circle_id,
                    FamilyMember.status == "active",
                    WhatsAppLink.user_id != msg.sender_id,
                    WhatsAppLink.verified.is_(True),
                    WhatsAppLink.notifications_enabled.is_(True),
                    WhatsAppLink.opted_out_at.is_(None),
                )
            )
        ).all()

        from app.models.entities import FamilyMemberCallSettings

        sent_count = 0
        for recipient_link, prefs in rows:
            mcs = (
                await db.execute(
                    select(FamilyMemberCallSettings.timezone)
                    .join(FamilyMember, FamilyMember.id == FamilyMemberCallSettings.family_member_id)
                    .where(
                        FamilyMember.circle_id == conv.circle_id,
                        FamilyMember.user_id == recipient_link.user_id,
                    )
                )
            ).scalar_one_or_none()
            if _in_quiet_hours(prefs, tz_name=mcs or "Asia/Kolkata"):
                continue
            text, lang_label, audio_bytes = await self._prepare_message_for_recipient(
                db, msg, recipient_link.preferred_language, recipient_link.send_voice_replies
            )
            kind = "voice note" if msg.message_type == "voice" else "message"
            body = (
                f"New {kind} from {sender_name} in “{conv.title}” ({lang_label}):\n"
                f"{text}\n\n"
                "Reply with a voice note or text to respond, or STOP to pause alerts."
            )
            try:
                out_id = await self.wa.send_text(recipient_link.phone_e164, body)
                if audio_bytes is not None:
                    mid = await self.wa.upload_media(audio_bytes, mime_type="audio/wav", filename="baatloop-translation.wav")
                    if mid:
                        await self.wa.send_audio(recipient_link.phone_e164, mid)
                db.add(
                    WhatsAppEvent(
                        wa_message_id=out_id or f"out:{new_id()}",
                        direction="outbound",
                        user_id=recipient_link.user_id,
                        status="sent",
                    )
                )
                await db.commit()
                sent_count += 1
            except ProviderError as exc:
                logger.warning(
                    f"WhatsApp notification failed: {exc.code}",
                    extra={"action": "wa_notify_failed", "provider": "whatsapp", "user_id": recipient_link.user_id},
                )
        return sent_count
