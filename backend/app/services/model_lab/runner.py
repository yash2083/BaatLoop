import json

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.errors import NotFoundError, ProviderError
from app.schemas.api import ModelRunResultOut
from app.services.sarvam.chat import ChatModelProvider
from app.services.sarvam.client import check_credit_reserve, record_job_run
from app.services.sarvam.decisions import DecisionService
from app.services.sarvam.embeddings import EmbeddingService, cosine_similarity
from app.services.sarvam.models import get_model_spec


async def run_model_evaluation(
    db: AsyncSession,
    *,
    model_id: str,
    test_case_id: str,
    synthetic_input: str,
    user_id: str,
    settings: Settings | None = None,
    chat_provider: ChatModelProvider | None = None,
    decision_service: DecisionService | None = None,
    embedding_service: EmbeddingService | None = None,
) -> ModelRunResultOut:
    cfg = settings or get_settings()
    spec = get_model_spec(model_id)
    if spec is None:
        raise NotFoundError(f"Unknown model: {model_id}")
    if spec.tier == "provisioned" and not cfg.enable_provisioned_models:
        raise ProviderError(
            message=f"Model {model_id} requires provisioned throughput access and is not enabled.",
            status_code=403,
            code="model_unavailable",
            retryable=False,
        )

    await check_credit_reserve(db, cfg)

    if spec.type == "chat":
        provider = chat_provider or ChatModelProvider(settings=cfg)
        res = await provider.generate(
            model_id=model_id,
            messages=[
                {
                    "role": "system",
                    "content": (
                        "You are running a synthetic evaluation for BaatLoop. "
                        "Keep responses brief and warm. "
                        "Always reply in the same language as the input message unless another language is explicitly requested."
                    ),
                },
                {"role": "user", "content": synthetic_input},
            ],
            max_tokens=300,
        )
        await record_job_run(
            db,
            job_type=f"model_lab:{test_case_id}",
            model_id=model_id,
            status="ok",
            user_id=user_id,
            input_tokens=res.input_tokens,
            output_tokens=res.output_tokens,
            latency_ms=res.latency_ms,
            estimated_credits=0.4,
        )
        await db.commit()
        return ModelRunResultOut(
            model_id=model_id,
            latency_ms=res.latency_ms,
            input_tokens=res.input_tokens,
            output_tokens=res.output_tokens,
            output=res.text,
        )

    if spec.type == "decision":
        svc = decision_service or DecisionService(settings=cfg)
        res = await svc.score_choices(
            text=synthetic_input,
            choices=["safe", "needs_review"],
            criteria="Check whether a synthetic family prompt is warm and free of sensitive judgements.",
            model_id=model_id,
        )
        output = json.dumps({"label": res.label, "scores": res.scores}, indent=2)
        await record_job_run(
            db,
            job_type=f"model_lab:{test_case_id}",
            model_id=model_id,
            status="ok",
            user_id=user_id,
            latency_ms=res.latency_ms,
            estimated_credits=0.15,
        )
        await db.commit()
        return ModelRunResultOut(
            model_id=model_id,
            latency_ms=res.latency_ms,
            input_tokens=max(1, len(synthetic_input) // 4),
            output_tokens=max(1, len(output) // 4),
            output=output,
        )

    svc_emb = embedding_service or EmbeddingService(settings=cfg)
    parts = [p.strip() for p in synthetic_input.split("---", 1)]
    texts = parts if len(parts) == 2 and all(parts) else [synthetic_input, synthetic_input]
    res_emb = await svc_emb.embed(texts, model_id=model_id)
    sim = cosine_similarity(res_emb.vectors[0], res_emb.vectors[1]) if len(res_emb.vectors) >= 2 else 0.0
    dims = len(res_emb.vectors[0]) if res_emb.vectors else 0
    output = json.dumps({"dimensions": dims, "cosine_similarity": round(sim, 4)}, indent=2)
    await record_job_run(
        db,
        job_type=f"model_lab:{test_case_id}",
        model_id=model_id,
        status="ok",
        user_id=user_id,
        latency_ms=res_emb.latency_ms,
        estimated_credits=0.1,
    )
    await db.commit()
    return ModelRunResultOut(
        model_id=model_id,
        latency_ms=res_emb.latency_ms,
        input_tokens=max(1, len(synthetic_input) // 4),
        output_tokens=max(1, len(output) // 4),
        output=output,
    )
