# BaatLoop — Engineering Build Plan

**Version:** 3.0  
**Last updated:** 28 December 2026  
**Companion documents:** `prd.md`, `design.md`  
**Stack:** React + TypeScript + Vite + Tailwind + shadcn/ui + TanStack Router/Query (existing frontend) · Python FastAPI + SQLAlchemy Async (existing backend) · Supabase PostgreSQL + Auth + Private Storage · Sarvam APIs

---

## 1. Architecture Principle

Evolve the existing BaatLoop monorepo in place:
- Keep `src/lib/api/client.ts` as the single backend HTTP client and `src/services/` (`types.ts`, `http.ts`, `mock/index.ts`, `queries.ts`) as the swappable contract.
- Keep `backend/app/services/sarvam/` as the single server-side Sarvam gateway (zero API keys in browser).
- Keep all existing working features (Auth, Circles, Invites, Voice Relay, Dictate, Document AI, Weekly Recap, 7-Day Challenge, WhatsApp, Model Lab).
- Remove Voice Agents / telephony (`Call Now`, `CallerPhoneCard`, `CallHistoryList`) from active navigation and user journeys; do **not** run destructive SQL drops against already-applied tables.

---

## 2. Database Migration (`supabase/migrations/0005_quests_generations_relay.sql`)

Additive, RLS-enabled migration with covering FK indexes (`TO authenticated`, `(select auth.uid())`, `app_private.is_circle_member(circle_id)`):

- **`family_members` (alter):** add nullable `generation_label` (`grandparent` | `parent` | `young_adult` | `child` | `other` — optional, user-provided only).
- **`conversations` (alter):** add `conversation_type` (`general` | `relay` | `quest` | `three_generations`), `status` (`active` | `archived`), `linked_quest_id`, `linked_activity_id`.
- **`family_quests`:** `id`, `circle_id`, `title`, `description`, `category`, `instructions` (JSONB), `difficulty`, `quest_type` (`daily`|`weekly`|`group`|`individual`), `status` (`active`|`completed`|`archived`), `due_date`, `points_reward`, `ai_generated`, `source_activity_id`, `created_by`, `created_at`.
- **`quest_participants`:** `id`, `quest_id`, `user_id`, `participation_status` (`invited`|`joined`|`skipped`), `completion_status` (`pending`|`completed`), `points_earned`, `completed_at`, unique `(quest_id, user_id)`.
- **`quest_responses`:** `id`, `quest_id`, `user_id`, `text_response`, `audio_path`, `duration_sec`, `transcript`, `language_code`, `linked_conversation_id`, `created_at`.
- **`three_generations_activities`:** `id`, `circle_id`, `question`, `category`, `status` (`collecting`|`compared`|`completed`), `allow_partial_comparison`, `source_conversation_id`, `created_by`, `created_at`, `completed_at`.
- **`generation_participants`:** `id`, `activity_id`, `user_id`, `response_status` (`pending`|`responded`|`skipped`), `created_at`, unique `(activity_id, user_id)`.
- **`generation_responses`:** `id`, `activity_id`, `user_id`, `response_text`, `audio_path`, `duration_sec`, `transcript`, `original_language`, `translations_json` (cached per target language), `created_at`, unique `(activity_id, user_id)`.
- **`perspective_comparisons`:** `id`, `activity_id` (unique), `shared_themes` (JSONB), `differences` (JSONB), `highlights` (JSONB), `summary`, `suggested_followup_question`, `model_id`, `generated_at`.
- **`family_roundtables`:** `id`, `activity_id`, `title`, `script`, `narration_audio_path`, `narration_language`, `narration_duration_sec`, `tts_model`, `status` (`ready`|`text_only`|`failed`), `next_quest_suggestion`, `created_at`.

*(Reuses existing `profiles`, `family_circles`, `family_members`, `conversations`, `conversation_members`, `messages`, `message_transcripts`, `message_translations`, `message_audio_variants`, `message_reactions`, `family_documents`, `ai_job_runs`.)*

---

## 3. Backend Implementation Phases

### Phase 2 — Foundation & Schema
- Apply `0005_quests_generations_relay.sql` on Supabase Postgres + matching SQLAlchemy ORM models in `backend/app/models/entities.py`.
- Add `generation_label` update support (`PATCH /circles/{circle_id}/members/{member_id}/profile`).
- Keep `check_credit_reserve` and `record_job_run` active across all new Sarvam calls.

