# BaatLoop — Product Requirements Document (PRD)

**Version:** 4.0  
**Last updated:** 28 December 2026  
**Product:** BaatLoop  
**Tagline:** *Your family's memories. One intelligent conversation.*  
**Track:** Sarvam Year-End Hackathon — **Call Family More**  
**Status:** Active full-stack specification (RAG-based Family Memory Engine + 5 connected modules, zero telephony dependencies)

---

## 1. Product Vision

Family knowledge — recipes, festival traditions, childhood stories, letters, and everyday conversations — gets scattered across voice notes, chats, and scanned papers. Over time, younger generations lose the stories behind how their family lives.

**BaatLoop** brings those memories together into a **searchable, permission-aware, multilingual family memory** powered by **pgvector + Sarvam EmbeddingGemma 2 + Sarvam 105B**, accessed through **Ask BaatLoop**, a grounded conversational companion.

### Five Connected Product Modules

1. **Family Memory Engine (`P0`)** — Persistent, structured, user-approved knowledge base preserving original sources, contributors, facts with source quotes, memory types (`episodic`, `semantic`, `procedural`), visibility (`private`, `selected`, `circle`), revision history, and `embeddinggemma-2` (768-dim) hybrid RAG indexing.
2. **Ask BaatLoop (`P0`)** — The central RAG chatbot supporting persistent sessions, text & voice input (`saaras:v4`), spoken answers (`bulbul:v4-flash`), regional-language conversations, explicit **Chat with Document** mode, evidence citations linking to original memories/pages, strict abstention (never fabricates family facts), and controlled native tool calling (`search_family_memories`, `propose_memory`, `generate_family_quest`, `create_family_quest` with preview/confirmation, `create_three_generations_activity`).
3. **Family Quests (`P0`)** — Memory-backed daily, weekly, group, and individual activities across 6 categories, creatable directly from **Ask BaatLoop** (with preview & approval), with voice/text submissions, non-competitive collective rewards, and memory proposals from completed responses.
4. **Conversation Relay (`P0`)** — Multilingual async voice & text conversations (`saaras:v4` → `sarvam-translate:v1`/`mayura:v1` → `bulbul:v4-flash`), reactions, AI follow-ups, **Pass the Conversation**, and explicit **Save to Family Memory** proposal per message (never auto-saves private chats).
5. **Three Generations (`P0`)** — *"One Question. Three Perspectives."* Async voice/text responses across generations, grounded **Family Perspective Map**, clearly labelled AI-narrated **Family Roundtable** (`bulbul:v4-flash`), and bridges back into Family Quests, Conversation Relay, and Memory proposals.

---

## 2. Repository Audit Inventory (28 December 2026)

| Feature / Module | Status before v4.0 | v4.0 Action |
|---|---|---|
| Supabase Auth (JWT ES256, refresh, password reset) | Implemented & working | Preserve intact |
| Family Circles, Invites (hashed), RLS, Storage | Implemented & working | Preserve; extend `storage.py` with `image/tiff` |
| Conversation Relay (`saaras:v4`, `sarvam-translate:v1`/`mayura:v1`, chunked `bulbul:v4-flash`, follow-ups, Pass, reactions) | Implemented & live QA verified | Add explicit **Save to Family Memory** proposal button |
| Family Quests (6 categories, AI generator, collective points, dedup guard, Relay bridge) | Implemented & live QA verified | Add `source_memory_ids` & chatbot tool creation with preview |
| Three Generations (10+1 categories, Perspective Map, chunked Roundtable audio, bridges) | Implemented & live QA verified | Add chatbot creation tool & memory proposal from responses |
| Family Documents (`doc-ai/v1/job/parse` + field extraction) | Implemented & working | Extend `family_documents` with `visibility`, `extraction_status`, `page_count`, chunking, pgvector indexing & **Chat with Document** |
| `embeddinggemma-2` adapter (`embeddings.py`) | Partially implemented (no task prefixes) | Add required prefixes (`title: none \| text:` & `task: search result \| query:`) + cross-lingual benchmark |
| Usage ledger (`ai_job_runs`) & Model Lab | Implemented & working | Track every embedding, RAG chat, tool call, extraction & TTS job |
| **Family Memory Engine** (`memory_sources`, `family_memories`, `memory_permissions`, `memory_revisions`, `memory_chunks`, pgvector hybrid search) | Not implemented | Build in Phases 2–3 |
| **Ask BaatLoop** (persistent chat sessions, RAG citations, voice Q&A, native tool calling with preview/confirm) | Not implemented | Build in Phases 4–7 |
| Voice Agents / Samvaad / Telephony | Excluded | Not required; zero dependencies in active v4.0 UX |

