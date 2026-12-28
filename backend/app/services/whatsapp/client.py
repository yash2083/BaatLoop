import hashlib
import hmac
import re
from typing import Any

import httpx

from app.core.config import Settings, get_settings
from app.core.errors import ProviderError
from app.core.logging import logger

_DIGITS_RE = re.compile(r"\D+")


def normalize_phone_e164(raw: str) -> str:
    """Normalize a phone number to E.164 digits without leading '+' (Meta Cloud API format)."""
    digits = _DIGITS_RE.sub("", raw or "")
    if len(digits) == 10:
        # Default to India (+91) when a 10-digit local number is provided.
        digits = f"91{digits}"
    if len(digits) < 8 or len(digits) > 15:
        raise ValueError("Enter a valid phone number with country code (e.g. +91 98765 43210).")
    return digits


def mask_phone(phone_e164: str) -> str:
    if len(phone_e164) <= 4:
        return phone_e164
    return f"+{'*' * (len(phone_e164) - 4)}{phone_e164[-4:]}"


def verify_webhook_signature(raw_body: bytes, signature_header: str | None, app_secret: str) -> bool:
    """Verify Meta X-Hub-Signature-256 header using constant-time HMAC-SHA256 comparison."""
    if not app_secret:
        return False
    if not signature_header or not signature_header.startswith("sha256="):
        return False
    expected = hmac.new(app_secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    provided = signature_header.split("=", 1)[1].strip()
    return hmac.compare_digest(expected, provided)


class WhatsAppClient:
    """Minimal Meta WhatsApp Cloud API client (server-side only)."""

    def __init__(self, settings: Settings | None = None, transport: httpx.AsyncBaseTransport | None = None):
        self.settings = settings or get_settings()
        self._transport = transport

    @property
    def _base(self) -> str:
        return f"https://graph.facebook.com/{self.settings.whatsapp_api_version}"

    @property
    def _headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.settings.whatsapp_access_token}"}

    def require_configured(self) -> None:
        if not self.settings.whatsapp_configured:
            raise ProviderError(
                message="WhatsApp integration is disabled or missing Meta Cloud API credentials.",
                status_code=503,
                code="whatsapp_unconfigured",
                retryable=False,
            )

    async def send_text(self, to_phone: str, body: str) -> str:
        self.require_configured()
        url = f"{self._base}/{self.settings.whatsapp_phone_number_id}/messages"
        payload: dict[str, Any] = {
            "messaging_product": "whatsapp",
            "to": normalize_phone_e164(to_phone),
            "type": "text",
            "text": {"preview_url": False, "body": body[:4096]},
        }
        async with httpx.AsyncClient(timeout=self.settings.request_timeout_seconds, transport=self._transport) as client:
            resp = await client.post(url, json=payload, headers=self._headers)
        if resp.status_code >= 400:
            logger.warning("WhatsApp send_text failed", extra={"action": "wa_send_text", "provider": "whatsapp", "status": resp.status_code})
            raise ProviderError(f"WhatsApp API error (HTTP {resp.status_code}).", code="whatsapp_error", retryable=resp.status_code >= 500)
        data = resp.json()
        messages = data.get("messages") or []
        return str(messages[0].get("id") if messages else "")

    async def upload_media(self, audio_bytes: bytes, mime_type: str = "audio/wav", filename: str = "voice.wav") -> str:
        self.require_configured()
        url = f"{self._base}/{self.settings.whatsapp_phone_number_id}/media"
        files = {"file": (filename, audio_bytes, mime_type)}
        data = {"messaging_product": "whatsapp"}
        async with httpx.AsyncClient(timeout=self.settings.request_timeout_seconds, transport=self._transport) as client:
            resp = await client.post(url, files=files, data=data, headers=self._headers)
        if resp.status_code >= 400:
            logger.warning("WhatsApp upload_media failed", extra={"action": "wa_upload_media", "provider": "whatsapp", "status": resp.status_code})
            raise ProviderError(f"WhatsApp media upload error (HTTP {resp.status_code}).", code="whatsapp_error", retryable=resp.status_code >= 500)
        return str(resp.json().get("id") or "")

    async def send_audio(self, to_phone: str, media_id: str) -> str:
        self.require_configured()
        url = f"{self._base}/{self.settings.whatsapp_phone_number_id}/messages"
        payload: dict[str, Any] = {
            "messaging_product": "whatsapp",
            "to": normalize_phone_e164(to_phone),
            "type": "audio",
            "audio": {"id": media_id},
        }
        async with httpx.AsyncClient(timeout=self.settings.request_timeout_seconds, transport=self._transport) as client:
            resp = await client.post(url, json=payload, headers=self._headers)
        if resp.status_code >= 400:
            logger.warning("WhatsApp send_audio failed", extra={"action": "wa_send_audio", "provider": "whatsapp", "status": resp.status_code})
            raise ProviderError(f"WhatsApp audio send error (HTTP {resp.status_code}).", code="whatsapp_error", retryable=resp.status_code >= 500)
        data = resp.json()
        messages = data.get("messages") or []
        return str(messages[0].get("id") if messages else "")

    async def download_media(self, media_id: str) -> tuple[bytes, str]:
        self.require_configured()
        meta_url = f"{self._base}/{media_id}"
        async with httpx.AsyncClient(timeout=self.settings.request_timeout_seconds, transport=self._transport) as client:
            meta_resp = await client.get(meta_url, headers=self._headers)
            if meta_resp.status_code >= 400:
                raise ProviderError(f"WhatsApp media lookup failed (HTTP {meta_resp.status_code}).", code="whatsapp_error")
            meta = meta_resp.json()
            dl_url = str(meta.get("url") or "")
            mime_type = str(meta.get("mime_type") or "audio/ogg").split(";")[0].strip()
            if not dl_url:
                raise ProviderError("WhatsApp media lookup returned no URL.", code="whatsapp_error", retryable=False)
            bin_resp = await client.get(dl_url, headers=self._headers)
            if bin_resp.status_code >= 400:
                raise ProviderError(f"WhatsApp media download failed (HTTP {bin_resp.status_code}).", code="whatsapp_error")
            return bin_resp.content, mime_type
