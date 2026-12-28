import hmac
from datetime import timedelta
from xml.sax.saxutils import escape as xml_escape

from fastapi import APIRouter, BackgroundTasks, Depends, Header, Query, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthUser, get_current_user
from app.core.config import Settings, get_settings
from app.core.errors import ForbiddenError, NotFoundError, ProviderError, ValidationAppError
from app.db.base import utcnow
from app.db.session import get_db, get_session_factory
from app.models.entities import Conversation, Profile, WhatsAppLink
from app.services.access import require_circle_member
from app.services.whatsapp.client import mask_phone, normalize_phone_e164, verify_webhook_signature
from app.services.whatsapp.factory import get_whatsapp_client
from app.services.whatsapp.handler import (
    WhatsAppBotService,
    generate_verification_code,
    hash_verification_code,
)
from app.services.whatsapp.twilio_client import verify_twilio_signature

router = APIRouter(prefix="/whatsapp", tags=["whatsapp"])


def get_whatsapp_bot_service() -> WhatsAppBotService:
    return WhatsAppBotService()


class WhatsAppLinkCreateIn(BaseModel):
    phone: str = Field(min_length=8, max_length=24)
    default_circle_id: str | None = Field(default=None, alias="defaultCircleId")
    default_conversation_id: str | None = Field(default=None, alias="defaultConversationId")
    preferred_language: str | None = Field(default=None, alias="preferredLanguage")
    notifications_enabled: bool = Field(default=True, alias="notificationsEnabled")
    send_voice_replies: bool = Field(default=True, alias="sendVoiceReplies")

    model_config = {"populate_by_name": True}


class WhatsAppLinkPatchIn(BaseModel):
    default_circle_id: str | None = Field(default=None, alias="defaultCircleId")
    default_conversation_id: str | None = Field(default=None, alias="defaultConversationId")
    preferred_language: str | None = Field(default=None, alias="preferredLanguage")
    notifications_enabled: bool | None = Field(default=None, alias="notificationsEnabled")
    send_voice_replies: bool | None = Field(default=None, alias="sendVoiceReplies")

    model_config = {"populate_by_name": True}


def _serialize_link(link: WhatsAppLink | None, settings: Settings, verification_code: str | None = None) -> dict[str, object]:
    base: dict[str, object] = {
        "configured": settings.whatsapp_configured,
        "botDisplayNumber": settings.whatsapp_bot_display_number or None,
        "linked": link is not None,
    }
    if link is None:
        return base
    base.update(
        {
            "phoneMasked": mask_phone(link.phone_e164),
            "defaultCircleId": link.default_circle_id,
            "defaultConversationId": link.default_conversation_id,
            "preferredLanguage": link.preferred_language,
            "verified": link.verified,
            "notificationsEnabled": link.notifications_enabled and link.opted_out_at is None,
            "sendVoiceReplies": link.send_voice_replies,
            "optedOut": link.opted_out_at is not None,
        }
    )
    if verification_code is not None:
        base["verificationCode"] = verification_code
    return base


@router.get("/webhook")
async def verify_webhook(
    hub_mode: str = Query(default="", alias="hub.mode"),
    hub_verify_token: str = Query(default="", alias="hub.verify_token"),
    hub_challenge: str = Query(default="", alias="hub.challenge"),
    settings: Settings = Depends(get_settings),
) -> Response:
    if not settings.whatsapp_verify_token:
        raise ProviderError("WhatsApp webhook verify token is not configured.", status_code=503, code="whatsapp_unconfigured", retryable=False)
    if hub_mode == "subscribe" and hmac.compare_digest(hub_verify_token, settings.whatsapp_verify_token):
        return Response(content=hub_challenge, media_type="text/plain")
    raise ForbiddenError("Invalid webhook verification token.")


async def _process_webhook_messages(bot: WhatsAppBotService, messages: list[dict]) -> None:
    async with get_session_factory()() as db:
        for msg in messages:
            await bot.handle_inbound_message(db, msg)


