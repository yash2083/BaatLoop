from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, Query, Response, UploadFile
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthUser, get_current_user
from app.core.config import Settings, get_settings
from app.core.errors import CreditExhaustedError, ForbiddenError, NotFoundError, ProviderError, ValidationAppError
from app.db.session import get_db, get_session_factory
from app.models.entities import FamilyDocument, Profile
from app.schemas.api import ExtractedFieldsOut, FamilyDocumentOut
from app.services.access import require_circle_member
from app.services.sarvam.client import check_credit_reserve, record_job_run
from app.services.sarvam.document_ai import DocumentAIService
from app.services.storage import ALLOWED_DOCUMENT_TYPES, storage_service

router = APIRouter(prefix="/documents", tags=["documents"])


def get_doc_ai_service() -> DocumentAIService:
    return DocumentAIService()


def _serialize_doc(doc: FamilyDocument, uploader_name: str) -> FamilyDocumentOut:
    extracted = ExtractedFieldsOut.model_validate(doc.extracted_json) if doc.extracted_json else None
    return FamilyDocumentOut(
        id=doc.id,
        circle_id=doc.circle_id,
        name=doc.name,
        category=doc.category,  # type: ignore[arg-type]
        file_type=doc.file_type,  # type: ignore[arg-type]
        uploaded_by=uploader_name or "Member",
        created_at=doc.created_at.isoformat(),
        status=doc.parse_status,  # type: ignore[arg-type]
        parsed_text=doc.parsed_text,
        extracted=extracted,
        reviewed=doc.reviewed,
    )


async def _parse_document_job(
    doc_id: str,
    doc_ai: DocumentAIService,
    settings: Settings,
    content_type: str = "application/pdf",
) -> None:
    async with get_session_factory()() as db:
        doc = await db.get(FamilyDocument, doc_id)
        if doc is None:
            return
        try:
            data = await storage_service.get_bytes("family-documents", doc.storage_path)
            if data is None:
                raise ProviderError("Uploaded document file missing.", retryable=False)
            await check_credit_reserve(db, settings)
            resolved_type = content_type
            if doc.file_type == "pdf":
                resolved_type = "application/pdf"
            elif doc.file_type == "text" and not resolved_type.startswith("text/"):
                resolved_type = "text/plain"
            parsed = await doc_ai.parse_document(data, filename=doc.name, content_type=resolved_type)
            doc.parsed_text = parsed.parsed_text
            doc.extracted_json = parsed.extracted
            doc.parse_status = "ready"
            await record_job_run(
                db,
                job_type="document_parse",
                model_id=parsed.model_id,
                status="ok",
                user_id=doc.uploaded_by,
                circle_id=doc.circle_id,
                latency_ms=parsed.latency_ms,
                estimated_credits=1.0,
            )
        except (ProviderError, CreditExhaustedError) as exc:
            doc.parse_status = "failed"
            await record_job_run(
                db,
                job_type="document_parse",
                model_id=settings.default_document_model,
                status="failed",
                user_id=doc.uploaded_by,
                circle_id=doc.circle_id,
                error_code=exc.code,
            )
        await db.commit()


@router.get("", response_model=list[FamilyDocumentOut])
async def list_documents(
    circle_id: str = Query(alias="circleId"),
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[FamilyDocumentOut]:
    await require_circle_member(db, circle_id, user.id)
    rows = (
        await db.execute(
            select(FamilyDocument, Profile.display_name)
            .join(Profile, Profile.id == FamilyDocument.uploaded_by)
            .where(FamilyDocument.circle_id == circle_id)
            .order_by(FamilyDocument.created_at.desc())
        )
    ).all()
    return [_serialize_doc(doc, name) for doc, name in rows]


@router.post("", response_model=FamilyDocumentOut, status_code=201)
async def upload_document(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    circle_id: str = Form(alias="circleId"),
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
    doc_ai: DocumentAIService = Depends(get_doc_ai_service),
) -> FamilyDocumentOut:
    await require_circle_member(db, circle_id, user.id)
    content_type = (file.content_type or "application/octet-stream").split(";")[0].strip().lower()
    if content_type not in ALLOWED_DOCUMENT_TYPES:
        raise ValidationAppError(f"Unsupported document type: {content_type}")
    data = await file.read()
    max_bytes = settings.max_document_upload_mb * 1024 * 1024
    if not data or len(data) > max_bytes:
        raise ValidationAppError(f"Document must be non-empty and under {settings.max_document_upload_mb} MB.")

    file_type = "image" if content_type.startswith("image/") else ("pdf" if content_type == "application/pdf" else "text")
    doc = FamilyDocument(
        circle_id=circle_id,
        uploaded_by=user.id,
        name=(file.filename or "document")[:200],
        category="document",
        file_type=file_type,
        storage_path="",
        parse_status="processing",
    )
    db.add(doc)
    await db.flush()
    key = storage_service.build_key(circle_id, doc.id, file.filename or "document")
    await storage_service.put_bytes("family-documents", key, data, content_type)
    doc.storage_path = key
    await db.commit()
    await db.refresh(doc)

    background_tasks.add_task(_parse_document_job, doc.id, doc_ai, settings, content_type)
    return _serialize_doc(doc, user.display_name)


@router.get("/{document_id}", response_model=FamilyDocumentOut)
async def get_document(
    document_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FamilyDocumentOut:
    doc = await db.get(FamilyDocument, document_id)
    if doc is None:
        raise NotFoundError("Document not found.")
    await require_circle_member(db, doc.circle_id, user.id)
    uploader = await db.get(Profile, doc.uploaded_by)
    return _serialize_doc(doc, uploader.display_name if uploader else "Member")


@router.patch("/{document_id}", response_model=FamilyDocumentOut)
async def save_document_fields(
    document_id: str,
    fields: ExtractedFieldsOut,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FamilyDocumentOut:
    doc = await db.get(FamilyDocument, document_id)
    if doc is None:
        raise NotFoundError("Document not found.")
    await require_circle_member(db, doc.circle_id, user.id)
    doc.extracted_json = fields.model_dump(by_alias=True)
    doc.reviewed = True
    await db.commit()
    uploader = await db.get(Profile, doc.uploaded_by)
    return _serialize_doc(doc, uploader.display_name if uploader else "Member")


@router.delete("/{document_id}", status_code=204)
async def delete_document(
    document_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    doc = await db.get(FamilyDocument, document_id)
    if doc is None:
        raise NotFoundError("Document not found.")
    member = await require_circle_member(db, doc.circle_id, user.id)
    if doc.uploaded_by != user.id and member.role not in ("owner", "admin"):
        raise ForbiddenError("Only the uploader or a circle admin can delete this document.")
    if doc.storage_path:
        await storage_service.delete("family-documents", doc.storage_path)
    await db.delete(doc)
    await db.commit()
    return Response(status_code=204)
