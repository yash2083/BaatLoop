from dataclasses import dataclass
from datetime import timedelta, timezone
from typing import Annotated

import jwt
from fastapi import Depends, Header
from jwt import PyJWKClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.errors import UnauthorizedError
from app.db.base import utcnow
from app.db.session import get_db
from app.models.entities import FamilyMember, Profile, UserSettings
from app.services.sarvam.client import ai_actor_user_var

_jwks_client_cache: dict[str, PyJWKClient] = {}
_LAST_ACTIVE_THROTTLE = timedelta(seconds=60)


@dataclass(frozen=True)
class AuthUser:
    id: str
    email: str
    display_name: str
    is_developer: bool = False


def _get_jwks_client(supabase_url: str) -> PyJWKClient:
    jwks_url = f"{supabase_url.rstrip('/')}/auth/v1/.well-known/jwks.json"
    if jwks_url not in _jwks_client_cache:
        _jwks_client_cache[jwks_url] = PyJWKClient(jwks_url)
    return _jwks_client_cache[jwks_url]


def verify_access_token(token: str, settings: Settings) -> AuthUser:
    """Verify a Supabase JWT (JWKS or HS256 secret), or a dev token when ALLOW_DEV_AUTH=true."""
    if not token:
        raise UnauthorizedError("Missing access token.")

    if settings.dev_auth_enabled and token.startswith("dev:"):
        parts = token.split(":", 2)
        if len(parts) < 2 or not parts[1].strip():
            raise UnauthorizedError("Invalid dev token format.")
        user_id = parts[1].strip()
        email = parts[2].strip() if len(parts) > 2 and parts[2].strip() else f"{user_id}@local.test"
        name = email.split("@")[0].replace(".", " ").replace("_", " ").title()
        return AuthUser(id=user_id, email=email, display_name=name, is_developer=False)

    decode_kwargs: dict[str, object] = {
        "audience": settings.supabase_jwt_audience,
        "options": {"verify_aud": bool(settings.supabase_jwt_audience)},
    }

    try:
        if settings.supabase_jwt_secret:
            payload = jwt.decode(
                token,
                settings.supabase_jwt_secret,
                algorithms=["HS256"],
                **decode_kwargs,
            )
        elif settings.supabase_url:
            header = jwt.get_unverified_header(token)
            alg = header.get("alg", "RS256")
            if alg == "HS256":
                raise UnauthorizedError("SUPABASE_JWT_SECRET is required to verify HS256 tokens.")
            key = _get_jwks_client(settings.supabase_url).get_signing_key_from_jwt(token).key
            payload = jwt.decode(token, key, algorithms=[alg], **decode_kwargs)
        elif settings.dev_auth_enabled:
            payload = jwt.decode(
                token,
                settings.dev_jwt_secret,
                algorithms=["HS256"],
                options={"verify_aud": False},
            )
        else:
            raise UnauthorizedError("Authentication provider is not configured.")
    except UnauthorizedError:
        raise
    except jwt.PyJWTError as exc:
        raise UnauthorizedError("Invalid or expired session token.") from exc

    sub = payload.get("sub")
    if not isinstance(sub, str) or not sub:
        raise UnauthorizedError("Token is missing subject claim.")

    # Never use user_metadata for authorization — only app_metadata (server-managed).
    app_meta = payload.get("app_metadata") if isinstance(payload.get("app_metadata"), dict) else {}
    is_dev = bool(app_meta.get("role") == "developer" or app_meta.get("is_developer") is True)
    email = str(payload.get("email") or "")
    fallback_name = email.split("@")[0].replace(".", " ").title() if email else "Family member"
    return AuthUser(id=sub, email=email, display_name=fallback_name, is_developer=is_dev)


async def get_current_user(
    authorization: Annotated[str | None, Header()] = None,
    settings: Settings = Depends(get_settings),
    db: AsyncSession = Depends(get_db),
) -> AuthUser:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise UnauthorizedError("Missing Bearer token.")
    raw_token = authorization.split(" ", 1)[1].strip()
    user = verify_access_token(raw_token, settings)

    # Ensure a profile + default settings row exist for authenticated users.
    existing = await db.get(Profile, user.id)
    if existing is None:
        existing = Profile(
            id=user.id,
            display_name=user.display_name,
            interface_language="en-IN",
            preferred_spoken_language="en-IN",
            is_developer=user.is_developer,
        )
        db.add(existing)
        db.add(UserSettings(user_id=user.id))
        await db.commit()
        await db.refresh(existing)
    else:
        # Refresh last_active_at on active memberships at most once per minute.
        cutoff = utcnow() - _LAST_ACTIVE_THROTTLE
        res = await db.execute(
            update(FamilyMember)
            .where(
                FamilyMember.user_id == existing.id,
                FamilyMember.status == "active",
                FamilyMember.last_active_at < cutoff,
            )
            .values(last_active_at=utcnow().replace(tzinfo=timezone.utc))
        )
        if res.rowcount and res.rowcount > 0:
            await db.commit()

    ai_actor_user_var.set(existing.id)
    return AuthUser(
        id=existing.id,
        email=user.email,
        display_name=existing.display_name or user.display_name,
        is_developer=bool(existing.is_developer or user.is_developer),
    )
