from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthUser, get_current_user
from app.core.config import Settings, get_settings
from app.core.errors import ForbiddenError
from app.db.session import get_db
from app.models.entities import AiJobRun, FamilyMember
from app.schemas.api import ModelEvalRequestIn, ModelInfoOut, ModelRunResultOut
from app.services.model_lab.runner import run_model_evaluation
from app.services.sarvam.models import list_models_for_api

router = APIRouter(prefix="/dev", tags=["dev"])


async def require_developer_or_admin(
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AuthUser:
    if user.is_developer:
        return user
    admin_row = (
        await db.execute(
            select(FamilyMember).where(
                FamilyMember.user_id == user.id,
                FamilyMember.status == "active",
                FamilyMember.role.in_(("owner", "admin")),
            )
        )
    ).scalars().first()
    if admin_row is None:
        raise ForbiddenError("Developer or circle admin access is required for Model Lab.")
    return user


@router.get("/models", response_model=list[ModelInfoOut])
async def list_models(
    _user: AuthUser = Depends(require_developer_or_admin),
    settings: Settings = Depends(get_settings),
) -> list[ModelInfoOut]:
    return [ModelInfoOut(**m) for m in list_models_for_api(settings)]


@router.post("/model-evaluations", response_model=ModelRunResultOut)
async def evaluate_model(
    body: ModelEvalRequestIn,
    user: AuthUser = Depends(require_developer_or_admin),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ModelRunResultOut:
    return await run_model_evaluation(
        db,
        model_id=body.model_id,
        test_case_id=body.test_case_id,
        synthetic_input=body.input,
        user_id=user.id,
        settings=settings,
    )


@router.get("/usage")
async def get_usage_summary(
    _user: AuthUser = Depends(require_developer_or_admin),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, object]:
    ai_only = AiJobRun.job_type != "translation_flag"
    total_runs = int((await db.execute(select(func.count(AiJobRun.id)).where(ai_only))).scalar_one() or 0)
    spent = float((await db.execute(select(func.coalesce(func.sum(AiJobRun.estimated_credits), 0.0)).where(ai_only))).scalar_one() or 0.0)
    by_model_rows = (
        await db.execute(
            select(
                AiJobRun.model_id,
                func.count(AiJobRun.id),
                func.coalesce(func.sum(AiJobRun.estimated_credits), 0.0),
            )
            .where(ai_only)
            .group_by(AiJobRun.model_id)
        )
    ).all()
    return {
        "totalRuns": total_runs,
        "estimatedCreditsSpent": round(spent, 4),
        "creditBudget": settings.credit_budget,
        "creditRemainingEstimate": round(max(0.0, settings.credit_budget - spent), 4),
        "warningThreshold": settings.credit_warning_threshold,
        "reserveThreshold": settings.credit_reserve_threshold,
        "byModel": [
            {"modelId": model_id, "runs": int(cnt), "estimatedCredits": round(float(cred), 4)}
            for model_id, cnt, cred in by_model_rows
        ],
    }
