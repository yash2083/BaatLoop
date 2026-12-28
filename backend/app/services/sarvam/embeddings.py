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
        if not texts:
            return EmbeddingResult(vectors=[], model_id=model_id or self.settings.default_embedding_model, latency_ms=0)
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

    async def embed_documents(
        self,
        chunks: list[str],
        *,
        titles: list[str | None] | None = None,
        model_id: str | None = None,
    ) -> EmbeddingResult:
        """Index chunks with EmbeddingGemma 2's required document task prefix."""
        if not chunks:
            return EmbeddingResult(vectors=[], model_id=model_id or self.settings.default_embedding_model, latency_ms=0)
        prefixed: list[str] = []
        for idx, chunk in enumerate(chunks):
            title = (titles[idx] if titles and idx < len(titles) and titles[idx] else "none").strip() or "none"
            prefixed.append(f"title: {title} | text: {chunk.strip()}")
        # Batch requests cleanly to stay within payload limits.
        all_vectors: list[list[float]] = []
        total_ms = 0
        chosen = model_id or self.settings.default_embedding_model
        for start in range(0, len(prefixed), 16):
            res = await self.embed(prefixed[start : start + 16], model_id=chosen)
            all_vectors.extend(res.vectors)
            total_ms += res.latency_ms
        return EmbeddingResult(vectors=all_vectors, model_id=chosen, latency_ms=total_ms)

    async def embed_query(self, query: str, *, model_id: str | None = None) -> EmbeddingResult:
        """Embed a user search query with EmbeddingGemma 2's required retrieval prefix."""
        prefixed = f"task: search result | query: {query.strip()}"
        return await self.embed([prefixed], model_id=model_id)
