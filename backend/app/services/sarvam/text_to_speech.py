import base64
import io
import re
import wave
from dataclasses import dataclass

from app.core.config import Settings, get_settings
from app.core.errors import ProviderError
from app.services.sarvam.client import SarvamClient

_MAX_TTS_CHARS = 480


def _split_tts_chunks(text: str, max_chars: int = _MAX_TTS_CHARS) -> list[str]:
    """Split text on sentence/word boundaries so every chunk stays within Bulbul v4 Flash's 500-char limit."""
    cleaned = " ".join(text.split())
    if not cleaned:
        return []
    if len(cleaned) <= max_chars:
        return [cleaned]

    sentences = re.split(r"(?<=[.!?।])\s+", cleaned)
    chunks: list[str] = []
    current = ""
    for sentence in sentences:
        if not sentence:
            continue
        candidate = f"{current} {sentence}".strip() if current else sentence
        if len(candidate) <= max_chars:
            current = candidate
            continue
        if current:
            chunks.append(current)
            current = ""
        if len(sentence) <= max_chars:
            current = sentence
            continue
        # Fall back to word boundaries for an unusually long sentence.
        for word in sentence.split(" "):
            cand_word = f"{current} {word}".strip() if current else word
            if len(cand_word) <= max_chars:
                current = cand_word
            else:
                if current:
                    chunks.append(current)
                current = word[:max_chars]
    if current:
        chunks.append(current)
    return chunks


def _concat_wav_bytes(wav_parts: list[bytes]) -> bytes:
    """Concatenate compatible PCM WAV payloads into a single valid WAV stream."""
    if len(wav_parts) == 1:
        return wav_parts[0]
    try:
        out = io.BytesIO()
        params = None
        with wave.open(out, "wb") as writer:
            for idx, part in enumerate(wav_parts):
                with wave.open(io.BytesIO(part), "rb") as reader:
                    if idx == 0:
                        params = reader.getparams()
                        writer.setparams(params)
                    writer.writeframes(reader.readframes(reader.getnframes()))
        return out.getvalue()
    except (wave.Error, EOFError):
        return wav_parts[0]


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
        chunks = _split_tts_chunks(text[:1500])
        if not chunks:
            raise ProviderError("Cannot synthesize empty text.", retryable=False)

        url = f"{self.settings.sarvam_base_url.rstrip('/')}/text-to-speech"
        clean_speaker = (speaker or "").strip()
        use_speaker = bool(clean_speaker and clean_speaker.lower() not in _UNSUPPORTED_SPEAKERS)

        wav_parts: list[bytes] = []
        total_latency_ms = 0
        for chunk in chunks:
            body: dict[str, object] = {
                "inputs": [chunk],
                "target_language_code": target_language,
                "model": self.settings.default_tts_model,
            }
            # Only pass speaker when set to a bulbul:v4-flash-compatible persona ID;
            # omitting it lets Bulbul choose a natural voice for the target language.
            if use_speaker:
                body["speaker"] = clean_speaker
            payload, latency_ms = await self.client.request_json(
                "POST",
                url,
                json_body=body,
                action="tts_synthesize",
                model_id=self.settings.default_tts_model,
            )
            total_latency_ms += latency_ms
            audios = payload.get("audios") or []
            if not audios:
                raise ProviderError("TTS provider returned no audio output.", retryable=False)
            wav_parts.append(base64.b64decode(audios[0]))

        audio_bytes = _concat_wav_bytes(wav_parts)
        estimated_sec = max(2, round(len(text.split()) / 2.3))
        return TtsResult(
            audio_bytes=audio_bytes,
            content_type="audio/wav",
            duration_sec=estimated_sec,
            model_id=self.settings.default_tts_model,
            latency_ms=total_latency_ms,
        )
