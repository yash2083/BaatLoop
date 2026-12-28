from dataclasses import dataclass

from app.core.config import Settings, get_settings
from app.services.sarvam.client import SarvamClient

# Mayura supports 11 core languages (conversational/colloquial/code-mixed).
MAYURA_SUPPORTED_LANGUAGES = frozenset(
    {
        "en-IN",
        "hi-IN",
        "bn-IN",
        "gu-IN",
        "kn-IN",
        "ml-IN",
        "mr-IN",
        "od-IN",
        "pa-IN",
        "ta-IN",
        "te-IN",
    }
)


@dataclass(frozen=True)
class TranslationResult:
    translated_text: str
    model_id: str
    mode: str
    latency_ms: int


def select_translation_model(
    source_language: str,
    target_language: str,
    style: str,
    settings: Settings,
) -> tuple[str, str]:
    """Use sarvam-translate:v1 as default for accurate, hallucination-free Indic<->English translation.

    Mayura (modern-colloquial) is used only when explicitly requested via style == "codemix".
    """
    both_mayura = (
        source_language in MAYURA_SUPPORTED_LANGUAGES and target_language in MAYURA_SUPPORTED_LANGUAGES
    )
    if style == "codemix" and both_mayura:
        return settings.default_translation_model, "modern-colloquial"
    return settings.default_formal_translation_model, "formal"


class TranslationService:
    """Adapter routing between Mayura (conversational) and Sarvam-Translate (formal / 22 languages)."""

    def __init__(self, client: SarvamClient | None = None, settings: Settings | None = None):
        self.settings = settings or get_settings()
        self.client = client or SarvamClient(self.settings)

    async def translate(
        self,
        text: str,
        *,
        source_language: str,
        target_language: str,
        style: str = "natural",
    ) -> TranslationResult:
        if source_language == target_language:
            return TranslationResult(
                translated_text=text,
                model_id="passthrough",
                mode="identity",
                latency_ms=0,
            )

        model_id, mode = select_translation_model(source_language, target_language, style, self.settings)
        url = f"{self.settings.sarvam_base_url.rstrip('/')}/translate"
        payload, latency_ms = await self.client.request_json(
            "POST",
            url,
            json_body={
                "input": text,
                "source_language_code": source_language,
                "target_language_code": target_language,
                "model": model_id,
                "mode": mode,
            },
            action="translate",
            model_id=model_id,
        )
        translated = str(payload.get("translated_text") or "").strip()
        return TranslationResult(
            translated_text=translated,
            model_id=model_id,
            mode=mode,
            latency_ms=latency_ms,
        )
