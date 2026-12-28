from dataclasses import dataclass

from app.core.config import Settings, get_settings
from app.services.sarvam.client import SarvamClient


@dataclass(frozen=True)
class TranscriptResult:
    text: str
    language_code: str
    model_id: str
    latency_ms: int


class SpeechToTextService:
    """Adapter for Saaras v4 speech-to-text transcription."""

    def __init__(self, client: SarvamClient | None = None, settings: Settings | None = None):
        self.settings = settings or get_settings()
        self.client = client or SarvamClient(self.settings)

    async def transcribe(
        self,
        audio_bytes: bytes,
        *,
        filename: str = "voice.webm",
        content_type: str = "audio/webm",
        language_hint: str | None = None,
    ) -> TranscriptResult:
        url = f"{self.settings.sarvam_base_url.rstrip('/')}/speech-to-text"
        form_data: dict[str, str] = {"model": self.settings.default_stt_model}
        if language_hint:
            form_data["language_code"] = language_hint
        payload, latency_ms = await self.client.request_json(
            "POST",
            url,
            files={"file": (filename, audio_bytes, content_type)},
            data=form_data,
            action="stt_transcribe",
            model_id=self.settings.default_stt_model,
        )
        transcript = str(payload.get("transcript") or "").strip()
        detected = str(payload.get("language_code") or language_hint or "unknown")
        return TranscriptResult(
            text=transcript,
            language_code=detected,
            model_id=self.settings.default_stt_model,
            latency_ms=latency_ms,
        )
