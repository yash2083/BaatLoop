# BaatLoop

BaatLoop helps families stay meaningfully connected across languages through asynchronous multilingual voice conversations (**Conversation Relay**), thoughtful prompts, and a 7-day reconnect challenge — powered by Sarvam AI.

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

Apply `supabase/migrations/0001_initial_schema.sql` to your Supabase project (via Supabase CLI or SQL Editor), then set `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_JWT_SECRET` (or JWKS), `SUPABASE_SERVICE_ROLE_KEY`, and `STORAGE_BACKEND=supabase` in `backend/.env`.

### 4. Sarvam AI integration

Add `SARVAM_API_KEY` to `backend/.env` only. The backend includes adapters for:
- **Saaras v4** (`saaras:v4`) — speech-to-text & language detection
- **Mayura** (`mayura:v1`) & **Sarvam-Translate** (`sarvam-translate:v1`) — smart conversational vs formal/22-language routing
- **Bulbul v4 Flash** (`bulbul:v4-flash`) — translated TTS audio variants
- **Dictate** — spoken input → raw transcript + polished text
- **Sarvam 105B** (`sarvam-105b`) & Token Factory `/v2` chat models — optional reply/prompt drafts (never auto-sent)
- **Sarvam Prism** & **Clef** — bounded decision/scoring APIs
- **EmbeddingGemma 2** — vector embeddings & similarity
- **Sarvam Vision / Document AI** — async invitation/document parsing & review
- **Dubbing**, **Voice Agents**, and **Managed Agents** — isolated behind explicit feature flags (disabled by default)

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
