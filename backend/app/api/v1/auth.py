import re
import time
from collections import defaultdict, deque

import httpx
from fastapi import APIRouter, Depends, Request
from pydantic import Field

from app.core.auth import AuthUser, get_current_user
from app.core.config import Settings, get_settings
from app.core.errors import AppError, ValidationAppError
from app.schemas.api import CamelModel

router = APIRouter(prefix="/auth", tags=["auth"])

_EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
_SIGNUP_WINDOW_SEC = 600.0
_SIGNUP_MAX_PER_WINDOW = 10
_signup_hits: dict[str, deque[float]] = defaultdict(deque)


class InstantSignupIn(CamelModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=8, max_length=128)


def _check_signup_rate_limit(request: Request) -> None:
    settings = get_settings()
    if settings.is_production:
        fwd = request.headers.get("x-forwarded-for", "")
        # In production behind Render's edge proxy, trust the rightmost appended IP.
        parts = [p.strip() for p in fwd.split(",") if p.strip()]
        client_ip = parts[-1] if parts else (request.client.host if request.client else "unknown")
    else:
        client_ip = request.client.host if request.client else "unknown"
    now = time.monotonic()
    bucket = _signup_hits[client_ip]
    while bucket and (now - bucket[0]) > _SIGNUP_WINDOW_SEC:
        bucket.popleft()
    if len(bucket) >= _SIGNUP_MAX_PER_WINDOW:
        raise AppError(429, "rate_limited", "Too many sign-up attempts. Please wait a few minutes and try again.")
    bucket.append(now)


@router.post("/session/verify")
async def verify_session(user: AuthUser = Depends(get_current_user)) -> dict[str, object]:
    return {
        "valid": True,
        "userId": user.id,
        "email": user.email,
        "displayName": user.display_name,
        "isDeveloper": user.is_developer,
    }


@router.post("/signup", status_code=201)
async def instant_signup(
    body: InstantSignupIn,
    request: Request,
    settings: Settings = Depends(get_settings),
) -> dict[str, object]:
    """Create a pre-confirmed Supabase Auth user server-side (avoids 2/hr built-in SMTP cap)."""
    _check_signup_rate_limit(request)

    clean_email = body.email.strip().lower()
    if not _EMAIL_RE.match(clean_email):
        raise ValidationAppError("Enter a valid email address.")

    supabase_url = settings.supabase_url.strip().rstrip("/")
    service_key = settings.supabase_service_role_key.strip()
    if not supabase_url or not service_key:
        raise AppError(503, "auth_not_configured", "Instant sign-up is not configured on this server.")

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                f"{supabase_url}/auth/v1/admin/users",
                headers={
                    "apikey": service_key,
                    "Authorization": f"Bearer {service_key}",
                    "Content-Type": "application/json",
                },
                json={
                    "email": clean_email,
                    "password": body.password,
                    "email_confirm": True,
                },
            )
    except httpx.HTTPError as exc:
        raise AppError(502, "signup_failed", "Could not reach the authentication service. Please try again.") from exc

    if resp.status_code in (200, 201):
        return {"created": True, "email": clean_email}

    detail = ""
    try:
        payload = resp.json()
        detail = f"{payload.get('error_code', '')} {payload.get('msg', '')} {payload.get('message', '')}".lower()
    except ValueError:
        detail = ""

    if resp.status_code in (409, 422) and (
        "already" in detail or "email_exists" in detail or "duplicate" in detail
    ):
        raise AppError(409, "email_exists", "An account with this email already exists. Switch to Sign in.")

    raise AppError(502, "signup_failed", "Could not create your account right now. Please try again.")
