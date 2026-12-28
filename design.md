# BaatLoop — Frontend Design Specification

**Version:** 4.0  
**Last updated:** 28 December 2026  
**Tagline:** *Your family's memories. One intelligent conversation.*  
**Companion documents:** `prd.md`, `buildplan.md`

---

## 1. Visual System
Preserves BaatLoop's warm editorial palette (`#FAF8F4` paper, `#25343A` ink, `#BF7358` terracotta, `#819786` / `#E7EEE8` sage, `#D4AE69` / `#F7EFDD` ochre, `#E7E2D9` borders), Manrope display + Inter/Noto Sans UI, rounded 14–18px cards, `>= 44px` tap targets, zero autoplay audio, and clear separation between **Original**, **Transcript**, **Translation**, **Approved Memory**, and **AI-synthesized**.

---

## 2. Navigation
- **Desktop Sidebar:** `Home`, `Ask BaatLoop`, `Family Memories`, `Conversations`, `Family Quests`, `Three Generations`, `Family Circle`, `Family Library`, plus **Record a message** CTA and `Settings`.
- **Mobile Bottom Nav (5 items, zero overflow at 360px):** `Home`, `Ask`, `Memories`, `Quests`, `Family`.

---

## 3. Core Screen Specifications

### 3.1 Landing (`/`)
- Headline: **Your family's memories. One intelligent conversation.**
- Explains the 5 connected modules anchored by the Family Memory Engine and Ask BaatLoop.

### 3.2 Home (`/app/home`)
- Greeting, active circle, **Ask BaatLoop quick-input bar** with suggested family questions, **Recent Memories** preview, plus **Conversation Relay**, **Family Quests**, **Three Generations**, **7-Day Reconnect Challenge**, and **Weekly recap**.

### 3.3 Ask BaatLoop (`/app/ask`) — Primary Experience
- Left collapsible session history sidebar (`New chat`, past sessions, delete) — slide-over drawer on mobile.
- Header controls: active circle indicator, response **Language selector**, optional **Chat with Document** context picker.
- Message feed:
  - Evidence status pill (`Grounded in family memories`, `Not found in saved memories`, or `Document Q&A`).
  - Grounded answer text + optional **Listen** button (`bulbul:v4-flash`, labelled **AI-generated voice**; honest text-only notice if unsupported).
  - **Source citation cards** directly beneath family answers (title, contributor, date, language, source type, page number if document, click to open memory/source).
  - **Suggested follow-up chips** (tap to ask).
  - **Action Preview Cards** when a tool call proposes creating a **Family Quest**, **Three Generations activity**, or **Family Memory** — user reviews and clicks **Approve & Create** or **Dismiss**.
- Composer: text input, microphone button (`MediaRecorder` → preview → transcript edit → send), optional audio reply toggle, file attachment shortcut to Family Library.

### 3.4 Family Memories (`/app/memories`)
- Header: **Add memory** dialog, **Upload document** link (`/app/library`), semantic search bar (`POST /memories/search` hybrid vector + FTS).
- Tabs: `Approved`, `Pending review` (extracted proposals needing approval), `All`.
- Filter chips: `All`, `Recipes`, `Traditions`, `Stories`, `Events`, `People`, `Facts`, `Documents`.
- Cards display title, category, memory type (`episodic`/`semantic`/`procedural`), contributor, language, visibility badge (`Circle` / `Selected` / `Private`), approval status, confidence.
- Detail drawer/dialog: original audio playback (when voice source), exact **Source quotes**, **Approve / Reject** buttons for pending items, inline **Edit** (creates revision + re-indexes), **Visibility** selector (Private / Selected members / Circle), **Mark outdated**, and **Delete** (with confirmation explaining embeddings will be purged).

### 3.5 Family Library / Document Q&A (`/app/library`)
- Supports PDF, JPG/JPEG, PNG, TIFF, DOCX, TXT with clear processing stages (`Uploading`, `Processing`, `Extracting text`, `Indexing`, `Ready`, `Failed`).
- Per document actions: **Chat with this document** (opens `/app/ask?documentId=...`), **Save to Family Memory** (extracts structured pending memory), **Turn into Quest / Three Generations**, and **Delete**.

### 3.6 Conversation Relay, Family Quests & Three Generations
- Preserve existing polished v3.0 screens with minimal targeted bridges:
  - **Conversation Relay (`/app/conversations/:id`):** **Save to memory** button on voice/text messages (opens extraction preview -> pending memory, never auto-saves).
  - **Family Quests (`/app/quests`):** displays linked source memory badge when created from a memory via Ask BaatLoop.
  - **Three Generations (`/app/three-generations`):** optional **Save to memory** button on participant responses.
