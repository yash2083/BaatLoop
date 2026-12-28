from app.core.config import Settings, get_settings
from app.core.errors import ProviderError
from app.services.sarvam.client import SarvamClient


class VoiceAgentsService:
    """Optional Samvaad / Voice Agents check-in adapter — always AI-disclosed and consent-gated."""

    def __init__(self, client: SarvamClient | None = None, settings: Settings | None = None):
        self.settings = settings or get_settings()
        self.client = client or SarvamClient(self.settings)

    async def schedule_checkin(
        self,
        *,
        user_id: str,
        language_code: str,
        scheduled_for: str,
        prompt_note: str,
    ) -> dict[str, str]:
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