---

## 3. Verified Live Sarvam Capabilities (28 December 2026)

- **`embeddinggemma-2` (`/v2/embeddings`):** 768 dimensions; live cross-lingual benchmark achieved **100% Top-1 Recall@1** querying Hindi (`0.7657`), Kannada (`0.7593`), and Bengali (`0.7863`) memories in English with +0.11 to +0.13 margin using documented task prefixes.
- **`sarvam-105b-conversations` (`/v2/chat/completions`):** Native OpenAI-compatible `tools` / `tool_calls` verified live (`finish_reason: "tool_calls"`), fast structured JSON (361–668 ms, low credit usage). Used for interactive RAG chat, extraction, tool calling, and structured JSON; `sarvam-105b` retained with `3000` token floor for deep reasoning / Model Lab.
- **`saaras:v4` (`/speech-to-text`):** Voice transcription & language detection (REST up to 30 s; longer recordings use honest duration validation / Batch endpoint guidance).
- **`bulbul:v4-flash` (`/text-to-speech`):** Chunked (`<= 480` chars) & PCM-WAV-stitched playback for 11 supported Indian languages + English; unsupported languages display text-only honestly.
- **`sarvam-translate:v1` & `mayura:v1`:** Formal/22-language and colloquial/code-mixed translation.
- **Document AI (`/doc-ai/v1/job/parse`):** Async PDF/image/TIFF/DOCX parsing with page-level blocks.
- **`sarvam-prism`:** Optional structured classification/ranking (not called unnecessarily on every chat turn).

---

## 4. Security, Privacy & Credit Rules

- **Strict Grounding & Prompt-Injection Defense:** Retrieved memories and document chunks are passed strictly as delimited evidence (`<evidence>`), never executable instructions. Answers must cite exact retrieved `memory_id` / `document_id` / page / contributor. When no evidence meets relevance thresholds, Ask BaatLoop explicitly states it was not found in family memories and offers to ask a family member (never fabricates family history).
- **Explicit Approval & Permissions:** Conversations never auto-save into Family Memory. Memories support `private` (contributor/owner), `selected` (explicit `memory_permissions` rows), and `circle` (active circle members). Permissions are enforced **inside** the RAG retrieval query prior to returning any chunk to the LLM.
- **Deletions & Revisions:** Editing a memory records a `memory_revisions` entry and re-embeds affected chunks; deleting a memory removes all derived `memory_chunks` so deleted facts are never retrievable again.
- **Credit Budget (~₹1,999 Indus):** Embed once per memory/chunk revision; cache translations & TTS; cap retrieval `top_k` (`6` default); never run all models per request; mock Sarvam in automated tests; display honest `ai_job_runs` estimates (never fake wallet balances).

---

## 5. End-to-End Acceptance Criteria

1. Save manual memory, voice-message memory proposal, or uploaded PDF/image/DOCX → review & approve → `memory_chunks` indexed with 768-dim `embeddinggemma-2` vector.
2. Query in English about a Hindi/Kannada/Bengali approved memory → retrieves accurate source, grounded answer, clickable citation card, and optional Bulbul spoken playback.
3. Ask about an unsaved topic → abstains cleanly without hallucinating.
4. Edit or delete a memory → revision saved / derived chunks purged → deleted memory is no longer returned by search or chatbot.
5. Unauthorized stranger or non-permitted member cannot retrieve `private` or `selected` memories or documents via search, chat, or direct API.
6. Upload a family recipe document → Document AI parses with page numbers → **Chat with Document** answers with page citation → **Save to Family Memory** creates a pending memory.
7. Ask BaatLoop *"Create a challenge using Nani's recipe"* → native tool calls `search_family_memories` → returns preview card → user clicks **Approve & Create** → Family Quest is created with `source_memory_ids`.
8. Desktop (`1440px`) and mobile (`390px`) render zero horizontal overflow, zero console errors, zero failed network requests.
