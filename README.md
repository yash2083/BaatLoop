# BaatLoop — *Discover a reason to connect. Keep every story alive.*

BaatLoop is an AI-powered multilingual family connection and memory platform built for the Sarvam Year-End Hackathon (*Call Family More* track). It integrates **in-app audio/video calling** (LiveKit SFU — **no PSTN/telephony required**), **AI Conversation Nudges**, **AI Call Companion**, **Voice Chains**, **Ask Grandma**, **Family Call Challenges**, and a transparent **Family Connection Score** right alongside the **Family Memory Engine**, **Ask BaatLoop**, **Family Quests**, **Conversations**, and **Three Generations**.

> **Live app:** [baatloop.vercel.app](https://baatloop.vercel.app) · **API health:** [baatloop-api.onrender.com/health](https://baatloop-api.onrender.com/health)  
> **Demo script:** [demo script.md](demo%20script.md) · **Audio sample:** [baatloop-bulbul-sample.wav](https://baatloop.vercel.app/demo-audio/baatloop-bulbul-sample.wav)

## Demo login (for judges)

1. *(Optional warm-up)* Open [baatloop-api.onrender.com/health](https://baatloop-api.onrender.com/health) ~30 seconds before signing in if the Render free-tier backend is asleep.
2. Go to [baatloop.vercel.app/auth?mode=login](https://baatloop.vercel.app/auth?mode=login) and stay on the **Sign in** tab.
3. Sign in with the dedicated, isolated judge account *(passwords are provided privately in the hackathon submission form so public bots cannot exhaust shared Sarvam credits or alter the seeded circle)*:
   - **Primary login (Owner — `Aarav Sharma`, English):** `judge@baatloop.app`
   - **Optional 2nd login (for 2-device WebRTC calling — `Nani`, Hindi):** `nani.demo@baatloop.app`
4. Explore the seeded **`Sharma Demo Family`** circle (6 members across English, Hindi, Bengali, and Kannada):
   - **Home (`/app/home`):** AI Conversation Nudges, Ask Grandma weekly prompt, 7-Day Reconnect Challenge (`1 of 7 done`), and Family Connection Score (`57 / 100`).
   - **Connect (`/app/connect`):** LiveKit Cloud audio/video calling, 2 scheduled calls, and optional AI Call Companion starters.
   - **Conversations & Voice Chains (`/app/conversations`, `/app/chains`):** Playable Hindi, Kannada, and Bengali voice notes with translations + a forwarded single-message Voice Chain.
   - **Family Memories & Ask BaatLoop (`/app/memories`, `/app/ask`):** 7 approved memories (including a `Private` note), 2 pending drafts to approve/reject, and 2 grounded cross-lingual RAG chats with source citations.
   - **Three Generations (`/app/three-generations`):** Completed Sunday Perspective Map + playable 55s AI-narrated **Family Roundtable** WAV, plus an open `Technology` prompt waiting for Aarav's reply.
   - **Family Library & Quests (`/app/library`, `/app/quests`):** Indexed recipe/heritage booklet (`Sharma_Family_Monsoon_Booklet.txt`), 6 Call Challenges, and 1 completed quest with badge.
   - *(Note: `/dev/model-lab` intentionally returns `403` for non-developer accounts.)*

**Prefer a fresh account?** Switch to **Create account** on the login screen — signup uses instant server-side confirmation so you can create your own private family circle immediately.

## Core experiences (v5.0)

1. **AI-Powered Conversation Nudges** (`/app/home`) — Memory-grounded, non-repeating, zero-guilt conversation starters with *Start a call*, *Send voice message*, *View memory*, *Remind later* (snooze), *Save*, and *Dismiss* actions.
2. **In-App Family Voice & Video Calling** (`/app/connect`) — LiveKit SFU WebRTC rooms (1:1 audio, 1:1 video, group calls), scheduling, incoming/declined/missed/cancelled/ended lifecycle, and backend-minted HS256 JWT access tokens. Honestly disables live media streams when `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` are unset.
3. **AI Call Companion** (`/app/connect`) — Optional *Before / During / After* grounded starters from approved memories & active quests. Never listens to or records call audio automatically; post-call notes propose **pending** memories only.
4. **Voice Chains** (`/app/chains`) — Chronological connected voice/text timeline with **Forward with question** (shares only that single message — never leaks sibling private messages), AI summary, and optional *Start a group call* button.
5. **Ask Grandma** (`/app/home`) — Weekly memory-grounded learning question for elders/relatives with skip/regenerate, text or voice (`saaras:v4`) completion, and optional pending memory proposal.
6. **Family Call Challenges** (`/app/quests`) — 6 preset challenges (`5-Minute Connect`, `Grandma's Stories`, `Sunday Family Hour`, `Recipe Exchange`, `Generations Connect`, `Just Checking In`) with transparent `Verified call` / `Verified voice` / `Self-reported` badges and shared milestones.
7. **Family Connection Score** (`/app/home` & `/app/connect`) — Explainable weekly `0–100` score based on participating member breadth (25), completed call count — never duration (25), voice messages (20), activities (15), and approved memories (15), with privacy opt-out (`trackConnectionActivity`) in Settings.
8. **Family Memory Engine & Ask BaatLoop** (`/app/memories`, `/app/ask`) — Hybrid `pgvector` (`embeddinggemma-2`, 768-dim) + Postgres FTS RAG, document page citations, user-approved memories, and native `sarvam-105b-conversations` tool calling.
9. **Conversations & Three Generations** (`/app/conversations`, `/app/three-generations`) — Multilingual voice messages (`saaras:v4` → `sarvam-translate:v1`/`mayura:v1` → chunked `bulbul:v4-flash`), AI follow-ups, *Family Perspective Map*, and AI-narrated *Family Roundtable*.

All 10 signed-in sections are accessible from the scrollable desktop sidebar and the mobile/tablet slide-over navigation drawer, alongside a redesigned v5.0 landing page (`/`).

## Architecture

```mermaid
flowchart TB
  subgraph Client["Frontend (src/) — TanStack Start + React 19 + TS"]
    UI["UI Routes & Components<br/>(Home, Connect, Chains, Ask, Memories,<br/>Quests, Three Generations, Relay)"]
    SVC["Service Layer (src/services/)<br/>TanStack Query"]
    MOCK["Demo Mode (src/services/mock)<br/>Local sample data when VITE_API_BASE_URL is unset"]
    HTTP["API Client (src/lib/api/client.ts)<br/>Auth header & error mapping"]
    LKCLIENT["livekit-client (WebRTC)<br/>Audio/video media streams"]
    UI --> SVC
    SVC --> MOCK
    SVC --> HTTP
    UI --> LKCLIENT
  end

  subgraph Backend["Backend API (backend/) — FastAPI + SQLAlchemy Async"]
    API["REST Routers (/api/v1)<br/>calls, chains, nudges, learning, connection,<br/>memories, chat, quests, conversations,<br/>three-generations, documents, whatsapp"]
    RAG["Family Memory Engine (RAG)<br/>Chunking, extraction, hybrid retrieval"]
    SCORE["Connection Score & LiveKit JWT<br/>(HS256 room tokens, zero duration bonus)"]
    ADAPT["Server-side AI & Media Adapters<br/>(SARVAM_API_KEY never leaves server)"]
    API --> RAG
    API --> SCORE
    API --> ADAPT
  end

  subgraph Supabase["Supabase (supabase/migrations/)"]
    DB["PostgreSQL + RLS<br/>pgvector (768-dim) + pg_trgm FTS"]
    AUTH["Supabase Auth (JWT)"]
    STORAGE["Private Storage Buckets<br/>(Expiring signed URLs)"]
    RT["Realtime<br/>(Message status updates)"]
  end

  subgraph External["External Services"]
    SARVAM["Sarvam AI APIs<br/>saaras:v4 · mayura:v1 · sarvam-translate:v1<br/>bulbul:v4-flash · sarvam-105b · embeddinggemma-2<br/>Prism · Dictate · Document AI"]
    LK["LiveKit Cloud / Self-hosted SFU<br/>(Optional — WebRTC audio/video)"]
    WA["Twilio / Meta WhatsApp<br/>(Optional — webhook)"]
  end

  HTTP -->|"REST / HTTPS"| API
  UI -.->|"Sign-in"| AUTH
  API -->|"JWT verification"| AUTH
  API --> DB
  RAG --> DB
  API --> STORAGE
  DB -.-> RT
  ADAPT --> SARVAM
  LKCLIENT -.->|"Media via backend-minted JWT"| LK
  SCORE -.->|"LIVEKIT_API_SECRET signs tokens"| LK
  WA -->|"Webhook POST"| API
```

The browser **never** calls Sarvam APIs or holds `SARVAM_API_KEY` or `LIVEKIT_API_SECRET`.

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

Apply migrations `0001` through `0008_rls_and_privacy_hardening.sql` in `supabase/migrations/` to your Supabase project (via Supabase CLI or SQL Editor). Migration `0006` enables `vector` (`pgvector` 0.8.2) and `pg_trgm` in the `extensions` schema and creates RLS-protected memory, chunk, revision, permission, and chat tables. Migration `0007` adds `conversation_nudges`, `call_rooms`, `call_participants`, `call_events`, `weekly_learning_activities`, `connection_activity_events`, message chain linkage columns, quest verification metadata, and privacy toggles. Migration `0008` hardens RLS with non-recursive `SECURITY DEFINER` helpers, removes admin bypass on private/selected memories and documents, protects call participant rows, and stops client-forged memory revisions/events. Then set `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_JWT_SECRET` (or JWKS), `SUPABASE_SERVICE_ROLE_KEY`, and `STORAGE_BACKEND=supabase` in `backend/.env`.

To enable live WebRTC audio/video streams in `/app/connect` (between 2+ authenticated users), create a free **LiveKit Cloud Build** project (5,000 WebRTC min/month, 50 GB data transfer, automatic STUN/TURN, no credit card) or self-host LiveKit SFU, and set `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` in `backend/.env` only. When unset, `/app/connect` honestly disables live streams while keeping scheduling, call history, AI Call Companion, and Family Connection Score active.

### Free hosting overview

| Piece | Recommended free option |
|---|---|
| WebRTC SFU media server | **LiveKit Cloud (`Build` plan)** — already provides TLS & STUN/TURN |
| Database, Auth, Private Storage | **Supabase** free tier |
| Frontend (`src/`) | **Cloudflare Workers/Pages** (matches Nitro output), **Vercel**, or **Netlify** |
| FastAPI backend (`backend/`) | **Render** free web service, **Hugging Face Spaces** (Docker), or **Oracle Cloud Always Free** VM |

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
# Frontend — 0 type errors, 16/16 Vitest passed, production build clean
npx tsc --noEmit
npm test
npm run build

# Backend — 59/59 pytest passed
cd backend
pytest
```

All automated tests mock Sarvam AI and LiveKit to preserve Indus credits. Visual desktop (`1440×900`), compact laptop (`1024×768`), tablet (`768×1024`), and mobile (`390×844`) checks passed with 0 console errors. Live 2-user WebRTC call streaming requires testing between two separate authenticated accounts.
