"""LiveKit WebRTC SFU token generator (RFC-compliant HS256 JWT; server-side only)."""

import time
from dataclasses import dataclass

import jwt

from app.core.config import Settings, get_settings


@dataclass(frozen=True)
class LiveKitCapabilities:
    configured: bool
    url: str | None
    missing: list[str]


def get_livekit_capabilities(settings: Settings | None = None) -> LiveKitCapabilities:
    cfg = settings or get_settings()
    missing: list[str] = []
    if not cfg.livekit_url.strip():
        missing.append("LIVEKIT_URL")
    if not cfg.livekit_api_key.strip():
        missing.append("LIVEKIT_API_KEY")
    if not cfg.livekit_api_secret.strip():
        missing.append("LIVEKIT_API_SECRET")
    return LiveKitCapabilities(
        configured=len(missing) == 0,
        url=cfg.livekit_url.strip() or None if len(missing) == 0 else None,
        missing=missing,
    )


def mint_room_token(
    *,
    room_name: str,
    identity: str,
    display_name: str,
    can_publish: bool = True,
    can_subscribe: bool = True,
    settings: Settings | None = None,
) -> tuple[str, str, int]:
    """Mint a short-lived LiveKit AccessToken JWT using pyjwt.

    Returns (token, livekit_url, expires_at_unix).
    """
    cfg = settings or get_settings()
    caps = get_livekit_capabilities(cfg)
    if not caps.configured or not caps.url:
        raise RuntimeError("LiveKit credentials are not configured.")

    now = int(time.time())
    exp = now + max(60, min(cfg.livekit_token_ttl_seconds, 14400))
    claims = {
        "iss": cfg.livekit_api_key.strip(),
        "sub": identity,
        "nbf": now - 5,
        "exp": exp,
        "name": display_name or "Family member",
        "video": {
            "roomJoin": True,
            "room": room_name,
            "canPublish": can_publish,
            "canSubscribe": can_subscribe,
            "canPublishData": True,
        },
    }
    token = jwt.encode(claims, cfg.livekit_api_secret.strip(), algorithm="HS256")
    return token, caps.url, exp
