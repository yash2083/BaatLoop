import hashlib
import hmac
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import httpx

from app.core.config import Settings, get_settings
from app.core.errors import ProviderError
from app.core.logging import logger
from app.services.sarvam.client import SarvamClient
from app.services.whatsapp.client import normalize_phone_e164

CALL_PURPOSE_LABELS = {
    "General conversation",
    "Family update",
    "Birthday greeting",
    "Custom message",
}


def format_e164(raw: str) -> str:
    """Return strict E.164 format with leading '+' (e.g. '+919876543210')."""
    digits = normalize_phone_e164(raw)
    return f"+{digits}"


def mask_phone_e164(phone: str | None) -> str | None:
    if not phone:
        return None
    digits = "".join(ch for ch in phone if ch.isdigit())
    if len(digits) <= 4:
        return f"+{digits}" if digits else None
    return f"+{'*' * (len(digits) - 4)}{digits[-4:]}"


def is_within_calling_hours(
    tz_name: str,
    start_hhmm: str = "09:00",
    end_hhmm: str = "20:00",
    now_utc: datetime | None = None,
) -> tuple[bool, str]:
    """Check whether current local time for recipient falls inside permitted calling hours."""
    try:
        tz = ZoneInfo(tz_name or "Asia/Kolkata")
    except ZoneInfoNotFoundError:
        tz = ZoneInfo("Asia/Kolkata")
        tz_name = "Asia/Kolkata"

    now_local = (now_utc or datetime.now(timezone.utc)).astimezone(tz)
    cur_min = now_local.hour * 60 + now_local.minute
    try:
        sh, sm = (int(p) for p in start_hhmm.split(":", 1))
        eh, em = (int(p) for p in end_hhmm.split(":", 1))
    except ValueError:
        sh, sm, eh, em = 9, 0, 20, 0
    start_min = sh * 60 + sm
    end_min = eh * 60 + em
    if start_min <= cur_min <= end_min:
        return True, ""
    return (
        False,
        f"Outside permitted calling hours ({start_hhmm}–{end_hhmm} {tz_name}; local time is {now_local.strftime('%H:%M')}).",
    )


def build_webhook_url(base_url: str, token: str) -> str:
    clean = base_url.strip()
    if not clean or not token.strip():
        return clean
    parts = urlsplit(clean)
    params = dict(parse_qsl(parts.query, keep_blank_values=True))
    params["token"] = token.strip()
    return urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(params), parts.fragment))


def verify_sarvam_webhook_auth(
    *,
    raw_body: bytes,
    signature_header: str | None,
    query_token: str | None,
    header_token: str | None,
    settings: Settings,
) -> bool:
    """Validate Sarvam Instant Outbound webhooks via HMAC-SHA256 Sarvam-Signature or unguessable token."""
    secret = settings.sarvam_call_webhook_secret.strip()
    if secret and signature_header and signature_header.startswith("sha256="):
        expected = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
        provided = signature_header.split("=", 1)[1].strip()
        if hmac.compare_digest(expected, provided):
            return True

    token = settings.sarvam_call_webhook_token.strip()
    if token:
        provided_tok = (query_token or header_token or "").strip()
        if provided_tok and hmac.compare_digest(token, provided_tok):
            return True

    return False


def build_initial_greeting(
    *,
    call_mode: str,
    initiator_name: str,
    recipient_name: str,
    preferred_language: str,
) -> str:
    caller = initiator_name.strip() or "your family member"
    if call_mode == "connect_me":
        if preferred_language.startswith("hi"):
            return (
                f"Namaste! Main BaatLoop ki AI assistant bol rahi hoon. "
                f"{caller} aapse baat karna chahte hain. Kya abhi baat karne ka sahi samay hai?"
            )
        if preferred_language.startswith("kn"):
            return (
                f"Namaskara! Naanu BaatLoop na AI sahayaki. "
                f"{caller} nimmondige maatanaadalu bayasiddare. Eega maatanaadalu anukoolavagideye?"
            )
        return (
            f"Namaste! I am BaatLoop's AI assistant. I am calling on behalf of {caller}. "
            f"They wanted to speak with you. Is this a convenient time?"
        )
    if preferred_language.startswith("hi"):
        return (
            f"Namaste! Main BaatLoop ki AI family assistant hoon. "
            f"{caller} ne poocha hai ki aap kaise hain. Aaj aapka din kaisa raha?"
        )
    return (
        f"Namaste! I am BaatLoop's AI family assistant. "
        f"{caller} asked me to check how you are doing. How has your day been?"
    )


@dataclass(frozen=True)
class OutboundCallResult:
    attempt_id: str
    agent_id: str
    agent_version: int
    latency_ms: int


