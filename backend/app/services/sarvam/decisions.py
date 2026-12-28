from dataclasses import dataclass

from app.core.config import Settings, get_settings
from app.core.errors import ProviderError
from app.services.sarvam.client import SarvamClient
from app.services.sarvam.models import get_model_spec


@dataclass(frozen=True)
class DecisionResult:
    label: str
    scores: dict[str, float]
    model_id: str
    latency_ms: int


class DecisionService:
    """Adapter for bounded decision/scoring models (Sarvam Prism & Clef — not prose generation)."""

    def __init__(self, client: SarvamClient | None = None, settings: Settings | None = None):
        self.settings = settings or get_settings()
        self.client = client or SarvamClient(self.settings)

    async def score_choices(
        self,
        *,
        text: str,
        choices: list[str],
        criteria: str,
        model_id: str | None = None,
    ) -> DecisionResult:
        chosen = model_id or self.settings.default_decision_model
        spec = get_model_spec(chosen)
        if spec is not None and spec.type != "decision":
            raise ProviderError(
                message=f"Model {chosen} is not a decision model.",
                status_code=400,
                code="incompatible_model_type",
                retryable=False,
            )
        url = f"{self.settings.sarvam_v2_base_url.rstrip('/')}/decisions"
        payload, latency_ms = await self.client.request_json(
            "POST",
            url,
            json_body={
                "model": chosen,
                "input": text[:1500],
                "criteria": criteria,
                "choices": choices,
            },
            action="decision_score",
            model_id=chosen,
        )
        scores_raw = payload.get("scores") or {}
        scores = {str(k): float(v) for k, v in scores_raw.items()}
        best = str(payload.get("label") or (max(scores, key=scores.get) if scores else choices[0]))
        return DecisionResult(label=best, scores=scores, model_id=chosen, latency_ms=latency_ms)
