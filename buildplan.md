# BaatLoop — Engineering Build Plan

**Version:** 4.0  
**Last updated:** 28 December 2026  
**Companion documents:** `prd.md`, `design.md`  
**Stack:** React 19 + TypeScript + Vite + Tailwind v4 + shadcn/ui + TanStack Router/Query · FastAPI + SQLAlchemy 2 Async · Supabase PostgreSQL + `pgvector` 0.8.2 + `pg_trgm` + Auth + Private Storage · Sarvam AI

---

## 1. Migration & Schema (`supabase/migrations/0006_family_memory_rag.sql`)

Additive, RLS-enabled migration (`TO authenticated`, `(select auth.uid())`, `app_private.is_circle_member(circle_id)`), enabling `vector` (`pgvector` 0.8.2) and `pg_trgm`:

- **Alter `family_documents`:** add `visibility` (`private`|`selected`|`circle`, default `circle`), `extraction_status` (`pending`|`extracting`|`indexing`|`ready`|`failed`), `page_count` (int), `summary` (text).
- **Alter `family_quests`:** add `source_memory_ids` (JSONB array of memory IDs).
- **`memory_sources`:** original source record (`voice`|`text`|`document`|`conversation`|`three_generations`|`quest`|`manual`), `source_ref_id`, `contributor_id`, `title`, `original_text`, `original_language`, `original_audio_path`, `source_metadata` JSONB, `processing_status`, `visibility`.
- **`family_memories`:** structured user-approved knowledge (`source_id`, `title`, `content`, `facts_json` JSONB, `memory_type` `episodic`|`semantic`|`procedural`, `category`, `contributor_id`, `original_language`, `visibility`, `approval_status` `pending`|`approved`|`rejected`, `confidence`, `is_active`, `is_outdated`, `revision_number`).
- **`memory_permissions`:** per-memory grants when `visibility = 'selected'` (`memory_id`, `user_id`, `access_level` `view`|`edit`, unique `(memory_id, user_id)`).
- **`memory_revisions`:** edit history (`memory_id`, `revision_number`, `previous_title`, `new_title`, `previous_content`, `new_content`, `modified_by`, `changed_at`).
- **`memory_chunks`:** searchable indexed units for approved memories and ready documents (`memory_id`, `document_id`, `source_id`, `circle_id`, `chunk_text`, `canonical_search_text`, `embedding vector(768)` on Postgres / JSON float array on SQLite, `search_tsv tsvector`, `metadata_json` JSONB, `chunk_index`, `page_number`, `timestamp_start`, `timestamp_end`, `is_active`). HNSW index on `embedding` (`vector_cosine_ops`) + GIN index on `search_tsv`.
- **`chat_sessions`:** persistent Ask BaatLoop sessions (`user_id`, `circle_id`, `title`, `selected_language`, `document_id`, `created_at`, `updated_at`).
- **`chat_messages`:** session messages (`session_id`, `role`, `content`, `audio_path`, `response_metadata` JSONB, `created_at`).

---

## 2. Backend Modules & Phases

### Phase 2 — RAG Foundation & Sarvam Adapters
- `backend/app/services/sarvam/embeddings.py` — add `embed_documents()` (`title: none | text: {chunk}`) and `embed_query()` (`task: search result | query: {query}`), batching + graceful empty handling.
- `backend/app/services/sarvam/chat.py` — add `generate_with_tools()` supporting native OpenAI-compatible `tools` / `tool_calls` on `/v2/chat/completions`.
- `backend/app/services/sarvam/document_ai.py` — return page-level blocks (`pages: list[ParsedPage]`) alongside `parsed_text` & `extracted`, preserving page numbers for citations.
- `backend/app/services/storage.py` — add `image/tiff` to `ALLOWED_DOCUMENT_TYPES`.
- `backend/app/services/memory/chunking.py` — document-aware & recipe-preserving chunking (retains title, page number, section, contributor, language).
- `backend/app/services/memory/rag.py` — permission-aware **hybrid retrieval** combining vector cosine similarity (`pgvector` `<=>` on Postgres, exact cosine on SQLite) + full-text ranking (`ts_rank_cd` on Postgres, token overlap on SQLite) via Reciprocal Rank Fusion (RRF), strictly pre-filtering `circle_id`, `is_active`, `approval_status='approved'`, and `visibility` (`circle`, `private` owner, or `selected` permission grant) BEFORE passing chunks to the LLM.

