import asyncio
import io
import json
import xml.etree.ElementTree as ET
import zipfile
from dataclasses import dataclass

from app.core.config import Settings, get_settings
from app.core.errors import ProviderError
from app.services.sarvam.chat import ChatModelProvider, strip_json_fence
from app.services.sarvam.client import SarvamClient


@dataclass(frozen=True)
class ParsedPage:
    page_number: int
    text: str


@dataclass(frozen=True)
class DocumentParseResult:
    parsed_text: str
    extracted: dict[str, str]
    model_id: str
    latency_ms: int
    pages: list[ParsedPage] | None = None


def _extract_pages(payload: dict[str, object]) -> list[ParsedPage]:
    documents = payload.get("documents")
    if not isinstance(documents, list):
        direct = str(payload.get("parsed_text") or payload.get("text") or "").strip()
        return [ParsedPage(page_number=1, text=direct)] if direct else []

    pages_out: list[ParsedPage] = []
    running_page = 0
    for doc in documents:
        if not isinstance(doc, dict):
            continue
        pages = doc.get("pages")
        if not isinstance(pages, list):
            continue
        for page in pages:
            if not isinstance(page, dict):
                continue
            running_page += 1
            page_num = int(page.get("page_num") or page.get("page_number") or running_page)
            blocks = page.get("blocks")
            if not isinstance(blocks, list):
                continue
            ordered = sorted(
                (b for b in blocks if isinstance(b, dict)),
                key=lambda b: int(b.get("reading_order") or 0),
            )
            text = "\n\n".join(str(b.get("text") or "").strip() for b in ordered if str(b.get("text") or "").strip())
            if text:
                pages_out.append(ParsedPage(page_number=page_num, text=text))
    return pages_out


def _extract_blocks_text(payload: dict[str, object]) -> str:
    pages = _extract_pages(payload)
    if pages:
        return "\n\n".join(p.text for p in pages).strip()
    return str(payload.get("parsed_text") or payload.get("text") or "").strip()


