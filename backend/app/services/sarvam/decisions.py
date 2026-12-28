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
    """Adapter for Sarvam System One / Decisions API (sarvam-prism & clef on /v2/systemone)."""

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
        if not choices:
            raise ProviderError("At least one choice is required for decision scoring.", status_code=400, retryable=False)

        # Map arbitrary choice strings to stable keys so /v2/systemone accepts any text cleanly.
        key_to_choice = {f"opt_{i}": c for i, c in enumerate(choices)}
        criteria_map = {k: v for k, v in key_to_choice.items()}

        url = f"{self.settings.sarvam_v2_base_url.rstrip('/')}/systemone"
        payload, latency_ms = await self.client.request_json(
            "POST",
            url,
            json_body={
                "model": chosen,
                "state": text[:2000],
                "questions": {
                    "decision": {
                        "type": "choice",
                        "instructions": criteria,
                        "criteria": criteria_map,
                    }
                },
            },
            action="decision_score",
            model_id=chosen,
        )

        # Parse /v2/systemone response shape across known variants.
        answers = payload.get("answers") or payload.get("results") or payload.get("outputs") or {}
        dec = answers.get("decision") if isinstance(answers, dict) else {}
        if not isinstance(dec, dict):
            dec = {}

        raw_probs = dec.get("probabilities") or dec.get("scores") or {}
        scores: dict[str, float] = {}
        if isinstance(raw_probs, dict):
            for k, v in raw_probs.items():
                label = key_to_choice.get(str(k), str(k))
                try:
                    scores[label] = float(v)
                except (TypeError, ValueError):
                    pass

        raw_best = dec.get("choice") or dec.get("value") or dec.get("label") or dec.get("answer")
        if raw_best is not None and str(raw_best) in key_to_choice:
            best = key_to_choice[str(raw_best)]
        elif raw_best is not None and str(raw_best) in choices:
            best = str(raw_best)
        elif scores:
            best = max(scores, key=lambda k: scores[k])
        else:
            best = choices[0]

        return DecisionResult(label=best, scores=scores, model_id=chosen, latency_ms=latency_ms)
