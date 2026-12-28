import math
import re
from dataclasses import dataclass

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.errors import CreditExhaustedError, ProviderError
from app.models.entities import FamilyDocument, FamilyMemory, MemoryChunk, MemoryPermission, MemorySource, Profile
from app.services.memory.indexer import _format_pgvector, _is_postgres
from app.services.sarvam.client import check_credit_reserve, record_job_run
from app.services.sarvam.embeddings import EmbeddingService, cosine_similarity

# Empirical EmbeddingGemma 2 baseline: unrelated pairs score ~0.55-0.64; matching cross-lingual pairs score ~0.75-0.86.
_MIN_VECTOR_SIM = 0.66
_WORD_RE = re.compile(r"[\w\u0900-\u0DFF]+")


@dataclass(frozen=True)
class RetrievedChunk:
    chunk_id: str
    circle_id: str
    memory_id: str | None
    document_id: str | None
    source_id: str | None
    title: str
    chunk_text: str
    category: str
    memory_type: str
    source_type: str
    contributor_id: str | None
    contributor_name: str
    original_language: str
    page_number: int | None
    visibility: str
    is_outdated: bool
    created_at: str
    score: float
    vector_score: float
    lexical_score: float


def _lexical_overlap(query: str, content: str) -> float:
    q_tokens = {t.lower() for t in _WORD_RE.findall(query) if len(t) >= 2}
    if not q_tokens:
        return 0.0
    c_tokens = {t.lower() for t in _WORD_RE.findall(content)}
    if not c_tokens:
        return 0.0
    hits = len(q_tokens & c_tokens)
    return hits / math.sqrt(len(q_tokens))


def _can_view_memory(
    mem: FamilyMemory,
    *,
    user_id: str,
    is_admin: bool,
    permitted_memory_ids: set[str],
) -> bool:
    if not mem.is_active or mem.approval_status != "approved":
        return False
    if mem.visibility == "circle":
        return True
    if mem.contributor_id == user_id or is_admin:
        return True
    if mem.visibility == "selected" and mem.id in permitted_memory_ids:
        return True
    return False


def _can_view_doc(doc: FamilyDocument, *, user_id: str, is_admin: bool) -> bool:
    if doc.parse_status != "ready":
        return False
    if doc.visibility == "circle":
        return True
    return doc.uploaded_by == user_id or is_admin


async def hybrid_search(
    db: AsyncSession,
    *,
    circle_id: str,
    user_id: str,
    is_admin: bool,
    query: str,
    top_k: int = 6,
    document_id: str | None = None,
    category: str | None = None,
    memory_type: str | None = None,
    contributor_id: str | None = None,
    include_documents: bool = True,
    embedder: EmbeddingService | None = None,
    settings: Settings | None = None,
) -> list[RetrievedChunk]:
    """Permission-aware hybrid RAG search (pgvector cosine + Postgres FTS, with SQLite test parity)."""
    cleaned_q = query.strip()
    if not cleaned_q:
        return []

    cfg = settings or get_settings()
    emb_svc = embedder or EmbeddingService(settings=cfg)

    query_vec: list[float] | None = None
    try:
        await check_credit_reserve(db, cfg)
        emb = await emb_svc.embed_query(cleaned_q)
        if emb.vectors:
            query_vec = emb.vectors[0]
        await record_job_run(
            db,
            job_type="rag_query_embed",
            model_id=emb.model_id,
            status="ok",
            user_id=user_id,
            circle_id=circle_id,
            latency_ms=emb.latency_ms,
            estimated_credits=0.02,
        )
    except (ProviderError, CreditExhaustedError):
        query_vec = None

    permitted_ids = set(
        (
            await db.execute(
                select(MemoryPermission.memory_id).where(MemoryPermission.user_id == user_id)
            )
        )
        .scalars()
        .all()
    )

    if _is_postgres(db):
        return await _search_postgres(
            db,
            circle_id=circle_id,
            user_id=user_id,
            is_admin=is_admin,
            permitted_ids=permitted_ids,
            query=cleaned_q,
            query_vec=query_vec,
            top_k=top_k,
            document_id=document_id,
            category=category,
            memory_type=memory_type,
            contributor_id=contributor_id,
            include_documents=include_documents,
        )

    return await _search_sqlite(
        db,
        circle_id=circle_id,
        user_id=user_id,
        is_admin=is_admin,
        permitted_ids=permitted_ids,
        query=cleaned_q,
        query_vec=query_vec,
        top_k=top_k,
        document_id=document_id,
        category=category,
        memory_type=memory_type,
        contributor_id=contributor_id,
        include_documents=include_documents,
    )


