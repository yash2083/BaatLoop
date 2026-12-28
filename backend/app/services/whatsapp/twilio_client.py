import base64
import hashlib
import hmac

import httpx

from app.core.config import Settings, get_settings
from app.core.errors import ProviderError
from app.core.logging import logger
from app.core.security import create_signed_media_token
from app.db.base import new_id
from app.services.storage import StorageService, storage_service
from app.services.whatsapp.client import normalize_phone_e164


def verify_twilio_signature(url: str, params: dict[str, str], signature_header: str | None, auth_token: str) -> bool:
    """Verify Twilio X-Twilio-Signature (HMAC-SHA1 Base64 over URL + sorted form params)."""
    if not auth_token or not signature_header:
        return False
    payload = url + "".join(f"{k}{params[k]}" for k in sorted(params))
    digest = hmac.new(auth_token.encode("utf-8"), payload.encode("utf-8"), hashlib.sha1).digest()
    expected = base64.b64encode(digest).decode("ascii")
    return hmac.compare_digest(expected, signature_header.strip())


def format_twilio_whatsapp(phone_e164: str) -> str:
    clean = phone_e164.strip()
    if clean.startswith("whatsapp:"):
        return clean
    return f"whatsapp:+{normalize_phone_e164(clean)}"


class TwilioWhatsAppClient:
    """Twilio WhatsApp client following the official docs.sarvam.ai WhatsApp Bot cookbook."""

    def __init__(
        self,
        settings: Settings | None = None,
        storage: StorageService | None = None,
        transport: httpx.AsyncBaseTransport | None = None,
    ):
        self.settings = settings or get_settings()
        self.storage = storage or storage_service
        self._transport = transport
        # Short-lived in-process map of staged audio URLs so Twilio can fetch Bulbul TTS WAVs.
        self._staged_keys: dict[str, str] = {}

    def require_configured(self) -> None:
        if not (
            self.settings.enable_whatsapp
            and self.settings.twilio_account_sid.strip()
            and self.settings.twilio_auth_token.strip()
            and self.settings.twilio_whatsapp_from.strip()
        ):
            raise ProviderError(
                message="Twilio WhatsApp integration is disabled or missing credentials.",
                status_code=503,
                code="whatsapp_unconfigured",
                retryable=False,
            )

    @property
    def _messages_url(self) -> str:
        return f"https://api.twilio.com/2010-04-01/Accounts/{self.settings.twilio_account_sid}/Messages.json"

    @property
    def _auth(self) -> tuple[str, str]:
        return (self.settings.twilio_account_sid, self.settings.twilio_auth_token)

    async def send_text(self, to_phone: str, body: str) -> str:
        self.require_configured()
        data = {
            "From": format_twilio_whatsapp(self.settings.twilio_whatsapp_from),
            "To": format_twilio_whatsapp(to_phone),
            "Body": body[:1600],
        }
        async with httpx.AsyncClient(timeout=self.settings.request_timeout_seconds, transport=self._transport) as client:
            resp = await client.post(self._messages_url, data=data, auth=self._auth)
        if resp.status_code >= 400:
            logger.warning("Twilio send_text failed", extra={"action": "twilio_send_text", "provider": "twilio", "status": resp.status_code})
            raise ProviderError(f"Twilio WhatsApp error (HTTP {resp.status_code}).", code="whatsapp_error", retryable=resp.status_code >= 500)
        return str(resp.json().get("sid") or "")

    async def upload_media(self, audio_bytes: bytes, mime_type: str = "audio/wav", filename: str = "voice.wav") -> str:
        """Stage Bulbul audio in private storage and return an expiring signed media URL for Twilio."""
        self.require_configured()
        if not self.settings.public_backend_url.strip():
            # Cannot hand Twilio a localhost URL; skip audio attachment cleanly.
            return ""
        key = self.storage.build_key("whatsapp-outbound", new_id(), filename)
        await self.storage.put_bytes("generated-audio", key, audio_bytes, mime_type)
        token = create_signed_media_token(key, "generated-audio", ttl_seconds=300)
        base = self.settings.public_backend_url.rstrip("/")
        url = f"{base}{self.settings.api_prefix}/media/signed/{token}"
        self._staged_keys[url] = key
        return url

    async def send_audio(self, to_phone: str, media_id: str) -> str:
        """For Twilio, `media_id` is the expiring signed HTTPS URL returned by `upload_media`."""
        self.require_configured()
        if not media_id:
            return ""
        data = {
            "From": format_twilio_whatsapp(self.settings.twilio_whatsapp_from),
            "To": format_twilio_whatsapp(to_phone),
            "MediaUrl": media_id,
        }
        async with httpx.AsyncClient(timeout=self.settings.request_timeout_seconds, transport=self._transport) as client:
            resp = await client.post(self._messages_url, data=data, auth=self._auth)
        if resp.status_code >= 400:
            logger.warning("Twilio send_audio failed", extra={"action": "twilio_send_audio", "provider": "twilio", "status": resp.status_code})
            raise ProviderError(f"Twilio WhatsApp audio error (HTTP {resp.status_code}).", code="whatsapp_error", retryable=resp.status_code >= 500)
        return str(resp.json().get("sid") or "")

    async def download_media(self, media_id: str) -> tuple[bytes, str]:
        """For Twilio, `media_id` is the `MediaUrl0` HTTPS URL sent on the webhook form."""
        self.require_configured()
        async with httpx.AsyncClient(
            timeout=self.settings.request_timeout_seconds,
            follow_redirects=True,
            transport=self._transport,
        ) as client:
            resp = await client.get(media_id, auth=self._auth)
        if resp.status_code >= 400:
            raise ProviderError(f"Twilio media download failed (HTTP {resp.status_code}).", code="whatsapp_error")
        mime_type = resp.headers.get("content-type", "audio/ogg").split(";")[0].strip()
        return resp.content, mime_type
