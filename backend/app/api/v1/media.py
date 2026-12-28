import mimetypes

from fastapi import APIRouter, Response

from app.core.errors import ForbiddenError, NotFoundError
from app.core.security import verify_signed_media_token
from app.services.storage import storage_service

router = APIRouter(prefix="/media", tags=["media"])


@router.get("/signed/{token}")
async def serve_signed_media(token: str) -> Response:
    verified = verify_signed_media_token(token)
    if verified is None:
        raise ForbiddenError("Signed media link is invalid or expired.")
    bucket, path = verified
    data = await storage_service.get_bytes(bucket, path)
    if data is None:
        raise NotFoundError("Media file not found.")
    media_type = mimetypes.guess_type(path)[0] or "application/octet-stream"
    return Response(
        content=data,
        media_type=media_type,
        headers={"Cache-Control": "private, max-age=60"},
    )