class VoiceAgentsService:
    """Sarvam Voice Agents (Samvaad) Instant Outbound & Analytics adapter — always AI-disclosed & consent-gated."""

    def __init__(
        self,
        client: SarvamClient | None = None,
        settings: Settings | None = None,
        transport: httpx.AsyncBaseTransport | None = None,
    ):
        self.settings = settings or get_settings()
        self.client = client or SarvamClient(self.settings)
        self._transport = transport

    def validate_call_config(self, *, call_mode: str) -> None:
        if not self.settings.enable_live_calls:
            raise ProviderError(
                message="Live telephone calling is turned off (ENABLE_LIVE_CALLS=false). Enable it after completing Sarvam Voice Agent setup.",
                status_code=503,
                code="live_calls_disabled",
                retryable=False,
            )
        missing = self.settings.voice_calls_missing_config
        if missing:
            raise ProviderError(
                message=f"Sarvam Voice Agents configuration is incomplete. Missing: {', '.join(missing)}.",
                status_code=503,
                code="voice_agent_unconfigured",
                retryable=False,
            )
        if call_mode == "connect_me":
            block_reason = self.settings.voice_transfer_block_reason
            if block_reason:
                raise ProviderError(
                    message=block_reason,
                    status_code=503,
                    code="transfer_unsupported",
                    retryable=False,
                )

    def build_outbound_payload(
        self,
        *,
        call_id: str,
        call_mode: str,
        initiator_name: str,
        recipient_name: str,
        recipient_phone_e164: str,
        caller_phone_e164: str | None,
        preferred_language: str,
        call_purpose: str,
        initial_context: str,
    ) -> dict[str, Any]:
        dest_var = self.settings.sarvam_transfer_destination_variable.strip() or "transfer_destination"
        agent_variables: dict[str, str] = {
            "initiator_name": initiator_name.strip() or "Family member",
            "recipient_name": recipient_name.strip() or "Family member",
            "preferred_language": preferred_language,
            "call_purpose": call_purpose,
            "initial_context": (initial_context or "").strip()[:400],
            "call_mode": call_mode,
        }
        if call_mode == "connect_me" and caller_phone_e164:
            # Never hardcode transfer numbers; pass caller's verified phone dynamically.
            agent_variables[dest_var] = format_e164(caller_phone_e164)

        greeting = build_initial_greeting(
            call_mode=call_mode,
            initiator_name=initiator_name,
            recipient_name=recipient_name,
            preferred_language=preferred_language,
        )

        payload: dict[str, Any] = {
            "app_config": {
                "app_id": self.settings.sarvam_voice_agent_app_id.strip(),
                "app_version": int(self.settings.sarvam_voice_agent_app_version or 1),
                "app_type": "agent",
                "connection_config": {
                    "connection_id": self.settings.sarvam_voice_connection_id.strip(),
                    "agent_phone_number": format_e164(self.settings.sarvam_agent_phone_number),
                },
                "agent_variables": agent_variables,
                "app_overrides": {
                    "initial_language_name": preferred_language,
                    "initial_bot_message": greeting,
                },
            },
            "user_config": {
                "user_phone_number": format_e164(recipient_phone_e164),
            },
        }

        webhook_base = self.settings.sarvam_call_webhook_url.strip()
        if webhook_base:
            payload["webhook_config"] = {
                "url": build_webhook_url(webhook_base, self.settings.sarvam_call_webhook_token),
                "metadata": {
                    "call_id": call_id,
                    "call_mode": call_mode,
                },
            }
        return payload

    async def initiate_outbound_call(
        self,
        *,
        call_id: str,
        call_mode: str,
        initiator_name: str,
        recipient_name: str,
        recipient_phone_e164: str,
        caller_phone_e164: str | None,
        preferred_language: str,
        call_purpose: str,
        initial_context: str = "",
    ) -> OutboundCallResult:
        """Place a real Instant Outbound call through Sarvam Voice Agents (Samvaad)."""
        self.validate_call_config(call_mode=call_mode)
        payload = self.build_outbound_payload(
            call_id=call_id,
            call_mode=call_mode,
            initiator_name=initiator_name,
            recipient_name=recipient_name,
            recipient_phone_e164=recipient_phone_e164,
            caller_phone_e164=caller_phone_e164,
            preferred_language=preferred_language,
            call_purpose=call_purpose,
            initial_context=initial_context,
        )
        base = self.settings.sarvam_voice_outbounds_base_url.rstrip("/")
        url = f"{base}/orgs/{self.settings.sarvam_org_id.strip()}/workspaces/{self.settings.sarvam_workspace_id.strip()}/outbounds"
        headers = {
            "X-API-Key": self.settings.effective_voice_api_key,
            "Content-Type": "application/json",
            "Accept": "application/json",
        }
        started = time.perf_counter()
        try:
            async with httpx.AsyncClient(
                timeout=self.settings.request_timeout_seconds,
                transport=self._transport,
            ) as client:
                resp = await client.post(url, json=payload, headers=headers)
        except httpx.TimeoutException as exc:
            raise ProviderError("Sarvam Voice Agents timed out while starting the call.", status_code=504, code="provider_timeout", retryable=True) from exc
        except httpx.HTTPError as exc:
            raise ProviderError("Could not reach Sarvam Voice Agents API.", status_code=502, code="provider_network", retryable=True) from exc

        elapsed_ms = int((time.perf_counter() - started) * 1000)
        if resp.status_code == 402:
            raise ProviderError("Insufficient Sarvam credits to place this call.", status_code=402, code="credit_exhausted", retryable=False)
        if resp.status_code >= 400:
            # Never log raw request payloads or full phone numbers.
            logger.warning(
                "Sarvam Instant Outbound rejected request",
                extra={"action": "voice_outbound_create", "provider": "sarvam", "status": resp.status_code, "duration_ms": elapsed_ms},
            )
            detail = ""
            try:
                body_err = resp.json()
                detail = str(body_err.get("message") or body_err.get("detail") or "")[:200]
            except Exception:
                detail = ""
            raise ProviderError(
                message=f"Sarvam Voice Agents rejected the call (HTTP {resp.status_code}){': ' + detail if detail else '.'}",
                status_code=502 if resp.status_code in (401, 403) else resp.status_code,
                code=f"voice_outbound_http_{resp.status_code}",
                retryable=resp.status_code >= 500 or resp.status_code == 429,
            )

        data = resp.json()
        attempt_id = str(data.get("attempt_id") or "").strip()
        if not attempt_id:
            raise ProviderError("Sarvam Instant Outbound did not return an attempt_id.", status_code=502, code="missing_attempt_id", retryable=False)
        logger.info(
            "Sarvam Instant Outbound initiated",
            extra={"action": "voice_outbound_create", "provider": "sarvam", "status": resp.status_code, "duration_ms": elapsed_ms},
        )
        return OutboundCallResult(
            attempt_id=attempt_id,
            agent_id=self.settings.sarvam_voice_agent_app_id.strip(),
            agent_version=int(self.settings.sarvam_voice_agent_app_version or 1),
            latency_ms=elapsed_ms,
        )

    async def verify_transfer_via_analytics(self, interaction_id: str) -> str | None:
        """Query Sarvam Analytics API to verify CALL_TRANSFER end reason. Returns None if unavailable."""
        if not (
            interaction_id
            and self.settings.effective_voice_api_key
            and self.settings.sarvam_org_id.strip()
            and self.settings.sarvam_workspace_id.strip()
            and self.settings.sarvam_voice_agent_app_id.strip()
        ):
            return None
        base = self.settings.sarvam_voice_analytics_base_url.rstrip("/")
        url = (
            f"{base}/{self.settings.sarvam_org_id.strip()}/"
            f"{self.settings.sarvam_workspace_id.strip()}/"
            f"{self.settings.sarvam_voice_agent_app_id.strip()}/interactions"
        )
        headers = {"X-API-Key": self.settings.effective_voice_api_key, "Accept": "application/json"}
        try:
            async with httpx.AsyncClient(timeout=10.0, transport=self._transport) as client:
                resp = await client.get(url, headers=headers, params={"interaction_id": interaction_id})
            if resp.status_code >= 400:
                return None
            payload = resp.json()
            items = payload.get("interactions") or payload.get("items") or (payload if isinstance(payload, list) else [])
            for item in items:
                if not isinstance(item, dict):
                    continue
                if str(item.get("interaction_id") or item.get("id") or "") != interaction_id:
                    continue
                end_reason = str(item.get("end_reason") or "").upper()
                tx_state = str(item.get("transfer_status") or "").lower()
                if tx_state in ("succeeded", "answered", "completed"):
                    return "succeeded"
                if tx_state in ("failed", "no_answer", "busy", "unanswered"):
                    return "failed"
                if end_reason == "CALL_TRANSFER":
                    # End reason proves transfer was handed off; destination answer may require detail field.
                    answered = item.get("transfer_answered")
                    if answered is True:
                        return "succeeded"
                    if answered is False:
                        return "failed"
                    return "pending_verification"
        except Exception:
            return None
        return None

    async def schedule_checkin(
        self,
        *,
        user_id: str,
        language_code: str,
        scheduled_for: str,
        prompt_note: str,
    ) -> dict[str, str]:
        """Legacy optional check-in scheduler preserved for backwards compatibility."""
        if not self.settings.enable_voice_agents:
            raise ProviderError(
                message="Voice Agents check-in calls are disabled until enabled for this account.",
                status_code=503,
                code="feature_disabled",
                retryable=False,
            )
        url = f"{self.settings.sarvam_base_url.rstrip('/')}/voice-agents/calls"
        payload, _ = await self.client.request_json(
            "POST",
            url,
            json_body={
                "participant_ref": user_id,
                "language_code": language_code,
                "scheduled_for": scheduled_for,
                "ai_disclosure": True,
                "prompt": prompt_note,
            },
            action="voice_agent_schedule",
            model_id="voice-agent",
        )
        return {"callId": str(payload.get("call_id") or ""), "status": str(payload.get("status") or "scheduled")}