@router.post("/webhook")
async def receive_webhook(
    request: Request,
    background_tasks: BackgroundTasks,
    x_hub_signature_256: str | None = Header(default=None, alias="X-Hub-Signature-256"),
    settings: Settings = Depends(get_settings),
    bot: WhatsAppBotService = Depends(get_whatsapp_bot_service),
) -> dict[str, object]:
    raw_body = await request.body()
    if settings.whatsapp_app_secret:
        if not verify_webhook_signature(raw_body, x_hub_signature_256, settings.whatsapp_app_secret):
            raise ForbiddenError("Invalid WhatsApp webhook signature.")
    elif settings.is_production:
        raise ProviderError("WHATSAPP_APP_SECRET must be set in production.", status_code=503, code="whatsapp_unconfigured", retryable=False)

    payload = await request.json()
    inbound: list[dict] = []
    for entry in payload.get("entry") or []:
        for change in entry.get("changes") or []:
            value = change.get("value") or {}
            for msg in value.get("messages") or []:
                inbound.append(msg)

    if inbound:
        background_tasks.add_task(_process_webhook_messages, bot, inbound)
    return {"received": len(inbound)}


@router.post("/webhook/twilio")
async def receive_twilio_webhook(
    request: Request,
    background_tasks: BackgroundTasks,
    x_twilio_signature: str | None = Header(default=None, alias="X-Twilio-Signature"),
    settings: Settings = Depends(get_settings),
    bot: WhatsAppBotService = Depends(get_whatsapp_bot_service),
) -> Response:
    """Twilio WhatsApp webhook following the official docs.sarvam.ai WhatsApp Bot cookbook."""
    form = await request.form()
    params = {str(k): str(v) for k, v in form.items()}

    if settings.twilio_auth_token:
        callback_url = (
            f"{settings.public_backend_url.rstrip('/')}{request.url.path}"
            if settings.public_backend_url.strip()
            else str(request.url)
        )
        if not verify_twilio_signature(callback_url, params, x_twilio_signature, settings.twilio_auth_token):
            raise ForbiddenError("Invalid Twilio webhook signature.")
    elif settings.is_production:
        raise ProviderError("TWILIO_AUTH_TOKEN must be set in production.", status_code=503, code="whatsapp_unconfigured", retryable=False)

    wa_msg_id = params.get("MessageSid") or params.get("SmsMessageSid") or ""
    raw_from = params.get("From", "").removeprefix("whatsapp:")
    num_media = int(params.get("NumMedia") or "0") if (params.get("NumMedia") or "0").isdigit() else 0
    media_type = params.get("MediaContentType0", "")
    media_url = params.get("MediaUrl0", "")

    if num_media > 0 and media_url and media_type.startswith("audio/"):
        normalized: dict = {
            "id": wa_msg_id,
            "from": raw_from,
            "type": "audio",
            "audio": {"id": media_url, "mime_type": media_type},
        }
        background_tasks.add_task(_process_webhook_messages, bot, [normalized])
        return Response(content='<?xml version="1.0" encoding="UTF-8"?><Response></Response>', media_type="text/xml")

    normalized = {
        "id": wa_msg_id,
        "from": raw_from,
        "type": "text",
        "text": {"body": params.get("Body", "")},
    }
    # Reply inline via TwiML so Twilio Trial Sandbox delivers replies directly without
    # triggering REST error 21654 ("ContentSid Required").
    async with get_session_factory()() as db:
        result = await bot.handle_inbound_message(db, normalized, defer_reply=True)

    replies = [str(r) for r in (result.get("replies") or []) if r]
    media_urls = [str(u) for u in (result.get("mediaUrls") or []) if u]
    if not replies and not media_urls:
        return Response(content='<?xml version="1.0" encoding="UTF-8"?><Response></Response>', media_type="text/xml")

    parts = ['<?xml version="1.0" encoding="UTF-8"?><Response>']
    if replies:
        body_xml = xml_escape("\n\n".join(replies))
        media_xml = "".join(f"<Media>{xml_escape(u)}</Media>" for u in media_urls)
        parts.append(f"<Message><Body>{body_xml}</Body>{media_xml}</Message>")
    else:
        for u in media_urls:
            parts.append(f"<Message><Media>{xml_escape(u)}</Media></Message>")
    parts.append("</Response>")
    return Response(content="".join(parts), media_type="text/xml")


@router.get("/link")
async def get_link(
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, object]:
    link = (await db.execute(select(WhatsAppLink).where(WhatsAppLink.user_id == user.id))).scalar_one_or_none()
    return _serialize_link(link, settings)


