# BaatLoop — Engineering Build Plan

**Version:** 5.0 (Shipped — UI Polish & LiveKit Cloud Connected)  
**Last updated:** 28 December 2026  
**Companion docs:** [prd.md](prd.md) · [design.md](design.md) · [README.md](README.md)  
**Stack:** React 19 + TypeScript + Vite + Tailwind v4 + shadcn/ui + TanStack Start/Router/Query + `livekit-client` · FastAPI + SQLAlchemy 2 Async + `pyjwt` (LiveKit JWT) · Supabase PostgreSQL (`pgvector 0.8.2`, `pg_trgm`, RLS, Auth, Private Storage) · Sarvam AI

---

## 1. Migration History (`supabase/migrations/`)

All migrations are applied live on Supabase project `vwntoszcnkzboiajstnm` (`ap-south-1`):

| Migration | Purpose |
|---|---|
| `0001_initial_schema.sql` | Core profiles, circles, members, invites, conversations, messages, transcripts, translations, documents, challenges, settings, RLS policies, private storage |
| `0002_fk_indexes.sql` | Covering foreign-key indexes |
| `0003_whatsapp_integration.sql` | WhatsApp link/opt-out & webhook state (optional Twilio/Meta integration) |
| `0004_voice_calls.sql` | Legacy optional PSTN Voice Agent records (`voice_calls`, `voice_call_webhook_events`) |
| `0005_quests_generations_relay.sql` | Family Quests (`family_quests`, participants, responses), Three Generations, roundtables, message reactions |
| `0006_family_memory_rag.sql` | `pgvector 0.8.2` + `pg_trgm` in `extensions` schema; `memory_sources`, `family_memories`, `memory_chunks` (`vector(768)`), revisions, permissions, `chat_sessions`, `chat_messages` |
| `0007_connect_nudges_chains_score.sql` | Additive v5.0 upgrade: alters `messages`, `family_quests`, `user_settings`; adds 6 RLS tables (`conversation_nudges`, `call_rooms`, `call_participants`, `call_events`, `weekly_learning_activities`, `connection_activity_events`) |

### Key `0007` schema details
- **Alters `messages`:** `reply_to_message_id`, `forwarded_from_message_id`, `chain_note`, `addressed_to_user_id` (+ indexes).
- **Alters `family_quests`:** `challenge_kind` (`check in ('quest','call_challenge')`), `verification_source` (`check in ('self_reported','verified_call','verified_voice','verified_memory')`), `objective_type` (`check in ('call','voice_chain','ask_grandma','group_call','recipe','custom')`), `linked_room_id`. *(Note: `schemas/api.py` currently defaults `challenge_kind` to `"standard"` — should be aligned to `"quest"` in a follow-up fix.)*
- **Alters `user_settings`:** `track_connection_activity` (bool default `true`), `nudge_frequency` (`daily` | `weekly` | `off`, default `weekly`).

---

## 2. Backend Modules & API Endpoints (`backend/app/`)

### Services
- `app/services/livekit.py` — RFC-compliant HS256 LiveKit AccessToken generator (`pyjwt`, TTL clamped `60–14400s`, default `3600s`) and `get_livekit_capabilities()`.
- `app/services/connection_score.py` — Transparent weekly `0–100` calculator (`_score_from_counts` takes **no** duration parameter), deduplicated `record_connection_event()` respecting `track_connection_activity`, circle-scoped `all_chains` query, and 6 milestones.
- `app/services/memory/` — `chunking.py`, `extractor.py`, `indexer.py` (direct Postgres `CAST(:vec AS extensions.vector)`), `rag.py` (hybrid pgvector + Postgres FTS with explicit `CAST(...)` for nullable asyncpg params).
- `app/services/sarvam/` — Server-side adapters for `saaras:v4`, `mayura:v1`, `sarvam-translate:v1`, `bulbul:v4-flash` (chunked `<= 480` chars + WAV stitched), `sarvam-105b` / `sarvam-105b-conversations`, `embeddinggemma-2` (with required task prefixes), Prism, Dictate, and Document AI.

### Routers mounted in `backend/app/api/v1/router.py`
- **`/api/v1/calls` (`calls.py`):**
  - `GET /capabilities` — LiveKit configured status & missing env vars
  - `GET /rooms?circleId=` — active, incoming, scheduled, and call history
  - `POST /rooms` — create 1:1 audio/video, group, or scheduled call (validates circle members, guards duplicate ringing calls)
  - `GET /rooms/{room_id}` — room details, participants, events
  - `POST /rooms/{room_id}/token` — authorised LiveKit room JWT (`403` non-invited, `503 livekit_not_configured` if keys blank)
  - `POST /rooms/{room_id}/respond` — `accept` | `decline` | `join` | `leave` | `end` | `cancel` | `mark_missed`
  - `POST /rooms/{room_id}/companion` — before/during/after grounded starters & follow-ups (`audioMonitored: false`)
  - `POST /rooms/{room_id}/post-call-note` — optional note + optional **pending** memory proposal
- **`/api/v1/nudges` (`nudges.py`):**
  - `GET ?circleId=`, `POST /generate` (memory-grounded, respects `nudge_frequency != 'off'`), `PATCH /{nudge_id}` (`active` | `dismissed` | `completed` | `saved` | `snoozed`)
- **`/api/v1/learning` (`learning.py` — Ask Grandma):**
  - `GET ?circleId=`, `POST /generate`, `POST /{activity_id}/complete` (text or `saaras:v4` voice + optional pending memory), `POST /{activity_id}/skip`
