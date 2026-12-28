from app.core.config import Settings, get_settings
from app.core.errors import ProviderError
from app.services.sarvam.client import SarvamClient


class ManagedAgentsService:
    """Optional Managed Agents / Cowork adapter — disabled by default behind ENABLE_MANAGED_AGENTS."""

    def __init__(self, client: SarvamClient | None = None, settings: Settings | None = None):
        self.settings = settings or get_settings()
        self.client = client or SarvamClient(self.settings)

    async def draft_weekly_recap(self, *, circle_id: str, theme: str) -> dict[str, str]:
        if not self.settings.enable_managed_agents:
            raise ProviderError(
                message="Managed Agents scheduling is disabled by feature flag.",
                status_code=503,
                code="feature_disabled",
                retryable=False,
            )
        url = f"{self.settings.sarvam_base_url.rstrip('/')}/managed-agents/sessions"
        payload, _ = await self.client.request_json(
            "POST",
            url,
            json_body={"scope": circle_id, "task": f"Prepare weekly family prompt draft about {theme}"},
            action="managed_agent_recap",
            model_id="managed-agents",
        )
        return {"sessionId": str(payload.get("session_id") or ""), "status": "awaiting_approval"}
