import json
from dataclasses import dataclass
from typing import Any

from app.core.config import Settings, get_settings
from app.core.errors import ProviderError
from app.services.sarvam.client import SarvamClient
from app.services.sarvam.models import get_model_spec


def strip_json_fence(text: str) -> str:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        lines = cleaned.splitlines()
        if len(lines) >= 2 and lines[-1].strip() == "```":
            cleaned = "\n".join(lines[1:-1]).strip()
    if not cleaned.startswith("{") and not cleaned.startswith("["):
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start != -1 and end > start:
            cleaned = cleaned[start : end + 1].strip()
    return cleaned


@dataclass(frozen=True)
class ChatResult:
    text: str
    model_id: str
    input_tokens: int
    output_tokens: int
    latency_ms: int


@dataclass(frozen=True)
class ToolCallItem:
    id: str
    name: str
    arguments: dict[str, Any]


@dataclass(frozen=True)
class ChatToolResult:
    text: str
    tool_calls: list[ToolCallItem]
    model_id: str
    input_tokens: int
    output_tokens: int
    latency_ms: int


class ChatModelProvider:
    """OpenAI-compatible Token Factory /v2 chat adapter (Sarvam 105B and peer models)."""

    def __init__(self, client: SarvamClient | None = None, settings: Settings | None = None):
        self.settings = settings or get_settings()
        self.client = client or SarvamClient(self.settings)

    async def generate(
        self,
        *,
        model_id: str | None = None,
        messages: list[dict[str, str]],
        response_schema: dict[str, Any] | None = None,
        max_tokens: int = 350,
    ) -> ChatResult:
        chosen = model_id or self.settings.default_chat_model
        spec = get_model_spec(chosen)
        if spec is not None and spec.type != "chat":
            raise ProviderError(
                message=f"Model {chosen} is a {spec.type} model, not a chat model.",
                status_code=400,
                code="incompatible_model_type",
                retryable=False,
            )
        if spec is not None and spec.tier == "provisioned" and not self.settings.enable_provisioned_models:
            raise ProviderError(
                message=f"Model {chosen} requires provisioned throughput access and is disabled.",
                status_code=403,
                code="model_unavailable",
                retryable=False,
            )

        reasoning_models = {
            "sarvam-105b",
            "glm5.3",
            "deepseekv4.1-flash-1017-interactive",
            "qwen38-27b",
        }
        effective_max_tokens = max(max_tokens, 3000) if chosen in reasoning_models else max_tokens
        body: dict[str, Any] = {
            "model": chosen,
            "messages": messages,
            "max_tokens": effective_max_tokens,
            "temperature": 0.4,
        }
        if response_schema is not None:
            body["response_format"] = {"type": "json_schema", "json_schema": response_schema}

        url = f"{self.settings.sarvam_v2_base_url.rstrip('/')}/chat/completions"
        payload, latency_ms = await self.client.request_json(
            "POST",
            url,
            json_body=body,
            action="chat_generate",
            model_id=chosen,
        )
        choices = payload.get("choices") or []
        content = ""
        if choices:
            msg = choices[0].get("message", {}) or {}
            content = str(msg.get("content") or "").strip()
        usage = payload.get("usage") or {}
        return ChatResult(
            text=content,
            model_id=chosen,
            input_tokens=int(usage.get("prompt_tokens") or 0),
            output_tokens=int(usage.get("completion_tokens") or 0),
            latency_ms=latency_ms,
        )

    async def generate_with_tools(
        self,
        *,
        model_id: str | None = None,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
        max_tokens: int = 700,
    ) -> ChatToolResult:
        """Native OpenAI-compatible function calling on Sarvam Token Factory /v2."""
        chosen = model_id or self.settings.interactive_chat_model
        body: dict[str, Any] = {
            "model": chosen,
            "messages": messages,
            "tools": tools,
            "max_tokens": max_tokens,
            "temperature": 0.2,
        }
        url = f"{self.settings.sarvam_v2_base_url.rstrip('/')}/chat/completions"
        payload, latency_ms = await self.client.request_json(
            "POST",
            url,
            json_body=body,
            action="chat_tools",
            model_id=chosen,
        )
        choices = payload.get("choices") or []
        content = ""
        parsed_calls: list[ToolCallItem] = []
        if choices:
            msg = choices[0].get("message", {}) or {}
            content = str(msg.get("content") or "").strip()
            for tc in msg.get("tool_calls") or []:
                fn = tc.get("function") or {}
                raw_args = fn.get("arguments") or "{}"
                try:
                    args = json.loads(raw_args) if isinstance(raw_args, str) else dict(raw_args)
                except json.JSONDecodeError:
                    args = {}
                if not isinstance(args, dict):
                    args = {}
                name = str(fn.get("name") or "").strip()
                if name:
                    parsed_calls.append(
                        ToolCallItem(id=str(tc.get("id") or name), name=name, arguments=args)
                    )
        usage = payload.get("usage") or {}
        return ChatToolResult(
            text=content,
            tool_calls=parsed_calls,
            model_id=chosen,
            input_tokens=int(usage.get("prompt_tokens") or 0),
            output_tokens=int(usage.get("completion_tokens") or 0),
            latency_ms=latency_ms,
        )

    async def suggest_replies(self, message_context: str, recipient_language: str) -> list[str]:
        # sarvam-105b-conversations answers directly without spending reasoning tokens,
        # keeping interactive reply drafts fast and low-credit.
        result = await self.generate(
            model_id="sarvam-105b-conversations",
            messages=[
                {
                    "role": "system",
                    "content": (
                        "You help families write warm, brief reply drafts. "
                        "Never infer emotions, mental health, or relationship quality. "
                        'Return ONLY valid JSON: {"suggestions": ["...", "...", "..."]} with 3 short replies.'
                    ),
                },
                {
                    "role": "user",
                    "content": f"Language: {recipient_language}\nMessage:\n{message_context[:800]}",
                },
            ],
            max_tokens=240,
        )
        try:
            parsed = json.loads(strip_json_fence(result.text))
            items = parsed.get("suggestions")
            if isinstance(items, list) and all(isinstance(x, str) for x in items):
                return [s.strip() for s in items if s.strip()][:3]
        except json.JSONDecodeError:
            pass
        lines = [line.strip("- •\t ") for line in result.text.splitlines() if line.strip()]
        if lines:
            return lines[:3]
        raise ProviderError("Model returned an invalid suggestion payload.", retryable=False)
