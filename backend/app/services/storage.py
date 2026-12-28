from pathlib import Path

import httpx

from app.core.config import get_settings
from app.core.errors import ValidationAppError
from app.core.security import create_signed_media_token, sanitize_filename

ALLOWED_AUDIO_TYPES = {
    "audio/webm",
    "audio/ogg",
    "audio/mpeg",
    "audio/mp3",
    "audio/mp4",
    "audio/wav",
    "audio/x-wav",
    "audio/aac",
    "audio/m4a",
}

ALLOWED_DOCUMENT_TYPES = {
    "application/pdf",
    "text/plain",
    "image/jpeg",
    "image/png",
    "image/tiff",
    "image/webp",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/msword",
}


class StorageService:
    """Private media storage supporting local disk (dev/tests) and Supabase Storage (prod)."""

    def _safe_local_path(self, bucket: str, path: str) -> Path:
        settings = get_settings()
        base = (Path(settings.local_storage_dir).resolve() / bucket).resolve()
        target = (base / path).resolve()
        if not str(target).startswith(str(base) + "/"):
            raise ValidationAppError("Invalid storage path.")
        return target

    async def put_bytes(self, bucket: str, path: str, data: bytes, content_type: str) -> str:
        settings = get_settings()
        if settings.storage_backend == "supabase" and settings.supabase_url and settings.supabase_service_role_key:
            url = f"{settings.supabase_url.rstrip('/')}/storage/v1/object/{bucket}/{path}"
            headers = {
                "Authorization": f"Bearer {settings.supabase_service_role_key}",
                "apikey": settings.supabase_service_role_key,
                "Content-Type": content_type,
                "x-upsert": "true",
            }
            async with httpx.AsyncClient(timeout=settings.request_timeout_seconds) as client:
                resp = await client.post(url, content=data, headers=headers)
                resp.raise_for_status()
            return path

        target = self._safe_local_path(bucket, path)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        return path

    async def get_bytes(self, bucket: str, path: str) -> bytes | None:
        settings = get_settings()
        if settings.storage_backend == "supabase" and settings.supabase_url and settings.supabase_service_role_key:
            url = f"{settings.supabase_url.rstrip('/')}/storage/v1/object/authenticated/{bucket}/{path}"
            headers = {
                "Authorization": f"Bearer {settings.supabase_service_role_key}",
                "apikey": settings.supabase_service_role_key,
            }
            async with httpx.AsyncClient(timeout=settings.request_timeout_seconds) as client:
                resp = await client.get(url, headers=headers)
                if resp.status_code == 404:
                    return None
                resp.raise_for_status()
                return resp.content

        target = self._safe_local_path(bucket, path)
        if not target.exists():
            return None
        return target.read_bytes()

    async def delete(self, bucket: str, path: str) -> None:
        settings = get_settings()
        if settings.storage_backend == "supabase" and settings.supabase_url and settings.supabase_service_role_key:
            url = f"{settings.supabase_url.rstrip('/')}/storage/v1/object/{bucket}"
            headers = {
                "Authorization": f"Bearer {settings.supabase_service_role_key}",
                "apikey": settings.supabase_service_role_key,
            }
            async with httpx.AsyncClient(timeout=settings.request_timeout_seconds) as client:
                await client.request("DELETE", url, json={"prefixes": [path]}, headers=headers)
            return

        target = self._safe_local_path(bucket, path)
        if target.exists():
            target.unlink(missing_ok=True)

    async def create_signed_url(self, bucket: str, path: str, ttl_seconds: int | None = None) -> str:
        settings = get_settings()
        ttl = ttl_seconds if ttl_seconds is not None else settings.signed_url_ttl_seconds
        if settings.storage_backend == "supabase" and settings.supabase_url and settings.supabase_service_role_key:
            url = f"{settings.supabase_url.rstrip('/')}/storage/v1/object/sign/{bucket}/{path}"
            headers = {
                "Authorization": f"Bearer {settings.supabase_service_role_key}",
                "apikey": settings.supabase_service_role_key,
            }
            async with httpx.AsyncClient(timeout=settings.request_timeout_seconds) as client:
                resp = await client.post(url, json={"expiresIn": ttl}, headers=headers)
                resp.raise_for_status()
                signed = resp.json().get("signedURL", "")
                return f"{settings.supabase_url.rstrip('/')}/storage/v1{signed}"

        token = create_signed_media_token(path, bucket, ttl_seconds=ttl)
        return f"{settings.api_prefix}/media/signed/{token}"

    @staticmethod
    def build_key(scope_id: str, item_id: str, filename: str) -> str:
        return f"{scope_id}/{item_id}/{sanitize_filename(filename)}"


storage_service = StorageService()
