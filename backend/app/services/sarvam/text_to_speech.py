import base64
from dataclasses import dataclass

from app.core.config import Settings, get_settings
from app.core.errors import ProviderError
from app.services.sarvam.client import SarvamClient


@dataclass(frozen=True)
class TtsResult:
    audio_bytes: bytes
    content_type: str
    duration_sec: int
    model_id: str
    latency_ms: int


_UNSUPPORTED_SPEAKERS = frozenset(
    {
        "anushka",
        "abhilash",
        "manisha",
        "vidya",
        "arya",
        "karun",
        "hitesh",
        "warm-1",
        "warm-2",
        "clear-1",
        "default",
        "auto",
    }
)


class TextToSpeechService:
    """Adapter for Bulbul v4 Flash text-to-speech synthesis."""

    def __init__(self, client: SarvamClient | None = None, settings: Settings | None = None):
        self.settings = settings or get_settings()
        self.client = client or SarvamClient(self.settings)

    async def synthesize(
        self,
        text: str,
        *,
        target_language: str,
        speaker: str | None = None,
    ) -> TtsResult:
        url = f"{self.settings.sarvam_base_url.rstrip('/')}/text-to-speech"
        body: dict[str, object] = {
            "inputs": [text[:1500]],
            "target_language_code": target_language,
            "model": self.settings.default_tts_model,
        }
        # Only pass speaker when set to a bulbul:v4-flash-compatible persona ID;
        # omitting it lets Bulbul choose a natural voice for the target language.
        clean_speaker = (speaker or "").strip()
        if clean_speaker and clean_speaker.lower() not in _UNSUPPORTED_SPEAKERS:
            body["speaker"] = clean_speaker
        payload, latency_ms = await self.client.request_json(
            "POST",
            url,
            json_body=body,
            action="tts_synthesize",
            model_id=self.settings.default_tts_model,
        )
        audios = payload.get("audios") or []
        if not audios:
            raise ProviderError("TTS provider returned no audio output.", retryable=False)
        audio_bytes = base64.b64decode(audios[0])
        estimated_sec = max(2, round(len(text.split()) / 2.3))
        return TtsResult(
            audio_bytes=audio_bytes,
            content_type="audio/wav",
            duration_sec=estimated_sec,
            model_id=self.settings.default_tts_model,
            latency_ms=latency_ms,
        )
