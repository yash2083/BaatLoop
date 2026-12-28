"""Transparent Family Connection Score dashboard endpoint."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthUser, get_current_user
from app.db.session import get_db
from app.services.access import require_circle_member
from app.services.connection_score import compute_weekly_connection_score

router = APIRouter(prefix="/connection", tags=["connection-score"])


@router.get("/score")
async def get_connection_score(
    circle_id: str = Query(alias="circleId"),
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    await require_circle_member(db, circle_id, user.id)
    return await compute_weekly_connection_score(db, circle_id)
