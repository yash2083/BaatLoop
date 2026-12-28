import math
from dataclasses import dataclass

from app.core.config import Settings, get_settings
from app.services.sarvam.client import SarvamClient


@dataclass(frozen=True)
class EmbeddingResult:
    vectors: list[list[float]]
    model_id: str
    latency_ms: int


def cosine_similarity(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    return dot / (na * nb) if na and nb else 0.0


class EmbeddingService:
    """Adapter for EmbeddingGemma 2 vector embeddings."""

    def __init__(self, client: SarvamClient | None = None, settings: Settings | None = None):
        self.settings = settings or get_settings()
        self.client = client or SarvamClient(self.settings)

    async def embed(self, texts: list[str], model_id: str | None = None) -> EmbeddingResult:
        chosen = model_id or self.settings.default_embedding_model
        url = f"{self.settings.sarvam_v2_base_url.rstrip('/')}/embeddings"
        payload, latency_ms = await self.client.request_json(
            "POST",
            url,
            json_body={"model": chosen, "input": texts},
            action="embed",
            model_id=chosen,
        )
        data = payload.get("data") or []
        vectors = [[float(v) for v in item.get("embedding", [])] for item in data]
        return EmbeddingResult(vectors=vectors, model_id=chosen, latency_ms=latency_ms)
