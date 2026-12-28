from sqlalchemy import delete, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.errors import CreditExhaustedError, ProviderError
from app.db.base import new_id
from app.models.entities import FamilyDocument, FamilyMemory, MemoryChunk, MemorySource
from app.services.memory.chunking import ChunkDraft, chunk_pages, chunk_text
from app.services.sarvam.client import check_credit_reserve, record_job_run
from app.services.sarvam.embeddings import EmbeddingService


def _format_pgvector(vec: list[float]) -> str:
    return "[" + ",".join(f"{float(v):.6f}" for v in vec) + "]"


def _is_postgres(db: AsyncSession) -> bool:
    bind = db.get_bind()
    return bind is not None and bind.dialect.name == "postgresql"


def _memory_index_text(memory: FamilyMemory) -> str:
    parts = [memory.title.strip(), memory.content.strip()]
    for f in memory.facts_json or []:
        if isinstance(f, dict) and f.get("value"):
            fld = str(f.get("field") or "fact").strip()
            val = str(f.get("value") or "").strip()
            parts.append(f"{fld}: {val}")
    return "\n".join(p for p in parts if p)


async def purge_memory_chunks(db: AsyncSession, memory_id: str) -> None:
    await db.execute(delete(MemoryChunk).where(MemoryChunk.memory_id == memory_id))


async def purge_document_chunks(db: AsyncSession, document_id: str) -> None:
    await db.execute(delete(MemoryChunk).where(MemoryChunk.document_id == document_id))


async def _insert_chunk_pg(
    db: AsyncSession,
    *,
    circle_id: str,
    memory_id: str | None,
    document_id: str | None,
    source_id: str | None,
    chunk_text_val: str,
    canonical_search_text: str | None,
    vec: list[float] | None,
    metadata: dict,
    chunk_index: int,
    page_number: int | None,
) -> None:
    """Insert directly into Postgres so `embedding` binds as extensions.vector(768), never jsonb."""
    import json

    sql = """
        INSERT INTO public.memory_chunks (
            id, circle_id, memory_id, document_id, source_id,
            chunk_text, canonical_search_text, embedding, metadata_json,
            chunk_index, page_number, is_active
        ) VALUES (
            CAST(:id AS uuid),
            CAST(:circle_id AS uuid),
            CAST(:memory_id AS uuid),
            CAST(:document_id AS uuid),
            CAST(:source_id AS uuid),
            :chunk_text,
            :canonical_search_text,
            CAST(:vec AS extensions.vector),
            CAST(:metadata_json AS jsonb),
            :chunk_index,
            CAST(:page_number AS integer),
            true
        )
    """
    await db.execute(
        text(sql),
        {
            "id": new_id(),
            "circle_id": circle_id,
            "memory_id": memory_id,
            "document_id": document_id,
            "source_id": source_id,
            "chunk_text": chunk_text_val,
            "canonical_search_text": canonical_search_text,
            "vec": _format_pgvector(vec) if vec else None,
            "metadata_json": json.dumps(metadata),
            "chunk_index": chunk_index,
            "page_number": page_number,
        },
    )


