# BaatLoop — Engineering Build Plan

**Version:** 5.0  
**Last updated:** 28 December 2026  
**Companion documents:** `prd.md`, `design.md`  
**Stack:** React 19 + TypeScript + Vite + Tailwind v4 + shadcn/ui + TanStack Router/Query + `livekit-client` · FastAPI + SQLAlchemy 2 Async + `pyjwt` (LiveKit JWT) · Supabase PostgreSQL (`pgvector 0.8.2`, `pg_trgm`, RLS, Private Storage) · Sarvam AI

---

## 1. Additive Database Migration (`supabase/migrations/0007_connect_nudges_chains_score.sql`)

No tables dropped; extends existing `messages` and `family_quests`:

- **Alter `messages`:** `reply_to_message_id` (self FK nullable), `forwarded_from_message_id` (self FK nullable), `chain_note` (text nullable), `addressed_to_user_id` (FK profiles nullable).
- **Alter `family_quests`:** `challenge_kind` (`quest`|`call_challenge`), `verification_source` (`self_reported`|`verified_call`|`verified_voice`|`verified_memory`), `objective_type` (`call`|`voice_chain`|`ask_grandma`|`group_call`|`recipe`|`custom`), `linked_room_id` (uuid nullable).
- **Alter `user_settings`:** `track_connection_activity` (bool default true), `nudge_frequency` (`daily`|`weekly`|`off`, default `weekly`).
- **New tables (all RLS enabled + FK indexes):**
  - `conversation_nudges`
  - `call_rooms`
  - `call_participants` (`unique(room_id, user_id)`)
  - `call_events`
  - `weekly_learning_activities`
  - `connection_activity_events`

---

## 2. Backend Services & APIs

- `backend/app/services/livekit.py` — RFC-compliant HS256 LiveKit AccessToken generator (room join grant, audio/video permissions, TTL), plus readiness check (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`).
- `backend/app/services/connection_score.py` — Transparent, explainable weekly score calculator (`0–100`): breadth of members connected (25 pts), completed calls count — never duration (25 pts), voice messages exchanged (20 pts), activities/challenges completed (15 pts), approved memories contributed (15 pts). Compares against previous ISO week.
- `backend/app/api/v1/calls.py` (`/api/v1/calls`):
  - `GET /capabilities` (LiveKit configured status & missing vars)
  - `GET /rooms?circleId=` (active, incoming, upcoming scheduled, history)
  - `POST /rooms` (create 1:1 audio/video, group, or scheduled call + validate circle members + prevent duplicate ringing calls)
  - `GET /rooms/{room_id}` (detail + participants + events)
  - `POST /rooms/{room_id}/token` (authorised LiveKit room JWT — returns explicit `503 livekit_not_configured` if credentials unset)
  - `POST /rooms/{room_id}/respond` (`accept` | `decline` | `join` | `leave` | `end` | `cancel` | `mark_missed`)
  - `POST /rooms/{room_id}/companion` (before/during/after AI Call Companion prompts grounded in permitted RAG memories — zero audio access)
  - `POST /rooms/{room_id}/post-call-note` (save optional post-call note as pending memory proposal or activity event)
- `backend/app/api/v1/nudges.py` (`/api/v1/nudges`):
  - `GET /?circleId=` (list active/saved/snoozed nudges)
  - `POST /generate` (retrieve permitted memories via RAG, generate non-repeating contextual nudge via `sarvam-105b-conversations`)
  - `PATCH /{nudge_id}` (`dismiss` | `complete` | `save` | `snooze`)
- `backend/app/api/v1/learning.py` (`/api/v1/learning` — Ask Grandma):
  - `GET /?circleId=` (current week + completed history)
  - `POST /generate` (memory-grounded weekly question for chosen relative, skip/regenerate non-repeating)
  - `POST /{activity_id}/complete` (text or voice via `saaras:v4`, logs activity event, optional propose memory)
  - `POST /{activity_id}/skip`
- `backend/app/api/v1/connection.py` (`/api/v1/connection`):
  - `GET /score?circleId=` (transparent weekly `0–100` breakdown, previous week delta, recent voluntary events, milestones)
- **Voice Message Chains** (extending existing `backend/app/api/v1/messages.py` & `conversations.py`):
  - `POST /messages/{message_id}/forward` (forwards single authorised message + personal question note to chosen circle members in a target/new chain conversation — never leaks surrounding private messages!)
  - `POST /conversations/{conversation_id}/chain-summary` (grounded summary + honest suggestion if a group call fits)
  - `GET /conversations/{conversation_id}/chain` (chronological chain with reply/forward linkage & signed audio URLs)
- **Family Call Challenges** (extending `backend/app/api/v1/quests.py`):
  - Seed/suggest challenge presets (`5-Minute Connect`, `Grandma's Stories`, `Sunday Family Hour`, `Recipe Exchange`, `Generations Connect`, `Just Checking In`)
  - Verify `verified_call` when linked to a completed `call_rooms` entry vs `self_reported` honestly.

---

## 3. Frontend Integration
- **Navigation (`nav.ts`, `MobileBottomNav.tsx`):**
  - Desktop: `Home`, `Connect` (`/app/connect`), `Voice Chains` (`/app/chains`), `Ask BaatLoop` (`/app/ask`), `Family Memories` (`/app/memories`), `Family Quests` (`/app/quests`), `Three Generations` (`/app/three-generations`), `Family Circle` (`/app/family`), `Family Library` (`/app/library`).
  - Mobile bottom nav: `Home`, `Connect`, `Chains`, `Quests`, `Memories` (with quick access to Ask & Family from Home/header).
- **New routes:**
  - `/app/connect` (`src/routes/app.connect.tsx`) — LiveKit 1:1 & group audio/video room UI, incoming banner, schedule call dialog, call history, **AI Call Companion** panel (before / during / after), and **Family Connection Score** summary card!
  - `/app/chains` (`src/routes/app.chains.tsx`) — Connected chronological **Voice Message Chain** timeline, record/reply/forward modal with personal note, summary & optional *"Start a group call"* suggestion.
- **Upgraded screens:**
  - `/app/home` — *Today's Conversation Nudge*, *Ask Grandma weekly question*, *Start a family call*, *Voice Message Chain*, *Ask BaatLoop* quick bar, *Family Challenges*, and *Weekly Family Connection Score*.
  - `/app/quests` — Challenge presets, verification badges (`Verified call` vs `Self-reported`), and shared family milestones!
  - `/app/settings` — Connection activity tracking opt-out & nudge frequency preferences!

---

## 4. Verification & Live Readiness
- Mocked automated tests (`pytest` + `vitest` + `tsc --noEmit` + `vite build`): cross-family isolation, unauthorized room token `403`, forwarding privacy check, LiveKit token JWT verification, nudge dedup, explainable Connection Score formula (verifying call duration never inflates score!), Ask Grandma cycle, post-call pending memory approval.
- Live Chrome QA against real FastAPI + Supabase + Sarvam AI (honestly noting LiveKit live 2-user media streaming requires `LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET`).