- **`/api/v1/chains` (`chains.py` — Voice Chains):**
  - `GET /{conversation_id}` — chronological messages with signed audio URLs, transcripts, translations, forward linkage
  - `POST /messages/{message_id}/forward` — forwards **only** that single authorised message + personal question note (never leaks sibling private messages)
  - `POST /{conversation_id}/summary` — grounded summary + optional group-call suggestion (never auto-calls)
- **`/api/v1/connection` (`connection.py`):**
  - `GET /score?circleId=` — weekly `0–100` score, previous-week delta, breakdown, explanation, 6 milestones
- **Extended existing routers:**
  - `quests.py` — adds `GET /api/v1/circles/{circle_id}/challenge-presets` (6 presets), records `quest_completed` event & `verification_source` (`verified_voice` vs `self_reported`) on submission
  - `memories.py`, `messages.py` — emit `memory_approved` and `voice_message` connection events
  - `settings.py` — exposes `trackConnectionActivity` and `nudgeFrequency`
- **Additional routers preserved:** `health`, `auth`, `profile`, `circles`, `invites`, `conversations`, `chat`, `three_generations`, `challenge`, `documents`, `dubbing`, `media`, `voice_agent` (legacy), `voice_calls` (legacy optional PSTN), `whatsapp` (optional), `dev`.

---

## 3. Frontend Integration (`src/`)

- **Data contract:** All UI reads/writes go through `service` (`src/services/types.ts` implemented by `src/services/http.ts` and `src/services/mock/index.ts`) via `src/services/queries.ts`. Shared shapes live in `src/types/index.ts`.
- **Navigation (`src/components/layout/`):**
  - `DesktopSidebar.tsx` — 10 main links (`Home`, `Connect`, `Voice Chains`, `Ask BaatLoop`, `Family Memories`, `Family Quests`, `Three Generations`, `Conversations`, `Family Circle`, `Family Library`), `Record a message` CTA, `Help / About`, `Settings`, profile card; scrollable nav (`min-h-0 flex-1 overflow-y-auto`) prevents clipping at `1024×768`.
  - `TopBar.tsx` — Sticky header with mobile/tablet `Menu` slide-over drawer (`lg:hidden`) containing high-contrast dark-styled `CircleSwitcher`, `Record a message`, all 10 nav links, `Help / About`, and `Settings`.
  - `MobileBottomNav.tsx` — 5 primary links (`Home`, `Connect`, `Chains`, `Quests`, `Memories`).
- **Routes (`src/routes/`):**
  - Public: `/` (redesigned v5.0 landing page), `/auth`, `/invite/$token`
  - Signed-in (`ssr: false`): `/onboarding`, `/app/home`, `/app/connect`, `/app/chains`, `/app/ask`, `/app/memories`, `/app/quests`, `/app/three-generations`, `/app/conversations`, `/app/conversations/$id`, `/app/record`, `/app/family`, `/app/challenge`, `/app/library`, `/app/settings`, `/app/admin`, `/dev/model-lab`, *(legacy `/app/calls/$callId`)*

---

## 4. Environment & Free-Tier Deployment

### Frontend (`.env`)
- `VITE_API_BASE_URL` (omit for local demo mode)
- `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`

### Backend (`backend/.env` — never commit or expose to frontend)
- **Supabase:** `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_JWT_SECRET` (or JWKS), `SUPABASE_SERVICE_ROLE_KEY`, `STORAGE_BACKEND=supabase`
- **Sarvam AI:** `SARVAM_API_KEY`
- **LiveKit SFU:** `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `LIVEKIT_TOKEN_TTL_SECONDS=3600` *(configured locally against LiveKit Cloud Build free tier — verified `ListRooms` HTTP `200`)*
- **Optional WhatsApp:** `ENABLE_WHATSAPP`, `WHATSAPP_PROVIDER` (`twilio` | `meta`), provider creds
- **Legacy optional PSTN:** `ENABLE_LIVE_CALLS=false` (leave off for v5.0 WebRTC calling)

### Free Hosting Options
| Layer | Current / Recommended Free Tier |
|---|---|
| WebRTC SFU server | **LiveKit Cloud `Build`** (already configured — 5,000 WebRTC min/mo, 50 GB, automatic STUN/TURN, no credit card) |
| Database, Auth, Storage | **Supabase** free tier (`vwntoszcnkzboiajstnm`) |
| Frontend (`src/`) | **Cloudflare Workers/Pages** (matches Nitro build output), **Vercel**, or **Netlify** |
| FastAPI backend (`backend/`) | **Render** free web service, **Hugging Face Spaces** (Docker), or **Oracle Cloud Always Free** VM |

---

## 5. Verification Status
- **Backend pytest:** `35/35 passed` (including `tests/test_v5_connect_suite.py` verifying score duration invariance, LiveKit JWT claims, calling lifecycle, `403`/`503` gates, forwarding privacy, nudges, Ask Grandma, and 6 presets).
- **Frontend typecheck & unit tests:** `npx tsc --noEmit` (`0` errors), `npm test` (`15/15` passed across 7 files, including `src/test/v5-routing.test.tsx`), `npm run build` clean.
- **Live Chrome QA & UI Polish:** Full v5.0 flow QA (4 minimal Sarvam calls) + desktop (`1440×900`), compact laptop (`1024×768`), tablet (`768×1024`), and mobile (`390×844`) visual audit, fixes, and re-verification — **0 console errors**, **0 failed requests**.
- **Pending manual check:** Live 2-user WebRTC media call test on `/app/connect` between two distinct authenticated accounts via LiveKit Cloud.