async def index_memory(
    db: AsyncSession,
    memory: FamilyMemory,
    *,
    embedder: EmbeddingService | None = None,
    settings: Settings | None = None,
    canonical_search_text: str | None = None,
) -> int:
    """Embed & index an approved memory once per revision. Purges old chunks first."""
    cfg = settings or get_settings()
    emb_svc = embedder or EmbeddingService(settings=cfg)

    await purge_memory_chunks(db, memory.id)
    if not memory.is_active or memory.approval_status != "approved":
        return 0

    full_text = _memory_index_text(memory)
    source = await db.get(MemorySource, memory.source_id) if memory.source_id else None
    drafts = chunk_text(full_text, max_chars=900, overlap_chars=120)
    if not drafts:
        return 0

    vectors: list[list[float]] = []
    try:
        await check_credit_reserve(db, cfg)
        res = await emb_svc.embed_documents(
            [d.text for d in drafts],
            titles=[memory.title] * len(drafts),
        )
        vectors = res.vectors
        await record_job_run(
            db,
            job_type="memory_embed",
            model_id=res.model_id,
            status="ok",
            user_id=memory.contributor_id,
            circle_id=memory.circle_id,
            latency_ms=res.latency_ms,
            estimated_credits=0.05 * len(drafts),
        )
    except (ProviderError, CreditExhaustedError) as exc:
        await record_job_run(
            db,
            job_type="memory_embed",
            model_id=cfg.default_embedding_model,
            status="failed",
            user_id=memory.contributor_id,
            circle_id=memory.circle_id,
            error_code=exc.code,
        )

    is_pg = _is_postgres(db)
    for i, draft in enumerate(drafts):
        vec = vectors[i] if i < len(vectors) else None
        meta = {
            "title": memory.title,
            "category": memory.category,
            "memoryType": memory.memory_type,
            "language": memory.original_language,
            "sourceType": source.source_type if source else "manual",
            "revision": memory.revision_number,
        }
        canonical = canonical_search_text or (
            source.original_text[:900] if source and source.original_text else None
        )
        if is_pg:
            await _insert_chunk_pg(
                db,
                circle_id=memory.circle_id,
                memory_id=memory.id,
                document_id=None,
                source_id=memory.source_id,
                chunk_text_val=draft.text,
                canonical_search_text=canonical,
                vec=vec,
                metadata=meta,
                chunk_index=draft.chunk_index,
                page_number=draft.page_number,
            )
        else:
            db.add(
                MemoryChunk(
                    circle_id=memory.circle_id,
                    memory_id=memory.id,
                    source_id=memory.source_id,
                    chunk_text=draft.text,
                    canonical_search_text=canonical,
                    embedding=vec,
                    metadata_json=meta,
                    chunk_index=draft.chunk_index,
                    page_number=draft.page_number,
                    is_active=True,
                )
            )
    await db.flush()
    return len(drafts)


async def index_document(
    db: AsyncSession,
    doc: FamilyDocument,
    *,
    pages: list[tuple[int, str]] | None = None,
    embedder: EmbeddingService | None = None,
    settings: Settings | None = None,
) -> int:
    """Chunk & embed a parsed FamilyDocument preserving page numbers for citations."""
    cfg = settings or get_settings()
    emb_svc = embedder or EmbeddingService(settings=cfg)

    await purge_document_chunks(db, doc.id)
    drafts: list[ChunkDraft] = []
    if pages:
        drafts = chunk_pages(pages, max_chars=900, overlap_chars=100)
    elif doc.parsed_text:
        drafts = chunk_text(doc.parsed_text, max_chars=900, overlap_chars=100, page_number=1)

    if not drafts:
        return 0

    vectors: list[list[float]] = []
    try:
        await check_credit_reserve(db, cfg)
        res = await emb_svc.embed_documents(
            [d.text for d in drafts],
            titles=[doc.name] * len(drafts),
        )
        vectors = res.vectors
        await record_job_run(
            db,
            job_type="document_embed",
            model_id=res.model_id,
            status="ok",
            user_id=doc.uploaded_by,
            circle_id=doc.circle_id,
            latency_ms=res.latency_ms,
            estimated_credits=0.05 * len(drafts),
        )
    except (ProviderError, CreditExhaustedError) as exc:
        await record_job_run(
            db,
            job_type="document_embed",
            model_id=cfg.default_embedding_model,
            status="failed",
            user_id=doc.uploaded_by,
            circle_id=doc.circle_id,
            error_code=exc.code,
        )

    is_pg = _is_postgres(db)
    for i, draft in enumerate(drafts):
        vec = vectors[i] if i < len(vectors) else None
        meta = {
            "title": doc.name,
            "category": "document",
            "sourceType": "document",
            "pageNumber": draft.page_number,
        }
        if is_pg:
            await _insert_chunk_pg(
                db,
                circle_id=doc.circle_id,
                memory_id=None,
                document_id=doc.id,
                source_id=None,
                chunk_text_val=draft.text,
                canonical_search_text=None,
                vec=vec,
                metadata=meta,
                chunk_index=draft.chunk_index,
                page_number=draft.page_number,
            )
        else:
            db.add(
                MemoryChunk(
                    circle_id=doc.circle_id,
                    document_id=doc.id,
                    chunk_text=draft.text,
                    canonical_search_text=None,
                    embedding=vec,
                    metadata_json=meta,
                    chunk_index=draft.chunk_index,
                    page_number=draft.page_number,
                    is_active=True,
                )
            )
    await db.flush()
    return len(drafts)