@router.post("/link")
async def create_or_update_link(
    body: WhatsAppLinkCreateIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, object]:
    try:
        phone = normalize_phone_e164(body.phone)
    except ValueError as exc:
        raise ValidationAppError(str(exc)) from exc

    if body.default_circle_id:
        await require_circle_member(db, body.default_circle_id, user.id)
    if body.default_conversation_id:
        conv = await db.get(Conversation, body.default_conversation_id)
        if conv is None:
            raise NotFoundError("Conversation not found.")
        await require_circle_member(db, conv.circle_id, user.id)

    conflict = (
        await db.execute(
            select(WhatsAppLink).where(WhatsAppLink.phone_e164 == phone, WhatsAppLink.user_id != user.id)
        )
    ).scalar_one_or_none()
    if conflict is not None:
        raise ValidationAppError("That phone number is already linked to another account.")

    prof = await db.get(Profile, user.id)
    lang = body.preferred_language or (prof.preferred_spoken_language if prof else "en-IN")
    code = generate_verification_code()

    link = (await db.execute(select(WhatsAppLink).where(WhatsAppLink.user_id == user.id))).scalar_one_or_none()
    if link is None:
        link = WhatsAppLink(
            user_id=user.id,
            phone_e164=phone,
            default_circle_id=body.default_circle_id,
            default_conversation_id=body.default_conversation_id,
            preferred_language=lang,
            verified=False,
            verification_code_hash=hash_verification_code(code),
            verification_expires_at=utcnow() + timedelta(minutes=15),
            notifications_enabled=body.notifications_enabled,
            send_voice_replies=body.send_voice_replies,
        )
        db.add(link)
    else:
        changed_phone = link.phone_e164 != phone
        link.phone_e164 = phone
        link.default_circle_id = body.default_circle_id
        link.default_conversation_id = body.default_conversation_id
        link.preferred_language = lang
        if changed_phone or not link.verified:
            link.verified = False
        link.verification_code_hash = hash_verification_code(code)
        link.verification_expires_at = utcnow() + timedelta(minutes=15)
        link.notifications_enabled = body.notifications_enabled
        link.send_voice_replies = body.send_voice_replies
        link.opted_out_at = None

    await db.commit()
    await db.refresh(link)
    # One-time verification code returned ONLY on creation; DB keeps SHA-256 hash only.
    return _serialize_link(link, settings, verification_code=code)


@router.patch("/link")
async def patch_link(
    body: WhatsAppLinkPatchIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, object]:
    link = (await db.execute(select(WhatsAppLink).where(WhatsAppLink.user_id == user.id))).scalar_one_or_none()
    if link is None:
        raise NotFoundError("No WhatsApp number is linked yet.")
    if body.default_circle_id is not None:
        if body.default_circle_id:
            await require_circle_member(db, body.default_circle_id, user.id)
        link.default_circle_id = body.default_circle_id or None
    if body.default_conversation_id is not None:
        if body.default_conversation_id:
            conv = await db.get(Conversation, body.default_conversation_id)
            if conv is None:
                raise NotFoundError("Conversation not found.")
            await require_circle_member(db, conv.circle_id, user.id)
        link.default_conversation_id = body.default_conversation_id or None
    if body.preferred_language is not None:
        link.preferred_language = body.preferred_language
    if body.notifications_enabled is not None:
        link.notifications_enabled = body.notifications_enabled
        if body.notifications_enabled:
            link.opted_out_at = None
    if body.send_voice_replies is not None:
        link.send_voice_replies = body.send_voice_replies
    await db.commit()
    await db.refresh(link)
    return _serialize_link(link, settings)


@router.delete("/link", status_code=204)
async def unlink_whatsapp(
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    link = (await db.execute(select(WhatsAppLink).where(WhatsAppLink.user_id == user.id))).scalar_one_or_none()
    if link is not None:
        await db.delete(link)
        await db.commit()
    return Response(status_code=204)


@router.post("/notify-test")
async def send_test_notification(
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, object]:
    link = (await db.execute(select(WhatsAppLink).where(WhatsAppLink.user_id == user.id))).scalar_one_or_none()
    if link is None or not link.verified:
        raise ValidationAppError("Link and verify your WhatsApp number first.")
    wa = get_whatsapp_client(settings)
    msg_id = await wa.send_text(
        link.phone_e164,
        "Hello from BaatLoop! Your WhatsApp family notifications are working.",
    )
    return {"sent": True, "messageId": msg_id}
