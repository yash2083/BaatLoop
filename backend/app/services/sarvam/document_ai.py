from dataclasses import dataclass

from app.core.config import Settings, get_settings
from app.services.sarvam.client import SarvamClient


@dataclass(frozen=True)
class DocumentParseResult:
    parsed_text: str
    extracted: dict[str, str]
    model_id: str
    latency_ms: int


class DocumentAIService:
    """Adapter for Sarvam Vision / Document AI parsing & field extraction."""

    def __init__(self, client: SarvamClient | None = None, settings: Settings | None = None):
        self.settings = settings or get_settings()
        self.client = client or SarvamClient(self.settings)

    async def parse_document(
        self,
        file_bytes: bytes,
        *,
        filename: str,
        content_type: str,
    ) -> DocumentParseResult:
        url = f"{self.settings.sarvam_base_url.rstrip('/')}/doc-digitization/job/v1"
        payload, latency_ms = await self.client.request_json(
            "POST",
            url,
            files={"file": (filename, file_bytes, content_type)},
            data={"model": self.settings.default_document_model},
            action="document_parse",
            model_id=self.settings.default_document_model,
        )
        parsed_text = str(payload.get("parsed_text") or payload.get("text") or "").strip()
        raw_fields = payload.get("extracted") if isinstance(payload.get("extracted"), dict) else {}
        extracted = {
            "eventName": str(raw_fields.get("eventName") or raw_fields.get("event_name") or ""),
            "date": str(raw_fields.get("date") or ""),
            "time": str(raw_fields.get("time") or ""),
            "location": str(raw_fields.get("location") or ""),
        }
        return DocumentParseResult(
            parsed_text=parsed_text,
            extracted=extracted,
            model_id=self.settings.default_document_model,
            latency_ms=latency_ms,
        )