### Phase 3 — Family Memory Engine
- `backend/app/services/memory/extractor.py` — structured extraction via `sarvam-105b-conversations` (`memory_type`, `category`, `title`, `content`, `facts: [{field, value, sourceQuote}]`, `confidence`, never invents quantities or missing facts).
- `backend/app/services/memory/indexer.py` — embed & upsert `memory_chunks` once per revision (reuse unchanged chunks; purge immediately on delete/reject/unapprove).
- `backend/app/api/v1/memories.py` — endpoints:
  - `POST /api/v1/memories` (manual create, optional immediate approve)
  - `POST /api/v1/memories/extract` (extract pending memory from voice/text/message/doc/ThreeGen/quest source)
  - `GET /api/v1/memories` (filters: `circleId`, `category`, `memoryType`, `approvalStatus`, `visibility`, `contributorId`)
  - `GET /api/v1/memories/{memory_id}` (with source, audio signed URL, revisions, permissions)
  - `PATCH /api/v1/memories/{memory_id}` (records revision, updates permissions, re-indexes if approved)
  - `POST /api/v1/memories/{memory_id}/approve` (approves & indexes chunks, or rejects & purges)
  - `DELETE /api/v1/memories/{memory_id}` (deletes memory + purges derived chunks)
  - `POST /api/v1/memories/search` (permission-filtered hybrid RAG search)

### Phase 4–5–7 — Ask BaatLoop Chatbot, Voice Query & Native Tool Calling
- `backend/app/services/chat/tools.py` — allowlisted tool definitions & handlers (`search_family_memories`, `get_memory_details`, `propose_memory`, `generate_family_quest`, `create_three_generations_activity`). Mutating actions return **preview payloads** (`suggestedActions`) requiring explicit user confirmation via confirm endpoints — the LLM never executes unrestricted writes!
- `backend/app/api/v1/chat.py` — endpoints:
  - `POST /api/v1/chat/sessions`, `GET /api/v1/chat/sessions`, `GET /api/v1/chat/sessions/{session_id}`, `DELETE /api/v1/chat/sessions/{session_id}`
  - `POST /api/v1/chat/sessions/{session_id}/messages` (RAG + tool loop + grounded citations + optional Bulbul TTS playback)
  - `POST /api/v1/chat/voice-query` (multipart audio → `saaras:v4` STT → returns transcript + RAG answer + optional `bulbul:v4-flash` audio)
  - `POST /api/v1/chat/actions/confirm` (executes user-approved `create_family_quest`, `propose_memory`, or `create_three_generations_activity` preview!)

### Phase 6 — Document Q&A & Cross-Module Bridges
- Extend `backend/app/api/v1/documents.py`:
  - `GET /api/v1/documents/{document_id}/status`
  - `POST /api/v1/documents/{document_id}/chat` (explicit single-document RAG Q&A with page citations, isolated from unrelated family queries)
  - `POST /api/v1/documents/{document_id}/propose-memory` (extract structured pending memory preserving page references)
  - Auto-chunk & index ready documents into `memory_chunks` (with `document_id`, `page_number`, `visibility`) and purge chunks on delete.
- Extend `conversations.py` (`POST /messages/{message_id}/propose-memory`) & `three_generations.py` / `quests.py` (`source_memory_ids` support + propose memory from responses).

---

## 3. Frontend Implementation (Extend Existing App)
- Navigation (`nav.ts`, `MobileBottomNav.tsx`):
  - Desktop: `Home`, `Ask BaatLoop`, `Family Memories`, `Conversations`, `Family Quests`, `Three Generations`, `Family Circle`, `Family Library`, `Settings`.
  - Mobile bottom nav: `Home`, `Ask`, `Memories`, `Quests`, `Family`.
- New routes:
  - `/app/ask` (`src/routes/app.ask.tsx`) — central Ask BaatLoop RAG chatbot with history sidebar, language selector, voice composer (`MediaRecorder` → preview → transcript), Bulbul playback, document selector, clickable source citation cards, suggested follow-ups, and **action preview confirmation cards**.
  - `/app/memories` (`src/routes/app.memories.tsx`) — searchable Memory Library with approval queue (`Pending Review`), category/type/visibility tabs, Add Memory dialog, Memory detail drawer (original audio, source quotes, revisions, permissions editor, mark outdated, approve/reject/delete).
- Updated screens:
  - `/app/home` — recent memories + Ask BaatLoop quick prompt box + existing Relay/Quests/3 Gen/Challenge cards.
  - `/app/library` — processing status, **Chat with this document** shortcut, and **Save to Family Memory** button.
  - `/app/conversations/$id` — **Save to memory** action button on voice/text messages.
  - `/` — updated headline *"Your family's memories. One intelligent conversation."*

---

## 4. Verification Strategy
- Mocked Sarvam unit & integration tests (`pytest`): ingestion, structured extraction, approval/reject, chunking, `embeddinggemma-2` task prefixes, hybrid retrieval, cross-lingual golden dataset (HI/KN/BN/EN), strict abstention, revision re-index, deleted-memory exclusion, cross-family & private/selected `403`/isolation, prompt-injection defense, document Q&A page citations, native tool-call preview & confirm flow.
- Frontend tests (`tsc --noEmit`, `vitest`, `vite build`): routes & components.
- Bounded live Sarvam smoke checks (`embeddinggemma-2`, `sarvam-105b-conversations` tool call, grounded RAG answer, `bulbul:v4-flash` reply) + live Chrome E2E QA (`1440px` & `390px`) + secret scan + push to `origin/main`.