### Phase 3 — Conversation Relay Upgrades
- Reuse `backend/app/api/v1/conversations.py` & `messages.py`:
  - Message reactions: `POST/DELETE /messages/{message_id}/reactions` (using existing `message_reactions` table).
  - Contextual AI follow-up questions: `POST /conversations/{conversation_id}/follow-ups` (`sarvam-105b` drafts 3 context-aware, non-repetitive questions; `sarvam-prism` picks top choice; never auto-sends).
  - **Pass the Conversation**:
    - `POST /conversations/{conversation_id}/pass-suggestion` (`sarvam-105b` suggests an existing circle member not yet participating, with reason grounded in topic).
    - `POST /conversations/{conversation_id}/participants` (explicit user approval adds member to `conversation_members` and posts a milestone system message).
  - Richer filters on `GET /circles/{circle_id}/conversations?filter=all|unanswered|mine|grandparents|recent` + participant list & milestones.

### Phase 4 — Family Quests
- Service: `backend/app/services/quests.py`
- Router: `backend/app/api/v1/quests.py`
  - `GET /circles/{circle_id}/quests` (filter by `questType`, `category`, `status`) + collective progress, streaks, earned points, badges & milestones.
  - `POST /circles/{circle_id}/quests` (create custom quest).
  - `POST /circles/{circle_id}/quests/generate` (`sarvam-105b` + `sarvam-prism` contextual non-repeating quest generator; optional `sourceActivityId` / `sourceConversationId`).
  - `POST /quests/{quest_id}/join`
  - `POST /quests/{quest_id}/responses` (multipart voice upload via `saaras:v4` OR text response; idempotent points award, marks completed when conditions met).
  - `POST /quests/{quest_id}/start-conversation` (creates/links a **Conversation Relay** from the quest).

### Phase 5 — Three Generations & Family Roundtable
- Service: `backend/app/services/three_generations.py`
- Router: `backend/app/api/v1/three_generations.py`
  - `GET /circles/{circle_id}/three-generations` (list activities, participants, response counts, comparison status).
  - `POST /circles/{circle_id}/three-generations` (create from category/preset or custom question; optional `sourceConversationId`).
  - `GET /three-generations/{activity_id}` (full detail, signed original audio URLs, translated text cached per viewer language).
  - `POST /three-generations/{activity_id}/responses` (multipart voice transcribed via `saaras:v4` + translated for circle languages, OR text response).
  - `POST /three-generations/{activity_id}/compare` (`sarvam-105b` structured JSON comparison — strictly grounded in actual submitted answers; supports `allowPartial` when ≥2 responses exist).
  - `POST /three-generations/{activity_id}/roundtable` (`sarvam-105b` narrator script grounded strictly in submitted quotes → `bulbul:v4-flash` audio saved to private `generated-audio` bucket; honest `text_only` fallback if target language unsupported by Bulbul or TTS fails).
  - `POST /three-generations/{activity_id}/next-quest` (creates a linked **Family Quest** from the Roundtable/comparison!).
  - `POST /three-generations/{activity_id}/continue-conversation` (creates a linked **Conversation Relay**!).

### Phase 6 — Unified Home, Navigation & Document Bridge
- Update `src/components/layout/nav.ts`, `DesktopSidebar.tsx`, and `MobileBottomNav.tsx`:
  - Desktop: `Home`, `Conversations`, `Family Quests`, `Three Generations`, `Family Circle`, `Family Library` + `Record a message` CTA + `Settings`/`Profile`.
  - Mobile: `Home`, `Chats`, `Quests`, `Generations`, `Family` (with thumb-friendly prominent Record button on key screens).
- Add new routes:
  - `/app/quests` (`src/routes/app.quests.tsx`)
  - `/app/three-generations` (`src/routes/app.three-generations.tsx`)
- Upgrade `/app/home` to display unified family activity: welcome, circle, active Conversation Relay / unanswered, active Family Quests, active Three Generations card, suggested next interaction connecting pillars, weekly participation summary, and prominent Record CTA.
- Upgrade `FamilyMemberCard.tsx` and `app.family.tsx`: remove telephony `Call Now` UI; add optional user-provided `generation_label` selector, preferred languages, recent contributions, and pending invites.
- Upgrade `ExtractedFieldsReview.tsx` (Family Library): add **Turn into Conversation / Quest / Three Generations** buttons on parsed documents.
- Upgrade landing page `/` tagline to **"Make Every Conversation Count."** showcasing all 3 pillars.

### Phase 7 — Verification & Deployment Hygiene
- Backend tests (`pytest`): Conversation Relay follow-ups, Pass the Conversation, reactions, filters; Family Quests generation, voice/text responses, completion, duplicate-reward prevention; Three Generations creation, multi-language responses, grounded Perspective Map, Roundtable generation & text-only fallback; cross-family & unauthorized `403` isolation; zero live Indus credits spent in CI.
- Frontend checks (`tsc --noEmit`, `vitest`, `npm run build`): routing, Quests & Three Generations UI tests, mobile responsiveness, no console/network errors.
- Live API smoke check (small bounded requests) + secret scan + commit & push to `origin/main`.
