from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthUser, get_current_user
from app.core.config import Settings, get_settings
from app.core.errors import ForbiddenError, NotFoundError, ValidationAppError
from app.db.base import utcnow
from app.db.session import get_db
from app.models.entities import (
    FamilyMember,
    FamilyMemory,
    MemoryPermission,
    MemoryRevision,
    MemorySource,
    Profile,
)
from app.schemas.api import (
    FamilyMemoryOut,
    MemoryApproveIn,
    MemoryCitationOut,
    MemoryCreateIn,
    MemoryExtractIn,
    MemoryFactOut,
    MemoryPatchIn,
    MemoryRevisionOut,
    MemorySearchIn,
)
from app.services.access import require_circle_member
from app.services.connection_score import record_connection_event
from app.services.memory.extractor import MemoryExtractor
from app.services.memory.indexer import index_memory, purge_memory_chunks
from app.services.memory.rag import RetrievedChunk, hybrid_search
from app.services.sarvam.client import check_credit_reserve, record_job_run
from app.services.sarvam.embeddings import EmbeddingService
from app.services.storage import storage_service

router = APIRouter(prefix="/memories", tags=["memories"])


def get_memory_extractor() -> MemoryExtractor:
    return MemoryExtractor()


def get_memory_embedder() -> EmbeddingService:
    return EmbeddingService()


def _citation_from_chunk(c: RetrievedChunk) -> MemoryCitationOut:
    return MemoryCitationOut(
        chunk_id=c.chunk_id,
        memory_id=c.memory_id,
        document_id=c.document_id,
        source_id=c.source_id,
        title=c.title,
        snippet=c.chunk_text[:320],
        category=c.category,
        source_type=c.source_type,
        contributor_name=c.contributor_name,
        original_language=c.original_language,
        page_number=c.page_number,
        is_outdated=c.is_outdated,
        score=c.score,
        created_at=c.created_at,
    )


async def _validate_permitted_members(db: AsyncSession, circle_id: str, user_ids: list[str]) -> list[str]:
    cleaned = [uid.strip() for uid in dict.fromkeys(user_ids) if uid and uid.strip()]
    if not cleaned:
        return []
    active = set(
        (
            await db.execute(
                select(FamilyMember.user_id).where(
                    FamilyMember.circle_id == circle_id,
                    FamilyMember.status == "active",
                    FamilyMember.user_id.in_(cleaned),
                )
            )
        )
        .scalars()
        .all()
    )
    missing = [uid for uid in cleaned if uid not in active]
    if missing:
        raise ValidationAppError("Every selected member must be an active member of this family circle.")
    return cleaned


async def _can_read_memory(db: AsyncSession, mem: FamilyMemory, user_id: str, is_admin: bool) -> bool:
    if mem.contributor_id == user_id:
        return True
    # Strict privacy: circle admins CANNOT read private or unselected memories.
    if mem.visibility == "private":
        return False
    if mem.visibility == "selected":
        if mem.approval_status != "approved":
            return False
        perm = (
            await db.execute(
                select(MemoryPermission).where(
                    MemoryPermission.memory_id == mem.id,
                    MemoryPermission.user_id == user_id,
                )
            )
        ).scalar_one_or_none()
        return perm is not None
    # visibility == "circle"
    if mem.approval_status in ("pending", "rejected") and not is_admin:
        return False
    return True


