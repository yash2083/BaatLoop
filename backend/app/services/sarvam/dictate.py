from dataclasses import dataclass

from app.core.config import Settings, get_settings
from app.services.sarvam.client import SarvamClient


@dataclass(frozen=True)
class DictateResult:
    raw_transcript: str
    polished_text: str
    language_code: str
    model_id: str
    latency_ms: int


class DictateService:
    """Adapter for Sarvam Dictate — returns both raw transcript and polished text."""

    def __init__(self, client: SarvamClient | None = None, settings: Settings | None = None):
        self.settings = settings or get_settings()
        self.client = client or SarvamClient(self.settings)

    async def dictate(
        self,
        audio_bytes: bytes,
        *,
        filename: str = "dictation.webm",
        content_type: str = "audio/webm",
        language_code: str = "en-IN",
    ) -> DictateResult:
        url = f"{self.settings.sarvam_v2_base_url.rstrip('/')}/dictate"
        payload, latency_ms = await self.client.request_json(
            "POST",
            url,
            files={"file": (filename, audio_bytes, content_type)},
            data={"model": self.settings.default_dictate_model, "language_code": language_code},
            action="dictate",
            model_id=self.settings.default_dictate_model,
        )
        raw = str(payload.get("transcript") or payload.get("raw_transcript") or "").strip()
        polished = str(payload.get("text") or payload.get("polished_text") or raw).strip()
        return DictateResult(
            raw_transcript=raw,
            polished_text=polished,
            language_code=str(payload.get("language_code") or language_code),
            model_id=str(payload.get("model") or self.settings.default_dictate_model),
            latency_ms=latency_ms,
        )