async def _search_postgres(
    db: AsyncSession,
    *,
    circle_id: str,
    user_id: str,
    is_admin: bool,
    permitted_ids: set[str],
    query: str,
    query_vec: list[float] | None,
    top_k: int,
    document_id: str | None,
    category: str | None,
    memory_type: str | None,
    contributor_id: str | None,
    include_documents: bool,
) -> list[RetrievedChunk]:
    """Native Postgres hybrid search using pgvector cosine distance + tsvector rank + strict server-side ACL."""
    vec_expr = (
        "1.0 - (mc.embedding <=> CAST(:qvec AS extensions.vector))"
        if query_vec is not None
        else "0.0"
    )
    sql = f"""
        SELECT
            mc.id::text AS chunk_id,
            mc.circle_id::text AS circle_id,
            mc.memory_id::text AS memory_id,
            mc.document_id::text AS document_id,
            mc.source_id::text AS source_id,
            mc.chunk_text,
            mc.page_number,
            mc.created_at,
            fm.title AS mem_title,
            fm.category AS mem_category,
            fm.memory_type AS mem_type,
            fm.original_language AS mem_lang,
            fm.visibility AS mem_vis,
            fm.is_outdated AS mem_outdated,
            fm.contributor_id::text AS mem_contrib,
            ms.source_type AS src_type,
            fd.name AS doc_name,
            fd.visibility AS doc_vis,
            fd.uploaded_by::text AS doc_owner,
            COALESCE(pm.display_name, pd.display_name, 'Family member') AS contributor_name,
            COALESCE(CASE WHEN mc.embedding IS NOT NULL THEN {vec_expr} ELSE 0.0 END, 0.0) AS vec_score,
            COALESCE(ts_rank_cd(mc.search_tsv, plainto_tsquery('simple', CAST(:q AS text))), 0.0) AS fts_score
        FROM public.memory_chunks mc
        LEFT JOIN public.family_memories fm ON fm.id = mc.memory_id
        LEFT JOIN public.memory_sources ms ON ms.id = mc.source_id
        LEFT JOIN public.family_documents fd ON fd.id = mc.document_id
        LEFT JOIN public.profiles pm ON pm.id = fm.contributor_id
        LEFT JOIN public.profiles pd ON pd.id = fd.uploaded_by
        WHERE mc.circle_id = CAST(:cid AS uuid)
          AND mc.is_active = true
          AND (
            (CAST(:doc_id AS uuid) IS NOT NULL AND mc.document_id = CAST(:doc_id AS uuid)
              AND fd.parse_status = 'ready'
              AND (fd.visibility = 'circle' OR fd.uploaded_by = CAST(:uid AS uuid) OR CAST(:is_admin AS boolean)))
            OR (
              CAST(:doc_id AS uuid) IS NULL
              AND (
                (mc.memory_id IS NOT NULL
                  AND fm.is_active = true
                  AND fm.approval_status = 'approved'
                  AND (
                    fm.visibility = 'circle'
                    OR fm.contributor_id = CAST(:uid AS uuid)
                    OR CAST(:is_admin AS boolean)
                    OR (fm.visibility = 'selected' AND EXISTS (
                      SELECT 1 FROM public.memory_permissions mp
                      WHERE mp.memory_id = fm.id AND mp.user_id = CAST(:uid AS uuid)
                    ))
                  )
                  AND (CAST(:cat AS text) IS NULL OR fm.category = CAST(:cat AS text))
                  AND (CAST(:mtype AS text) IS NULL OR fm.memory_type = CAST(:mtype AS text))
                  AND (CAST(:contrib AS uuid) IS NULL OR fm.contributor_id = CAST(:contrib AS uuid))
                )
                OR (
                  CAST(:inc_docs AS boolean) = true
                  AND CAST(:cat AS text) IS NULL
                  AND CAST(:mtype AS text) IS NULL
                  AND CAST(:contrib AS uuid) IS NULL
                  AND mc.document_id IS NOT NULL
                  AND fd.parse_status = 'ready'
                  AND (fd.visibility = 'circle' OR fd.uploaded_by = CAST(:uid AS uuid) OR CAST(:is_admin AS boolean))
                )
              )
            )
          )
        ORDER BY (
          COALESCE(CASE WHEN mc.embedding IS NOT NULL THEN {vec_expr} ELSE 0.0 END, 0.0) * 0.78
          + LEAST(COALESCE(ts_rank_cd(mc.search_tsv, plainto_tsquery('simple', CAST(:q AS text))), 0.0), 1.0) * 0.22
        ) DESC
        LIMIT CAST(:lim AS integer)
    """
    params: dict[str, object] = {
        "cid": circle_id,
        "uid": user_id,
        "is_admin": is_admin,
        "q": query,
        "doc_id": document_id,
        "cat": category,
        "mtype": memory_type,
        "contrib": contributor_id,
        "inc_docs": include_documents,
        "lim": max(top_k * 2, 12),
    }
    if query_vec is not None:
        params["qvec"] = _format_pgvector(query_vec)

    rows = (await db.execute(text(sql), params)).mappings().all()
    results: list[RetrievedChunk] = []
    seen_entities: set[str] = set()
    for r in rows:
        vs = float(r["vec_score"] or 0.0)
        fs = float(r["fts_score"] or 0.0)
        if document_id is None and query_vec is not None and vs < _MIN_VECTOR_SIM and fs <= 0.01:
            continue
        score = vs * 0.78 + min(fs, 1.0) * 0.22
        # Deduplicate multiple chunks from the same memory (keep highest-scoring chunk unless doc Q&A).
        dedup_key = f"doc:{r['document_id']}:{r['page_number']}" if r["document_id"] else f"mem:{r['memory_id']}"
        if document_id is None and dedup_key in seen_entities:
            continue
        seen_entities.add(dedup_key)
        is_doc = r["document_id"] is not None and r["memory_id"] is None
        results.append(
            RetrievedChunk(
                chunk_id=r["chunk_id"],
                circle_id=r["circle_id"],
                memory_id=r["memory_id"],
                document_id=r["document_id"],
                source_id=r["source_id"],
                title=(r["doc_name"] if is_doc else r["mem_title"]) or "Family memory",
                chunk_text=r["chunk_text"],
                category="document" if is_doc else (r["mem_category"] or "story"),
                memory_type="semantic" if is_doc else (r["mem_type"] or "semantic"),
                source_type="document" if is_doc else (r["src_type"] or "manual"),
                contributor_id=r["doc_owner"] if is_doc else r["mem_contrib"],
                contributor_name=r["contributor_name"],
                original_language="en-IN" if is_doc else (r["mem_lang"] or "en-IN"),
                page_number=r["page_number"],
                visibility=(r["doc_vis"] if is_doc else r["mem_vis"]) or "circle",
                is_outdated=bool(r["mem_outdated"]) if not is_doc else False,
                created_at=r["created_at"].isoformat() if hasattr(r["created_at"], "isoformat") else str(r["created_at"]),
                score=round(score, 4),
                vector_score=round(vs, 4),
                lexical_score=round(fs, 4),
            )
        )
        if len(results) >= top_k:
            break
    return results


