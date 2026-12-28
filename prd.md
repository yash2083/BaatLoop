# BaatLoop — Product Requirements Document (PRD)

**Version:** 5.0 (Shipped — UI Polish & LiveKit Cloud Connected)  
**Last updated:** 28 December 2026  
**Product:** BaatLoop  
**Tagline:** *Discover a reason to connect. Keep every story alive.*  
**Track:** Sarvam Year-End Hackathon — **Call Family More**

> Companion docs: [buildplan.md](buildplan.md) · [design.md](design.md) · [README.md](README.md) · *(legacy optional PSTN guide: [docs/sarvam-voice-agent-setup.md](docs/sarvam-voice-agent-setup.md))*

---

## 1. Product Vision

**Discover a reason to connect → Start a conversation → Continue asynchronously or through a live call → Preserve meaningful moments → Create another reason to connect.**

BaatLoop combines the **Family Memory Engine** (`pgvector 0.8.2` + `embeddinggemma-2` + **Ask BaatLoop** RAG chatbot), **Voice Chains**, **Family Quests**, and **Three Generations** with seven cohesive connection experiences — **zero PSTN / telephony / Voice Agent dependencies required** for core calling:

1. **AI-Powered Conversation Nudges** (`/app/home`) — Personalised, memory-grounded reasons to reach out with *Start a call*, *Send voice message*, *View memory*, *Remind later* (snooze), *Save*, and *Dismiss* actions. Zero guilt loops or fabricated history.
2. **In-App Family Voice & Video Calling (LiveKit SFU)** (`/app/connect`) — Real 1:1 audio, 1:1 video, and group family calls between authenticated BaatLoop users with backend-minted HS256 LiveKit JWT room tokens, incoming/missed/declined/cancelled/ended/scheduled states, call history, and honest configuration gating (`503 livekit_not_configured` + setup banner) whenever `LIVEKIT_*` env vars are unset.
3. **AI Call Companion** (`/app/connect`) — Optional collapsible panel for *Before* (memory-grounded starters), *During* (lightweight non-listening prompts), and *After* (optional post-call note proposing a **pending** memory, activity, or next call). Never listens to or records call audio automatically.
4. **Voice Chains** (`/app/chains`) — Extends existing `messages` & `conversations` with reply/forward linkage, personal question notes, chronological timeline, short-lived signed audio URLs, single-message forwarding privacy (never leaks sibling private messages), Sarvam transcription/translation, AI summary, and optional *Start a group call* suggestion.
5. **Ask Grandma** (`/app/home`) — Weekly family-learning experience targeting any selected elder/relative, grounded in actual approved memories, supporting skip/regenerate, text or voice (`saaras:v4`) completion, and optional pending memory proposal.
6. **Family Call Challenges** (`/app/quests`) — Extends existing `family_quests` with 6 presets (`5-Minute Connect`, `Grandma's Stories`, `Sunday Family Hour`, `Recipe Exchange`, `Generations Connect`, `Just Checking In`), transparent verification badges (`Verified call`, `Verified voice`, `Self-reported`), shared non-competitive progress board, and family milestones (never rewards raw call duration or ranks members).
7. **Family Connection Score** (`/app/home` & `/app/connect`) — Transparent, explainable weekly score (`0–100`) derived strictly from voluntary recorded activities: participating member breadth (`25`), completed calls count — never duration (`25`), voice messages exchanged (`20`), completed activities (`15`), and approved memories saved (`15`), plus week-over-week delta, 6 milestones, and privacy opt-out (`track_connection_activity`).

---

## 2. Implementation Inventory (28 December 2026)

