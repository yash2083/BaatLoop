import base64
import hashlib
import hmac
import json
import re
import secrets
import time
from pathlib import PurePosixPath

from app.core.config import get_settings

_SAFE_NAME_RE = re.compile(r"[^A-Za-z0-9._-]+")


def generate_invite_token() -> str:
    return secrets.token_urlsafe(24)


def hash_invite_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.strip().encode("utf-8")).hexdigest()


def sanitize_filename(filename: str) -> str:
    base = PurePosixPath(filename.replace("\\", "/")).name
    cleaned = _SAFE_NAME_RE.sub("_", base).strip("._")
    return (cleaned[:120] or "file")


def _sign(payload_b64: str) -> str:
    secret = get_settings().signing_secret.encode("utf-8")
    digest = hmac.new(secret, payload_b64.encode("ascii"), hashlib.sha256).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


def create_signed_media_token(storage_path: str, bucket: str, ttl_seconds: int | None = None) -> str:
    ttl = ttl_seconds if ttl_seconds is not None else get_settings().signed_url_ttl_seconds
    payload = {
        "p": storage_path,
        "b": bucket,
        "exp": int(time.time()) + ttl,
    }
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    payload_b64 = base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")
    return f"{payload_b64}.{_sign(payload_b64)}"


def verify_signed_media_token(token: str) -> tuple[str, str] | None:
    try:
        payload_b64, sig = token.split(".", 1)
    except ValueError:
        return None
    if not hmac.compare_digest(_sign(payload_b64), sig):
        return None
    padding = "=" * (-len(payload_b64) % 4)
    try:
        payload = json.loads(base64.urlsafe_b64decode(payload_b64 + padding).decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        return None
    if int(payload.get("exp", 0)) < int(time.time()):
        return None
    path = payload.get("p")
    bucket = payload.get("b")
    if not isinstance(path, str) or not isinstance(bucket, str):
        return None
    if ".." in path.split("/") or path.startswith("/"):
        return None
    return bucket, path