async def _search_sqlite(
    db: AsyncSession,
    *,
    circle_id: str,
    user_id: str,
    is_admin: bool,
    permitted_ids: set[str],
    query: str,
    query_vec: list[float] | None,
    top_k: int,
    document_id: str | None,
    category: str | None,
    memory_type: str | None,
    contributor_id: str | None,
    include_documents: bool,
) -> list[RetrievedChunk]:
    """SQLite-compatible hybrid search (used by automated pytest tests)."""
    chunks = (
        await db.execute(
            select(MemoryChunk).where(MemoryChunk.circle_id == circle_id, MemoryChunk.is_active.is_(True))
        )
    ).scalars().all()

    scored: list[RetrievedChunk] = []
    for ch in chunks:
        if document_id is not None:
            if ch.document_id != document_id:
                continue
        mem = await db.get(FamilyMemory, ch.memory_id) if ch.memory_id else None
        doc = await db.get(FamilyDocument, ch.document_id) if ch.document_id else None
        src = await db.get(MemorySource, ch.source_id) if ch.source_id else None

        is_doc = doc is not None and mem is None
        if is_doc:
            if document_id is None and (not include_documents or category or memory_type or contributor_id):
                continue
            if not _can_view_doc(doc, user_id=user_id, is_admin=is_admin):
                continue
            owner = await db.get(Profile, doc.uploaded_by)
            title = doc.name
            cat = "document"
            mtype = "semantic"
            stype = "document"
            cid = doc.uploaded_by
            cname = owner.display_name if owner else "Family member"
            lang = "en-IN"
            vis = doc.visibility
            outdated = False
        elif mem is not None:
            if document_id is not None:
                continue
            if not _can_view_memory(mem, user_id=user_id, is_admin=is_admin, permitted_memory_ids=permitted_ids):
                continue
            if category and mem.category != category:
                continue
            if memory_type and mem.memory_type != memory_type:
                continue
            if contributor_id and mem.contributor_id != contributor_id:
                continue
            contrib = await db.get(Profile, mem.contributor_id)
            title = mem.title
            cat = mem.category
            mtype = mem.memory_type
            stype = src.source_type if src else "manual"
            cid = mem.contributor_id
            cname = contrib.display_name if contrib else "Family member"
            lang = mem.original_language
            vis = mem.visibility
            outdated = mem.is_outdated
        else:
            continue

        vs = cosine_similarity(query_vec, ch.embedding) if (query_vec and ch.embedding) else 0.0
        lex_text = f"{title} {ch.chunk_text} {ch.canonical_search_text or ''}"
        fs = _lexical_overlap(query, lex_text)
        if document_id is None and vs < _MIN_VECTOR_SIM and fs <= 0.15:
            continue
        score = vs * 0.72 + min(fs, 1.0) * 0.28
        scored.append(
            RetrievedChunk(
                chunk_id=ch.id,
                circle_id=ch.circle_id,
                memory_id=ch.memory_id,
                document_id=ch.document_id,
                source_id=ch.source_id,
                title=title,
                chunk_text=ch.chunk_text,
                category=cat,
                memory_type=mtype,
                source_type=stype,
                contributor_id=cid,
                contributor_name=cname,
                original_language=lang,
                page_number=ch.page_number,
                visibility=vis,
                is_outdated=outdated,
                created_at=ch.created_at.isoformat(),
                score=round(score, 4),
                vector_score=round(vs, 4),
                lexical_score=round(fs, 4),
            )
        )

    scored.sort(key=lambda r: r.score, reverse=True)
    results: list[RetrievedChunk] = []
    seen: set[str] = set()
    for item in scored:
        key = f"doc:{item.document_id}:{item.page_number}" if item.document_id else f"mem:{item.memory_id}"
        if document_id is None and key in seen:
            continue
        seen.add(key)
        results.append(item)
        if len(results) >= top_k:
            break
    return results