| Module / Capability | Status | Details |
|---|---|---|
| Supabase Auth (ES256 JWT), Circles, Invites, RLS, Private Storage | **Implemented & verified** | Migrations `0001`–`0002`, active project `vwntoszcnkzboiajstnm` |
| WhatsApp Chatbot (Twilio & Meta webhook options) | **Implemented (optional)** | Migration `0003`, `/api/v1/whatsapp/*` |
| Legacy Outbound PSTN Voice Agents (`voice_calls`) | **Legacy / optional** | Migration `0004`, `/app/calls/$callId`, gated off by default (`ENABLE_LIVE_CALLS=false`); **not used** by `/app/connect` |
| Three Generations & Relay helpers | **Implemented & live QA verified** | Migration `0005`, `/app/three-generations`, Perspective Map, AI-narrated Family Roundtable |
| Family Memory Engine & Document Q&A | **Implemented & live QA verified** | Migration `0006`, `pgvector 0.8.2`, `embeddinggemma-2` (768-dim), revisions, visibility (`private`/`selected`/`circle`), page-level citations |
| Ask BaatLoop RAG chatbot | **Implemented & live QA verified** | `/app/ask`, persistent sessions, voice input, spoken replies, native `sarvam-105b-conversations` tool calling, persisted action cards |
| Conversation Nudges | **Implemented & live QA verified** | Migration `0007`, `/api/v1/nudges`, `/app/home` card |
| In-App WebRTC Calling (LiveKit SFU) & Scheduling | **Implemented; LiveKit Cloud configured locally** | Migration `0007`, `livekit-client`, `/api/v1/calls`, `/app/connect`. Backend auth check (`ListRooms`) verified HTTP `200`; **2-user live audio/video test pending** |
| AI Call Companion | **Implemented & live QA verified** | `/api/v1/calls/rooms/{id}/companion`, `audioMonitored: false`, post-call pending memory note |
| Voice Chains (Forwarding & Summary) | **Implemented & live QA verified** | `/api/v1/chains/*`, `/app/chains`, single-message forwarding privacy |
| Ask Grandma Weekly Learning | **Implemented & live QA verified** | `/api/v1/learning/*`, `/app/home` card |
| Family Call Challenges | **Implemented & live QA verified** | Extended `family_quests`, 6 presets via `GET /api/v1/circles/{circle_id}/challenge-presets`, `/app/quests` |
| Family Connection Score | **Implemented & live QA verified** | `/api/v1/connection/score`, `/app/home` summary & `/app/connect` breakdown + 6 milestones |
| Landing Page v5.0 & Responsive Navigation | **Implemented & visually verified** | Redesigned `/` (6 feature cards, hero loop strip, updated privacy banner), mobile/tablet `Menu` drawer in `TopBar`, scrollable `DesktopSidebar` |

---

## 3. Privacy, Security & Non-Fabrication Guarantees
- All family endpoints validate circle membership & ownership server-side; Supabase RLS is enabled on all tables (`TO authenticated`, `(select auth.uid())`, `app_private.is_circle_member(circle_id)`). Security advisor reported **0 errors and 0 warnings** on all 6 `0007` tables.
- LiveKit room access tokens are minted **exclusively** by FastAPI after verifying participant membership in `call_rooms` / `call_participants`; `LIVEKIT_API_SECRET` and `SARVAM_API_KEY` never enter frontend code or git.
- **No fake calls:** Without LiveKit credentials, `/app/connect` displays an honest setup banner and `/token` returns `503 livekit_not_configured` rather than simulating audio/video connectivity.
- Forwarding a voice chain copies only that single authorised message and its personal note — never unrelated private messages. Private audio uses short-lived signed URLs.
- No automatic call listening, recording, or transcription; every AI-generated memory enters `approval_status='pending'` for explicit user review.
- Activity tracking respects opt-out privacy (`track_connection_activity`) and nudge frequency (`daily` | `weekly` | `off`), never rewards raw call duration, and never makes psychological or relationship-quality inferences.

---

## 4. Verification & Known Limitations
- **Automated checks:** `pytest` **35/35 passed**, `vitest` **15/15 passed** (7 files), `npx tsc --noEmit` **0 errors**, `npm run build` clean (client + SSR + Nitro).
- **Live Chrome QA:** Full v5.0 flow QA + desktop (`1440×900`), compact laptop (`1024×768`), tablet (`768×1024`), and mobile (`390×844`) visual audit & re-verification passed with **0 console errors** and **0 failed API requests** (`4xx`/`5xx`).
- **Known limitations:**
  1. Live two-way audio/video streaming on `/app/connect` has **not yet been tested between 2 separate authenticated accounts** (LiveKit Cloud credentials are configured and accepted locally with `ListRooms` HTTP `200`).
  2. Minor schema/default mismatch spotted during docs audit: `backend/app/schemas/api.py` defaults `challenge_kind` to `"standard"`, while the `0007` Postgres CHECK constraint expects `'quest'` or `'call_challenge'` (preset creation explicitly sends `'call_challenge'`, so presets work, but omitting `challengeKind` on raw `POST /quests` would fail the CHECK constraint until aligned).
  3. Chrome DevTools `evaluate_script` was blocked by a local permission rule during QA, so mobile overflow was verified visually from full-page `390×844` screenshots.
  4. Supabase Auth advisor has a pre-existing dashboard toggle warning (`auth_leaked_password_protection`).