async def _serialize_memory(db: AsyncSession, mem: FamilyMemory, *, include_revisions: bool = False) -> FamilyMemoryOut:
    contrib = await db.get(Profile, mem.contributor_id)
    src = await db.get(MemorySource, mem.source_id) if mem.source_id else None
    src_audio_url = (
        await storage_service.create_signed_url("message-audio", src.original_audio_path)
        if src and src.original_audio_path
        else None
    )
    perms = list(
        (
            await db.execute(
                select(MemoryPermission.user_id).where(MemoryPermission.memory_id == mem.id)
            )
        )
        .scalars()
        .all()
    )
    facts_out: list[MemoryFactOut] = []
    for f in mem.facts_json or []:
        if isinstance(f, dict) and f.get("value"):
            facts_out.append(
                MemoryFactOut(
                    field=str(f.get("field") or "detail"),
                    value=str(f.get("value") or ""),
                    source_quote=str(f.get("sourceQuote") or f.get("source_quote") or ""),
                )
            )
    revs_out: list[MemoryRevisionOut] = []
    if include_revisions:
        revs = (
            await db.execute(
                select(MemoryRevision)
                .where(MemoryRevision.memory_id == mem.id)
                .order_by(MemoryRevision.revision_number.desc())
            )
        ).scalars().all()
        for r in revs:
            revs_out.append(
                MemoryRevisionOut(
                    id=r.id,
                    revision_number=r.revision_number,
                    previous_title=r.previous_title,
                    new_title=r.new_title,
                    previous_content=r.previous_content,
                    new_content=r.new_content,
                    modified_by=r.modified_by,
                    changed_at=r.changed_at.isoformat(),
                )
            )

    return FamilyMemoryOut(
        id=mem.id,
        circle_id=mem.circle_id,
        source_id=mem.source_id,
        source_type=src.source_type if src else "manual",
        source_title=src.title if src else mem.title,
        source_audio_url=src_audio_url,
        title=mem.title,
        content=mem.content,
        facts=facts_out,
        memory_type=mem.memory_type,  # type: ignore[arg-type]
        category=mem.category,  # type: ignore[arg-type]
        contributor_id=mem.contributor_id,
        contributor_name=contrib.display_name if contrib else "Family member",
        original_language=mem.original_language,
        visibility=mem.visibility,  # type: ignore[arg-type]
        approval_status=mem.approval_status,  # type: ignore[arg-type]
        confidence=mem.confidence,
        is_active=mem.is_active,
        is_outdated=mem.is_outdated,
        revision_number=mem.revision_number,
        permitted_user_ids=perms,
        revisions=revs_out,
        created_at=mem.created_at.isoformat(),
        updated_at=mem.updated_at.isoformat(),
    )


