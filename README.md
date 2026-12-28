# BaatLoop — *Discover a reason to connect. Keep every story alive.*

BaatLoop is an AI-powered multilingual family connection and memory platform built for the Sarvam Year-End Hackathon (*Call Family More* track). It integrates **WebRTC in-app calling** (LiveKit SFU — **no PSTN/telephony**), **AI Conversation Nudges**, **AI Call Companion**, **Voice Message Chains**, **Ask Grandma**, **Family Call Challenges**, and a transparent **Family Connection Score** right alongside the v4.0 **Family Memory Engine**, **Ask BaatLoop**, **Family Quests**, **Conversation Relay**, and **Three Generations**.

## Core experiences (v5.0)

1. **AI-Powered Conversation Nudges** (`/app/home`) — Memory-grounded, non-repeating, zero-guilt conversation starters with *Start a call*, *Send voice message*, *View memory*, *Remind later* (snooze), *Save*, and *Dismiss* actions.
2. **In-App Family Voice & Video Calling** (`/app/connect`) — LiveKit SFU WebRTC rooms (1:1 audio, 1:1 video, group calls), scheduling, incoming/declined/missed/cancelled/ended lifecycle, and backend-minted HS256 JWT access tokens. Honestly disables live media streams when `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` are unset.
3. **AI Call Companion** (`/app/connect`) — Optional *Before / During / After* grounded starters from approved memories & active quests. Never listens to or records call audio automatically; post-call notes propose **pending** memories only.
4. **Voice Message Chains** (`/app/chains`) — Chronological connected voice/text timeline with **Forward with personal question** (shares only that single message — never leaks sibling private messages), AI summary, and optional *Start a group call* button.
5. **Ask Grandma** (`/app/home`) — Weekly memory-grounded learning question for elders/relatives with skip/regenerate, text or voice (`saaras:v4`) completion, and optional pending memory proposal.
6. **Family Call Challenges** (`/app/quests`) — 6 preset challenges (`5-Minute Connect`, `Grandma's Stories`, `Sunday Family Hour`, `Recipe Exchange`, `Generations Connect`, `Just Checking In`) with transparent `Verified call` / `Verified voice` / `Self-reported` badges and shared milestones.
7. **Family Connection Score** (`/app/home` & `/app/connect`) — Explainable weekly `0–100` score based on participating member breadth (25), completed call count — never duration (25), voice messages (20), activities (15), and approved memories (15), with privacy opt-out (`trackConnectionActivity`) in Settings.
8. **Family Memory Engine & Ask BaatLoop** (`/app/memories`, `/app/ask`) — Hybrid `pgvector` (`embeddinggemma-2`, 768-dim) + Postgres FTS RAG, document page citations, user-approved memories, and native `sarvam-105b-conversations` tool calling.
9. **Conversation Relay & Three Generations** (`/app/conversations`, `/app/three-generations`) — Multilingual voice messages (`saaras:v4` → `sarvam-translate:v1`/`mayura:v1` → chunked `bulbul:v4-flash`), AI follow-ups, *Family Perspective Map*, and AI-narrated *Family Roundtable*.

## Architecture

- **Frontend (`src/`):** TanStack Start, React 19, TypeScript, Tailwind CSS v4, shadcn/ui, TanStack Query.
  - Runs out of the box in **demo mode** (local synthetic family data) when `VITE_API_BASE_URL` is unset.
  - Switches automatically to the FastAPI backend once `VITE_API_BASE_URL` is set.
- **Backend (`backend/`):** Python 3.11+ FastAPI, SQLAlchemy 2.0 (async), Pydantic v2, private media storage with HMAC-signed or Supabase Storage expiring URLs, and server-side Sarvam AI adapters.
- **Database (`supabase/migrations/`):** PostgreSQL schema with Row-Level Security (RLS), private storage buckets, and Realtime publication on message status tables.

The browser **never** calls Sarvam APIs or holds `SARVAM_API_KEY`.

## Quick start

### 1. Frontend (demo mode or connected)

