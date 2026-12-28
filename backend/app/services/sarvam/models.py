from dataclasses import dataclass
from typing import Literal

from app.core.config import Settings, get_settings

ModelType = Literal["chat", "decision", "embedding"]
AccessTier = Literal["serverless", "provisioned"]


@dataclass(frozen=True)
class ModelSpec:
    id: str
    name: str
    family: str
    type: ModelType
    tier: AccessTier
    description: str


MODEL_CATALOG: tuple[ModelSpec, ...] = (
    ModelSpec("sarvam-105b", "Sarvam 105B", "Sarvam", "chat", "serverless", "Primary conversation reasoning & prompt drafting."),
    ModelSpec("sarvam-105b-conversations", "Sarvam 105B Conversations", "Sarvam", "chat", "serverless", "Natural dialogue & voice-agent turns."),
    ModelSpec("glm5.3", "GLM-5.3", "GLM", "chat", "serverless", "Multi-step planning comparison."),
    ModelSpec("glm5.3-flash", "GLM-5.3 Flash", "GLM", "chat", "serverless", "Lightweight drafting & classification."),
    ModelSpec("gemma4", "Gemma 4 31B", "Gemma", "chat", "serverless", "Multimodal photo/invitation experiments."),
    ModelSpec("deepseekv4.1-flash-1017", "DeepSeek V4.1 Flash (1017)", "DeepSeek", "chat", "serverless", "Long-transcript summarization."),
    ModelSpec("deepseekv4.1-flash-1017-interactive", "DeepSeek V4.1 Flash (Interactive)", "DeepSeek", "chat", "serverless", "Low-latency interactive chat variant."),
    ModelSpec("deepseekv4.1-flash-1214", "DeepSeek V4.1 Flash (1214)", "DeepSeek", "chat", "serverless", "Newer long-context comparison."),
    ModelSpec("deepseekv4-pro", "DeepSeek V4 Pro", "DeepSeek", "chat", "provisioned", "Provisioned throughput long-context option."),
    ModelSpec("kimi-k3.1-pro", "Kimi K3.1 Pro", "Kimi", "chat", "provisioned", "Provisioned throughput multimodal option."),
    ModelSpec("qwen38-27b", "Qwen 3.8 27B", "Qwen", "chat", "serverless", "Tool-calling & multimodal comparison."),
    ModelSpec("sarvam-prism", "Sarvam Prism", "Sarvam", "decision", "serverless", "Bounded prompt scoring & selection."),
    ModelSpec("clef", "Clef", "Clef", "decision", "serverless", "Image-related scoring via Decisions API."),
    ModelSpec("embeddinggemma-2", "EmbeddingGemma 2", "Gemma", "embedding", "serverless", "Semantic retrieval over consented history."),
)

_BY_ID: dict[str, ModelSpec] = {m.id: m for m in MODEL_CATALOG}


def get_model_spec(model_id: str) -> ModelSpec | None:
    return _BY_ID.get(model_id)


def list_models_for_api(settings: Settings | None = None) -> list[dict[str, str]]:
    cfg = settings or get_settings()
    out: list[dict[str, str]] = []
    for spec in MODEL_CATALOG:
        is_enabled = spec.tier == "serverless" or cfg.enable_provisioned_models
        out.append(
            {
                "id": spec.id,
                "name": spec.name,
                "family": spec.family,
                "type": spec.type,
                "access": "enabled" if is_enabled else "not_enabled",
                "provider_status": "operational" if cfg.sarvam_configured else "degraded",
            }
        )
    return out