class DocumentAIService:
    """Adapter for Sarvam Document AI (/doc-ai/v1/job/parse) + field extraction."""

    def __init__(
        self,
        client: SarvamClient | None = None,
        settings: Settings | None = None,
        chat: ChatModelProvider | None = None,
    ):
        self.settings = settings or get_settings()
        self.client = client or SarvamClient(self.settings)
        self.chat = chat

    async def extract_fields(self, parsed_text: str) -> dict[str, str]:
        empty = {"eventName": "", "date": "", "time": "", "location": ""}
        if not parsed_text.strip():
            return empty
        provider = self.chat or ChatModelProvider(client=self.client, settings=self.settings)
        try:
            res = await provider.generate(
                model_id="sarvam-105b-conversations",
                messages=[
                    {
                        "role": "system",
                        "content": (
                            "Extract event or notice details from this family document text. "
                            "Leave any field empty string if not explicitly present. Do not guess. "
                            'Return ONLY JSON: {"eventName": "", "date": "", "time": "", "location": ""}.'
                        ),
                    },
                    {"role": "user", "content": parsed_text[:2000]},
                ],
                max_tokens=200,
            )
            raw = json.loads(strip_json_fence(res.text))
            if isinstance(raw, dict):
                return {
                    "eventName": str(raw.get("eventName") or "").strip(),
                    "date": str(raw.get("date") or "").strip(),
                    "time": str(raw.get("time") or "").strip(),
                    "location": str(raw.get("location") or "").strip(),
                }
        except (ProviderError, json.JSONDecodeError, ValueError):
            pass
        return empty

    async def parse_document(
        self,
        file_bytes: bytes,
        *,
        filename: str,
        content_type: str,
        language_code: str = "en-IN",
    ) -> DocumentParseResult:
        # Plain text files don't need OCR — decode directly and run field extraction.
        if content_type.startswith("text/"):
            parsed_text = file_bytes.decode("utf-8", errors="replace").strip()
            extracted = await self.extract_fields(parsed_text)
            return DocumentParseResult(
                parsed_text=parsed_text,
                extracted=extracted,
                model_id="sarvam-105b-conversations",
                latency_ms=0,
                pages=[ParsedPage(page_number=1, text=parsed_text)] if parsed_text else [],
            )

        # Extract text directly from .docx archives using stdlib zipfile + XML parser.
        if (
            content_type == "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            or filename.lower().endswith(".docx")
        ):
            try:
                with zipfile.ZipFile(io.BytesIO(file_bytes)) as zf:
                    xml_bytes = zf.read("word/document.xml")
                root = ET.fromstring(xml_bytes)
                ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
                paras: list[str] = []
                for p in root.findall(".//w:p", ns):
                    text = "".join(t.text or "" for t in p.findall(".//w:t", ns)).strip()
                    if text:
                        paras.append(text)
                parsed_text = "\n\n".join(paras).strip()
            except (zipfile.BadZipFile, KeyError, ET.ParseError) as exc:
                raise ProviderError("Could not read this Word document (.docx). Try exporting it as PDF or TXT.", retryable=False) from exc
            if not parsed_text:
                raise ProviderError("This Word document does not contain readable text.", retryable=False)
            extracted = await self.extract_fields(parsed_text)
            return DocumentParseResult(
                parsed_text=parsed_text,
                extracted=extracted,
                model_id="docx-parser",
                latency_ms=0,
                pages=[ParsedPage(page_number=1, text=parsed_text)],
            )

        if content_type == "application/msword" or filename.lower().endswith(".doc"):
            raise ProviderError("Legacy .doc files are not supported yet. Please save as .docx or PDF.", retryable=False)

        base = self.settings.sarvam_base_url.rstrip("/")
        submit_url = f"{base}/doc-ai/v1/job/parse"
        submit_payload, total_ms = await self.client.request_json(
            "POST",
            submit_url,
            files={"file": (filename, file_bytes, content_type)},
            data={"language": language_code, "output_format": "md"},
            action="document_parse_submit",
            model_id=self.settings.default_document_model,
        )

        # Support synchronous mock payloads that already contain parsed text.
        direct_text = _extract_blocks_text(submit_payload)
        if direct_text or isinstance(submit_payload.get("extracted"), dict):
            raw_fields = submit_payload.get("extracted") if isinstance(submit_payload.get("extracted"), dict) else {}
            extracted = {
                "eventName": str(raw_fields.get("eventName") or raw_fields.get("event_name") or ""),
                "date": str(raw_fields.get("date") or ""),
                "time": str(raw_fields.get("time") or ""),
                "location": str(raw_fields.get("location") or ""),
            }
            if direct_text and not any(extracted.values()):
                extracted = await self.extract_fields(direct_text)
            return DocumentParseResult(
                parsed_text=direct_text,
                extracted=extracted,
                model_id=self.settings.default_document_model,
                latency_ms=total_ms,
                pages=_extract_pages(submit_payload),
            )

        job_id = str(submit_payload.get("job_id") or "").strip()
        if not job_id:
            raise ProviderError("Document AI did not return a job_id.", retryable=False)

        status = str(submit_payload.get("status") or "pending")
        terminal = {"completed", "partially_completed", "failed", "rejected"}
        for _ in range(25):
            if status in terminal:
                break
            await asyncio.sleep(1.5)
            st_payload, st_ms = await self.client.request_json(
                "GET",
                f"{base}/doc-ai/v1/job/{job_id}/status",
                action="document_parse_status",
                model_id=self.settings.default_document_model,
            )
            total_ms += st_ms
            status = str(st_payload.get("status") or "")

        if status not in ("completed", "partially_completed"):
            raise ProviderError(
                f"Document AI job ended with status '{status or 'timeout'}'.",
                retryable=status not in ("failed", "rejected"),
            )

        res_payload, res_ms = await self.client.request_json(
            "GET",
            f"{base}/doc-ai/v1/job/{job_id}/results",
            action="document_parse_results",
            model_id=self.settings.default_document_model,
        )
        total_ms += res_ms
        parsed_pages = _extract_pages(res_payload)
        parsed_text = "\n\n".join(p.text for p in parsed_pages).strip() or _extract_blocks_text(res_payload)
        extracted = await self.extract_fields(parsed_text)
        return DocumentParseResult(
            parsed_text=parsed_text,
            extracted=extracted,
            model_id=self.settings.default_document_model,
            latency_ms=total_ms,
            pages=parsed_pages,
        )