```sh
npm install
npm run dev
```

To connect to the local FastAPI backend, copy `.env.example` to `.env`:

```sh
cp .env.example .env
# VITE_API_BASE_URL=http://localhost:8000
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to enable Supabase Auth; leave them empty for local FastAPI dev auth (`ALLOW_DEV_AUTH=true`).

### 2. Backend (FastAPI)

Using [`uv`](https://docs.astral.sh/uv/):

```sh
cd backend
cp .env.example .env
uv venv && source .venv/bin/activate
uv pip install -e ".[dev]"
uvicorn app.main:app --reload --port 8000
```

API docs are served at `http://localhost:8000/docs`, and health check at `http://localhost:8000/api/v1/health`.

### 3. Supabase PostgreSQL migration

Apply migrations `0001` through `0007_connect_nudges_chains_score.sql` in `supabase/migrations/` to your Supabase project (via Supabase CLI or SQL Editor). Migration `0006` enables `vector` (`pgvector` 0.8.2) and `pg_trgm` in the `extensions` schema and creates RLS-protected memory, chunk, revision, permission, and chat tables. Migration `0007` adds `conversation_nudges`, `call_rooms`, `call_participants`, `call_events`, `weekly_learning_activities`, `connection_activity_events`, message chain linkage columns, quest verification metadata, and privacy toggles. Then set `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_JWT_SECRET` (or JWKS), `SUPABASE_SERVICE_ROLE_KEY`, and `STORAGE_BACKEND=supabase` in `backend/.env`.

To enable live WebRTC audio/video streams in `/app/connect` (between 2+ authenticated users), also set `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` in `backend/.env` (from LiveKit Cloud or a self-hosted LiveKit SFU server). When unset, `/app/connect` honestly disables live streams while keeping scheduling, call history, AI Call Companion, and Family Connection Score active.

### 4. Sarvam AI integration

Add `SARVAM_API_KEY` to `backend/.env` only. The backend includes adapters for:
- **Saaras v4** (`saaras:v4`) — speech-to-text & language detection
- **Mayura** (`mayura:v1`) & **Sarvam-Translate** (`sarvam-translate:v1`) — smart conversational vs formal/22-language routing
- **Bulbul v4 Flash** (`bulbul:v4-flash`) — translated TTS audio variants & Family Roundtable narration (automatically chunked under 500 chars and stitched as a single WAV)
- **Dictate** — spoken input → raw transcript + polished text
- **Sarvam 105B** (`sarvam-105b` for reasoning & `sarvam-105b-conversations` for fast low-credit structured JSON) & Token Factory `/v2` chat models
- **Sarvam Prism** & **Clef** — bounded decision/scoring APIs (`follow-ups`, quest category selection)
- **EmbeddingGemma 2** — vector embeddings & similarity
- **Sarvam Vision / Document AI** — async letter/recipe/invitation parsing with bridges into Family Quests & Three Generations

### 5. WhatsApp chatbot (Sarvam official cookbook)

Sarvam does not expose a public self-serve REST API for a built-in Indus WhatsApp bot number (*Samvaad* WhatsApp channels are enterprise/on-request). Instead, the official **docs.sarvam.ai** WhatsApp Bot cookbook pairs **Twilio WhatsApp** with Sarvam's speech & language APIs (`saaras:v4` for OGG/Opus voice notes, `mayura:v1` / `sarvam-translate:v1`, and `bulbul:v4-flash`).

BaatLoop implements both **Twilio WhatsApp** (default: `WHATSAPP_PROVIDER=twilio`, webhook `POST /api/v1/whatsapp/webhook/twilio`) and **Meta WhatsApp Cloud API** (`WHATSAPP_PROVIDER=meta`, webhook `GET/POST /api/v1/whatsapp/webhook`). Set `ENABLE_WHATSAPP=true` and the provider credentials in `backend/.env` only.

## Verification

```sh
# Frontend
npx tsc --noEmit
npm test
npm run build

# Backend
cd backend
pytest
```