@router.get("", response_model=list[FamilyMemoryOut])
async def list_memories(
    circle_id: str = Query(alias="circleId"),
    category: str | None = Query(default=None),
    memory_type: str | None = Query(default=None, alias="memoryType"),
    approval_status: str | None = Query(default=None, alias="approvalStatus"),
    visibility: str | None = Query(default=None),
    contributor_id: str | None = Query(default=None, alias="contributorId"),
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[FamilyMemoryOut]:
    member = await require_circle_member(db, circle_id, user.id)
    is_admin = member.role in ("owner", "admin")
    stmt = select(FamilyMemory).where(FamilyMemory.circle_id == circle_id, FamilyMemory.is_active.is_(True))
    if category:
        stmt = stmt.where(FamilyMemory.category == category)
    if memory_type:
        stmt = stmt.where(FamilyMemory.memory_type == memory_type)
    if approval_status:
        stmt = stmt.where(FamilyMemory.approval_status == approval_status)
    if visibility:
        stmt = stmt.where(FamilyMemory.visibility == visibility)
    if contributor_id:
        stmt = stmt.where(FamilyMemory.contributor_id == contributor_id)
    rows = (await db.execute(stmt.order_by(FamilyMemory.updated_at.desc()).limit(100))).scalars().all()
    out: list[FamilyMemoryOut] = []
    for mem in rows:
        if await _can_read_memory(db, mem, user.id, is_admin):
            out.append(await _serialize_memory(db, mem))
    return out


@router.post("", response_model=FamilyMemoryOut, status_code=201)
async def create_memory(
    body: MemoryCreateIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
    embedder: EmbeddingService = Depends(get_memory_embedder),
) -> FamilyMemoryOut:
    await require_circle_member(db, body.circle_id, user.id)
    src = MemorySource(
        circle_id=body.circle_id,
        source_type="manual",
        contributor_id=user.id,
        title=body.title.strip(),
        original_text=body.content.strip(),
        original_language=body.original_language,
        visibility=body.visibility,
        processing_status="ready",
    )
    db.add(src)
    await db.flush()

    facts_dump = [f.model_dump(by_alias=True) for f in body.facts]
    mem = FamilyMemory(
        circle_id=body.circle_id,
        source_id=src.id,
        title=body.title.strip(),
        content=body.content.strip(),
        facts_json=facts_dump,
        memory_type=body.memory_type,
        category=body.category,
        contributor_id=user.id,
        original_language=body.original_language,
        visibility=body.visibility,
        approval_status="approved" if body.approve_immediately else "pending",
        confidence=1.0,
    )
    db.add(mem)
    await db.flush()

    if body.visibility == "selected":
        valid_ids = await _validate_permitted_members(db, body.circle_id, body.permitted_user_ids)
        for uid in valid_ids:
            if uid != user.id:
                db.add(MemoryPermission(memory_id=mem.id, user_id=uid, access_level="view"))

    if body.approve_immediately:
        await index_memory(db, mem, embedder=embedder, settings=settings)
        await record_connection_event(db, circle_id=body.circle_id, user_id=user.id, event_type="memory_approved", ref_id=mem.id)

    await db.commit()
    await db.refresh(mem)
    return await _serialize_memory(db, mem)


@router.post("/extract", response_model=FamilyMemoryOut, status_code=201)
async def extract_pending_memory(
    body: MemoryExtractIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
    extractor: MemoryExtractor = Depends(get_memory_extractor),
) -> FamilyMemoryOut:
    """Extract a structured pending memory (never auto-approved or shared without review)."""
    await require_circle_member(db, body.circle_id, user.id)
    prof = await db.get(Profile, user.id)
    await check_credit_reserve(db, settings)
    draft = await extractor.extract(
        body.text,
        contributor_name=prof.display_name if prof else user.display_name,
        original_language=body.original_language,
        hint_title=body.title,
    )
    src = MemorySource(
        circle_id=body.circle_id,
        source_type=body.source_type,
        source_ref_id=body.source_ref_id,
        contributor_id=user.id,
        title=draft.title,
        original_text=body.text.strip(),
        original_language=body.original_language,
        visibility=body.visibility,
        processing_status="ready",
    )
    db.add(src)
    await db.flush()

    mem = FamilyMemory(
        circle_id=body.circle_id,
        source_id=src.id,
        title=draft.title,
        content=draft.content,
        facts_json=draft.facts,
        memory_type=draft.memory_type,
        category=draft.category,
        contributor_id=user.id,
        original_language=body.original_language,
        visibility=body.visibility,
        approval_status="pending",
        confidence=draft.confidence,
    )
    db.add(mem)
    await record_job_run(
        db,
        job_type="memory_extract",
        model_id=draft.model_id,
        status="ok",
        user_id=user.id,
        circle_id=body.circle_id,
        input_tokens=draft.input_tokens,
        output_tokens=draft.output_tokens,
        latency_ms=draft.latency_ms,
        estimated_credits=0.45,
    )
    await db.commit()
    await db.refresh(mem)
    return await _serialize_memory(db, mem)


@router.post("/search", response_model=list[MemoryCitationOut])
async def search_memories(
    body: MemorySearchIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
    embedder: EmbeddingService = Depends(get_memory_embedder),
) -> list[MemoryCitationOut]:
    member = await require_circle_member(db, body.circle_id, user.id)
    hits = await hybrid_search(
        db,
        circle_id=body.circle_id,
        user_id=user.id,
        is_admin=member.role in ("owner", "admin"),
        query=body.query,
        top_k=body.top_k,
        category=body.category,
        memory_type=body.memory_type,
        contributor_id=body.contributor_id,
        document_id=body.document_id,
        embedder=embedder,
        settings=settings,
    )
    await db.commit()
    return [_citation_from_chunk(h) for h in hits]


@router.get("/{memory_id}", response_model=FamilyMemoryOut)
async def get_memory(
    memory_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FamilyMemoryOut:
    mem = await db.get(FamilyMemory, memory_id)
    if mem is None or not mem.is_active:
        raise NotFoundError("Memory not found.")
    member = await require_circle_member(db, mem.circle_id, user.id)
    if not await _can_read_memory(db, mem, user.id, member.role in ("owner", "admin")):
        raise ForbiddenError("You do not have permission to view this memory.")
    return await _serialize_memory(db, mem, include_revisions=True)


@router.patch("/{memory_id}", response_model=FamilyMemoryOut)
async def update_memory(
    memory_id: str,
    body: MemoryPatchIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
    embedder: EmbeddingService = Depends(get_memory_embedder),
) -> FamilyMemoryOut:
    mem = await db.get(FamilyMemory, memory_id)
    if mem is None or not mem.is_active:
        raise NotFoundError("Memory not found.")
    member = await require_circle_member(db, mem.circle_id, user.id)
    is_admin = member.role in ("owner", "admin")
    # Strict privacy: admins may NEVER edit or republish a member's private memory.
    can_edit = mem.contributor_id == user.id or (mem.visibility == "circle" and is_admin)
    if not can_edit and mem.visibility == "selected":
        perm = (
            await db.execute(
                select(MemoryPermission).where(
                    MemoryPermission.memory_id == mem.id,
                    MemoryPermission.user_id == user.id,
                    MemoryPermission.access_level == "edit",
                )
            )
        ).scalar_one_or_none()
        can_edit = perm is not None
    if not can_edit:
        raise ForbiddenError("Only the contributor, an editor, or a circle admin (for circle memories) can update this memory.")

    prev_title = mem.title
    prev_content = mem.content
    text_changed = False

    if body.title is not None:
        cleaned_title = body.title.strip()
        if len(cleaned_title) < 2:
            raise ValidationAppError("Memory title must be at least 2 characters.")
        if cleaned_title != mem.title:
            mem.title = cleaned_title
            text_changed = True
    if body.content is not None:
        cleaned_content = body.content.strip()
        if len(cleaned_content) < 2:
            raise ValidationAppError("Memory content must be at least 2 characters.")
        if cleaned_content != mem.content:
            mem.content = cleaned_content
            text_changed = True
    if body.memory_type is not None:
        mem.memory_type = body.memory_type
    if body.category is not None:
        mem.category = body.category
    if body.visibility is not None:
        mem.visibility = body.visibility
    if body.is_outdated is not None:
        mem.is_outdated = body.is_outdated
    if body.facts is not None:
        mem.facts_json = [f.model_dump(by_alias=True) for f in body.facts]
        text_changed = True

    if body.permitted_user_ids is not None:
        valid_ids = await _validate_permitted_members(db, mem.circle_id, body.permitted_user_ids)
        await db.execute(delete(MemoryPermission).where(MemoryPermission.memory_id == mem.id))
        for uid in valid_ids:
            if uid != mem.contributor_id:
                db.add(MemoryPermission(memory_id=mem.id, user_id=uid, access_level="view"))

    if text_changed:
        db.add(
            MemoryRevision(
                memory_id=mem.id,
                revision_number=mem.revision_number,
                previous_title=prev_title,
                new_title=mem.title,
                previous_content=prev_content,
                new_content=mem.content,
                modified_by=user.id,
            )
        )
        mem.revision_number += 1

    mem.updated_at = utcnow()
    await db.flush()
    if mem.approval_status == "approved" and text_changed:
        await index_memory(db, mem, embedder=embedder, settings=settings)

    await db.commit()
    await db.refresh(mem)
    return await _serialize_memory(db, mem, include_revisions=True)


@router.post("/{memory_id}/approve", response_model=FamilyMemoryOut)
async def approve_memory(
    memory_id: str,
    body: MemoryApproveIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
    embedder: EmbeddingService = Depends(get_memory_embedder),
) -> FamilyMemoryOut:
    mem = await db.get(FamilyMemory, memory_id)
    if mem is None or not mem.is_active:
        raise NotFoundError("Memory not found.")
    member = await require_circle_member(db, mem.circle_id, user.id)
    if mem.contributor_id != user.id and not (mem.visibility == "circle" and member.role in ("owner", "admin")):
        raise ForbiddenError("Only the contributor or a circle admin (for circle memories) can approve or reject this memory.")

    if body.visibility is not None:
        mem.visibility = body.visibility
    if body.permitted_user_ids is not None:
        valid_ids = await _validate_permitted_members(db, mem.circle_id, body.permitted_user_ids)
        await db.execute(delete(MemoryPermission).where(MemoryPermission.memory_id == mem.id))
        for uid in valid_ids:
            if uid != mem.contributor_id:
                db.add(MemoryPermission(memory_id=mem.id, user_id=uid, access_level="view"))

    if body.decision == "approve":
        mem.approval_status = "approved"
        await db.flush()
        await index_memory(db, mem, embedder=embedder, settings=settings)
        await record_connection_event(db, circle_id=mem.circle_id, user_id=user.id, event_type="memory_approved", ref_id=mem.id)
    elif body.decision == "reject":
        mem.approval_status = "rejected"
        await purge_memory_chunks(db, mem.id)
    else:
        raise ValidationAppError("Invalid approval decision.")

    mem.updated_at = utcnow()
    await db.commit()
    await db.refresh(mem)
    return await _serialize_memory(db, mem, include_revisions=True)


@router.delete("/{memory_id}", status_code=204)
async def delete_memory(
    memory_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    mem = await db.get(FamilyMemory, memory_id)
    if mem is None:
        raise NotFoundError("Memory not found.")
    member = await require_circle_member(db, mem.circle_id, user.id)
    if mem.contributor_id != user.id and not (mem.visibility == "circle" and member.role in ("owner", "admin")):
        raise ForbiddenError("Only the contributor or a circle admin (for circle memories) can delete this memory.")
    await purge_memory_chunks(db, mem.id)
    await db.delete(mem)
    await db.commit()
    return Response(status_code=204)
