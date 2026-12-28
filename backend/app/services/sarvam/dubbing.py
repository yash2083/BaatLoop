from app.core.config import Settings, get_settings
from app.core.errors import ProviderError
from app.services.sarvam.client import SarvamClient


class DubbingService:
    """Optional Content Studio Dubbing adapter — disabled by default behind ENABLE_DUBBING."""

    def __init__(self, client: SarvamClient | None = None, settings: Settings | None = None):
        self.settings = settings or get_settings()
        self.client = client or SarvamClient(self.settings)

    async def submit_dub_job(self, *, source_language: str, target_language: str, media_url: str) -> dict[str, str]:
        if not self.settings.enable_dubbing:
            raise ProviderError(
                message="Video/audio dubbing is disabled by feature flag.",
                status_code=503,
                code="feature_disabled",
                retryable=False,
            )
        url = f"{self.settings.sarvam_base_url.rstrip('/')}/dubbing/jobs"
        payload, _ = await self.client.request_json(
            "POST",
            url,
            json_body={
                "source_language_code": source_language,
                "target_language_code": target_language,
                "media_url": media_url,
            },
            action="dubbing_submit",
            model_id="dubbing",
        )
        return {"jobId": str(payload.get("job_id") or ""), "status": str(payload.get("status") or "queued")}
