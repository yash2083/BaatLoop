# BaatLoop — Engineering Build Plan

**Version:** 2.0  
**Last updated:** 28 December 2026  
**Companion documents:** `prd.md`, `design.md`, `docs/sarvam-voice-agent-setup.md`  
**Target:** Hackathon-ready, full-stack, mobile-responsive web application with Sarvam Voice Agents (Samvaad) calling

---

## 1. Build objective

Ship a working BaatLoop product centered on **BaatLoop AI Family Connect** (real outbound telephone calls via Sarvam Voice Agents / Samvaad) alongside **Conversation Relay** (multilingual asynchronous voice messaging):

**Select family member → Call Now → choose language & Connect Me → Sarvam Voice Agent dials & discloses AI → recipient agrees → dynamic `call_transfer` bridges live call to caller's verified phone → webhook records verified outcome & summary.**

Between calls, families continue exchanging multilingual voice notes (**record → transcribe → translate → Bulbul v4 Flash playback → reply**). The product must remain usable and honestly report missing telephony/workspace credentials when live calling is disabled (`ENABLE_LIVE_CALLS=false`).

---

## 2. Recommended technology stack

The frontend is built as a standalone React app and connected to a separately maintained backend.

| Layer | Choice | Reason |
|---|---|---|
| Frontend | React + TypeScript + Vite | Componentised, fast and easy to integrate with REST APIs. |
| UI | Tailwind CSS + shadcn/ui + Lucide | Consistent responsive components and fast design iteration. |
| Forms/validation | React Hook Form + Zod | Reusable client-side validation; backend remains authoritative. |
| Data fetching | TanStack Query | Loading, error, caching and mutation states. |
| Routing | React Router | Clear authenticated/public route separation. |
| Backend | Python FastAPI | Async endpoints, clear schemas and Python SDK ecosystem. |
| Database | PostgreSQL via Supabase | Relational data, managed database and row-level security. |
| Authentication | Supabase Auth | Email/password or magic-link auth, JWTs and session refresh. |
| Media storage | Supabase Storage, private buckets | Audio, documents and generated variants. |
| Realtime | Supabase Realtime or backend WebSocket/SSE | Message processing state and new message updates. |
| Background jobs | Redis + ARQ/Celery, or a simple Postgres job table for the MVP | Transcription, translation, TTS and document jobs run asynchronously. |
| AI provider | Sarvam APIs / `sarvamai` SDK | Speech, translation, documents, decisions and LLMs. |
| Token Factory compatibility | OpenAI Python SDK pointed to Sarvam `/v2` | One adapter for compatible chat and embeddings endpoints. |
| Deployment | Vercel frontend + Render/Fly.io or another Python-capable host + Supabase | Simple separate deployment and environment management. |
| Monitoring | Structured Python logs + Sentry (optional) | Error tracing and job observability. |

**Architecture decision:** The React frontend is maintained separately. FastAPI owns business logic, Sarvam calls, media processing and authorization checks. Supabase provides identity, database, storage and optional realtime. The browser must never call Sarvam directly.

---

## 3. System architecture

```mermaid
flowchart TD
    U[Desktop / Mobile Browser] --> FE[React + TypeScript Frontend]
    FE --> AUTH[Supabase Auth]
    FE --> API[FastAPI Backend]
    FE <--> RT[Supabase Realtime]
    API --> DB[(Supabase PostgreSQL)]
    API --> STORE[Private Supabase Storage]
    API --> JOB[Background Job Worker]
    JOB --> SAR[ Sarvam API Gateway ]
    SAR --> STT[Saaras v4]
    SAR --> TR[Mayura / Sarvam Translate]
    SAR --> TTS[Bulbul v4 Flash]
    SAR --> LLM[Sarvam 105B / Token Factory]
    SAR --> PR[Prism / Clef]
    SAR --> DOC[Document AI]
    SAR --> MEDIA[Content Studio APIs]
    SAR --> VA[Voice Agents]
    API --> OBS[Logs / Usage Ledger]
```

### Responsibility boundaries

**Frontend**
- Render pages and accessible controls.
- Capture microphone audio using browser media APIs.
- Preview audio and upload it through backend-issued signed upload instructions or an authenticated upload endpoint.
- Display message processing state and variants.
- Never store Sarvam keys or private service-role keys.

**FastAPI**
- Verify Supabase JWTs and determine the current user.
- Enforce family-circle membership and role checks.
- Validate uploads, create message records and queue background jobs.
- Call Sarvam products using server-side credentials.
- Save provider results and usage metadata.
- Issue short-lived signed media URLs after authorization.
- Expose a stable API contract to the frontend.

**Supabase**
- Authentication and identity.
- PostgreSQL storage for application records.
- Private object storage for audio/documents/generated media.
- Row-level security as defence in depth.
- Realtime updates for authorised clients.

**Background worker**
- Run long or billable jobs outside request/response time.
- Update `ai_job_runs` and message processing state.
- Retry transient errors with bounded backoff.
- Deduplicate using idempotency keys.

---

## 4. Repository layout

Use a monorepo to keep API contracts and setup instructions together.

```text
baatloop/
├── frontend/                 # React app
│   ├── src/
│   │   ├── app/              # Router, providers, route guards
│   │   ├── components/       # Shared UI components
│   │   ├── features/         # home, family, conversation, challenge
│   │   ├── hooks/            # query hooks, auth, realtime
│   │   ├── lib/              # API client, Supabase client, utilities
│   │   ├── schemas/          # Zod schemas mirroring API contracts
│   │   ├── types/            # Shared frontend types
│   │   └── styles/           # Design tokens and global styles
│   ├── public/
│   └── .env.example
├── backend/
│   ├── app/
│   │   ├── api/v1/           # FastAPI route handlers
│   │   ├── core/             # Settings, auth, logging, errors
│   │   ├── db/               # Supabase/Postgres repositories
│   │   ├── models/           # DB/domain models
│   │   ├── schemas/          # Pydantic request/response models
│   │   ├── services/
│   │   │   ├── sarvam/       # Sarvam provider adapters
│   │   │   ├── messages/     # Message orchestration
│   │   │   ├── translation/  # Language and translation routing
│   │   │   ├── media/        # Upload, audio, signed URLs
│   │   │   ├── documents/    # Document AI jobs
│   │   │   ├── agents/       # Voice/managed agent adapters
│   │   │   └── model_lab/    # Evaluation harness
│   │   ├── workers/          # Async job handlers
│   │   └── main.py
│   ├── tests/
│   ├── alembic/
│   ├── pyproject.toml
│   └── .env.example
├── docs/
│   ├── prd.md
│   ├── buildplan.md
│   ├── design.md
│   ├── api-contract.md
│   └── demo-script.md
├── scripts/
├── .gitignore
└── README.md
```

If the initial frontend structure differs, preserve its project layout and adapt the `frontend/` naming rather than forcing a destructive restructure.

---

## 5. Phase-by-phase implementation plan

### Phase 0 — Access, keys and feasibility checks

**Goal:** remove integration uncertainty before building dependent features.

Tasks:
- Create the Sarvam API key in Indus and store it in a password manager / local `.env`.
- Check available credits and the current account limits.
- Run one minimal request against each planned model/API category.
- Check the serverless model list and test whether any provisioned models are enabled.
- Confirm whether Cowork is available in the hackathon environment; map to Managed Agents only if the supported account/API access permits it.
- Confirm supported target languages for the voice stack; do not assume every product supports the same language set.
- Create Supabase project, frontend hosting project and backend hosting project.
- Create Git repository and `.env.example` files with variable names only.

Deliverables:
- `docs/access-matrix.md` with product, model ID, access status, test result and date.
- One successful test call for Saaras, translation, TTS, 105B and Prism.

**Exit gate:** no code depends on an unverified endpoint, model ID or preview entitlement.

### Phase 1 — Repository and application skeleton

**Goal:** establish a working full-stack skeleton.

Frontend:
- Build the visual foundation using `design.md`.
- Export/sync the generated React + TypeScript project to Git.
- Install routing, query, form and UI dependencies.
- Add responsive app shell, route guards and design tokens.
- Use mock data only for early visual work; mark it as mock data.

Backend:
- Create FastAPI app with `/health`, `/api/v1/health` and OpenAPI docs.
- Add settings management with environment variables.
- Add CORS allowlist for local frontend and production frontend origins.
- Add structured error responses and request IDs.
- Configure Supabase JWT verification.

Deliverables:
- Frontend loads on desktop and mobile viewport.
- Backend health endpoint works.
- Frontend can call backend health endpoint.

**Exit gate:** clean local startup documented in README.

### Phase 2 — Authentication, profiles and family circles

**Goal:** real users can create and join private family spaces.

Backend:
- Integrate Supabase Auth JWT verification.
- Create `profiles`, `family_circles`, `family_members` and `family_invites` tables.
- Add migrations and foreign keys.
- Implement create/list/read/update circle endpoints.
- Implement secure invite token creation, hashing, expiration and acceptance.
- Enforce membership in every endpoint.
- Add row-level security policies.

Frontend:
- Implement auth pages.
- Implement profile setup and preferred language selection.
- Implement create-circle flow.
- Implement invite/join flow.
- Implement family member list and admin actions.

Tests:
- Non-member cannot read circle.
- Removed member cannot read circle after revocation.
- Expired/revoked invite cannot be accepted.
- Duplicate membership is prevented.

**Exit gate:** two separate accounts can create/join and view the same family circle, while an unrelated account is blocked.

### Phase 3 — Conversations and text messages

**Goal:** establish the message data model and realtime UI before audio processing.

Backend:
- Create conversations, conversation members and messages tables.
- Implement cursor-paginated message list.
- Implement text message send endpoint.
- Add idempotency key handling.
- Add Supabase Realtime publication/subscription for authorised message changes.

Frontend:
- Build conversation list and thread UI.
- Build text composer and message states.
- Add empty, loading, error and offline states.

**Exit gate:** family members can exchange text messages in a private conversation.

### Phase 4 — Voice recording and private media storage

**Goal:** users can record and send an original voice message even before AI processing.

Backend:
- Create private storage bucket(s), e.g. `message-audio`, `generated-audio`, `family-documents`.
- Implement upload authorization or signed upload URLs.
- Validate file type, size, duration and ownership.
- Create voice message record with `queued` status.
- Implement signed playback URL endpoint.
- Add cleanup for abandoned uploads.

Frontend:
- Implement record, pause/stop where supported, preview, discard and send.
- Show elapsed recording time and waveform/progress indicator.
- Support mobile browser permission denial and unsupported browser fallback.
- Show upload progress.

**Exit gate:** original audio can be uploaded, saved, played and deleted without any Sarvam dependency.

### Phase 5 — Sarvam voice-to-text and multilingual relay (highest priority)

**Goal:** complete the product's signature experience.

Backend service adapters:
- `SpeechToTextService` using Saaras v4 (`saaras:v4`).
- `TranslationService` using Mayura (`mayura:v1`) or Sarvam-Translate (`sarvam-translate:v1`).
- `TextToSpeechService` using Bulbul v4 Flash (`bulbul:v4-flash`).
- `SarvamClientFactory` with server-side API key and timeout/retry configuration.
- `MessageProcessingService` orchestrating the stages and persisting state transitions.

Pipeline:
1. Voice message is created and uploaded.
2. Worker changes message to `transcribing`.
3. Saaras transcribes; store raw transcript and detected/source language if returned.
4. Resolve recipients' preferred spoken languages.
5. For each unique target language, choose the best translation model:
   - Mayura for natural, colloquial/code-mixed style and supported language pairs.
   - Sarvam-Translate for formal style or broader language coverage.
6. Store translations once per message/target-language/style; do not repeat for every recipient who shares a language.
7. If audio playback is enabled, generate one Bulbul variant per unique target language.
8. Set message status to `ready` or `partial` if some optional variants fail.
9. Notify clients through Realtime or polling.

Frontend:
- Show original audio card.
- Show transcript with source language label.
- Show translated text with target language label.
- Add original/translated audio player toggle.
- Add “Translation may not capture every nuance” helper and view-original affordance.
- Add retry button for failed variants, not for already successful stages.

Tests:
- Kannada audio to English, English audio to Hindi and a second pair chosen from actually supported languages.
- Unsupported language fallback.
- Saaras timeout; original audio remains available.
- Translation failure; transcript and original remain available.
- TTS failure; translated text remains available.
- Duplicate worker delivery does not create duplicate translations/audio jobs.

**Exit gate:** full voice relay works end to end between two test users in at least two distinct languages.

### Phase 5B — Sarvam Voice Agents (Samvaad) AI Family Connect (HIGHEST PRIORITY)

**Goal:** deliver real outbound telephone calling with dynamic call transfer and verified post-call webhooks (see `docs/sarvam-voice-agent-setup.md`).

Tasks:
1. **Configuration & capability check:**
   - Extend `backend/app/core/config.py` and `.env.example` with `SARVAM_ORG_ID`, `SARVAM_WORKSPACE_ID`, `SARVAM_VOICE_AGENT_APP_ID`, `SARVAM_VOICE_AGENT_APP_VERSION`, `SARVAM_VOICE_CONNECTION_ID`, `SARVAM_AGENT_PHONE_NUMBER`, `SARVAM_CALL_WEBHOOK_URL`, `SARVAM_CALL_WEBHOOK_TOKEN`, `SARVAM_CALL_WEBHOOK_SECRET`, `SARVAM_VOICE_TELEPHONY_PROVIDER`, `SARVAM_VOICE_TRANSFER_ENABLED`, `SARVAM_TRANSFER_DESTINATION_VARIABLE`, and `ENABLE_LIVE_CALLS=false`.
   - Prefer **Vobiz / Rent from Sarvam** (or **Plivo**); gate **Connect Me** off with an explicit missing-config explanation when transfer is disabled or the provider lacks transfer setup (e.g., Exotel without extra applets).
2. **Database migration (`supabase/migrations/0004_voice_calls.sql`):**
   - Add `user_verified_phones`, `family_member_call_settings`, `voice_calls`, and `voice_call_webhook_events` with RLS policies, covering FK indexes, and `updated_at` triggers.
3. **Sarvam Voice Agents adapter (`backend/app/services/sarvam/voice_agents.py`):**
   - Call `POST https://apps.sarvam.ai/api/outbounds/v1/orgs/{org_id}/workspaces/{workspace_id}/outbounds` with `X-API-Key`.
   - Send documented `app_config` (`app_id`, `app_version`, `connection_config`, `agent_variables`, `app_type`, `app_overrides`), `user_config` (`user_phone_number`), and `webhook_config` (`url`, `metadata`).
   - Pass dynamic `transfer_destination` (verified caller phone) in `agent_variables` — never hardcode numbers.
   - Verify webhook authenticity (`Sarvam-Signature` HMAC-SHA256 or constant-time URL/header token).
   - Verify transfer outcomes honestly using `final_agent_variables` and optional Analytics API lookup (`CALL_TRANSFER` end reason); never treat `connected` alone as proof of human transfer.
   - Expose no fake cancel for already-placed calls (Sarvam Instant Outbound provides no cancel/DELETE endpoint); only cancel local `preparing`/`queued` rows.
4. **Backend router (`backend/app/api/v1/voice_calls.py`):**
   - `GET /voice-calls/capabilities`
   - `GET/POST /voice-calls/phone` & `POST /voice-calls/phone/verify` (supports syncing an already-verified WhatsApp link or OTP verification)
   - `PATCH /family-members/{member_id}/call-settings`
   - `POST /voice-calls` (resolves phones server-side only, validates E.164, caller verification, recipient DNC, local calling hours `09:00–20:00`, hourly rate limit, `ENABLE_LIVE_CALLS`, transfer capability)
   - `GET /voice-calls`, `GET /voice-calls/{call_id}`, `POST /voice-calls/{call_id}/cancel`, `DELETE /voice-calls/{call_id}/content`
   - `POST /webhooks/sarvam/instant-outbound` (idempotent correlation, concise post-call summary via `sarvam-105b-conversations`, retention-gated transcript storage, optional conversation card posting for AI Family Check-in)
5. **Frontend integration:**
   - Prominent **Call Now** button + contact setup on every `FamilyMemberCard` in `/app/family`.
   - **Call Configuration** dialog / mobile bottom sheet (`Connect Me` vs `AI Family Check-in`, language, purpose, optional context, masked phones, consent confirmation).
   - Dedicated **Call Status & Completion** route (`/app/calls/$callId`) with animated waveform, honest provider-backed states, verified transfer badge, summary, permitted transcript, delete transcript/summary, follow-up voice message, and call again.
   - **Call History** section on `/app/family`.
6. **Testing & manual telephony setup:**
   - Mocked backend unit/integration tests covering valid creation, invalid E.164, unverified caller phone, missing config, permission checks, unsupported provider, Sarvam API errors, `attempt_id` persistence, webhook correlation, idempotency, `no_answer`/`busy`/`failed`, transcript retention gating, and transfer verification.
   - Frontend component/flow tests for modal, mode/language selection, consent gating, loading/error/completion states, and mobile layout.
   - Manual live-call test checklist documented in `docs/sarvam-voice-agent-setup.md` (never call real phones from CI).

**Exit gate:** full mocked Connect Me & AI Family Check-in journeys pass end-to-end; live calling cleanly activates once Sarvam workspace + telephony env vars and `ENABLE_LIVE_CALLS=true` are provided.

### Phase 6 — Conversation assistant and 7-Day Challenge

**Goal:** add the emotional and product differentiation layer.

Backend:
- Add `Sarvam105BAssistant` adapter using `sarvam-105b`.
- Keep system instructions short, grounded and non-intrusive.
- Send only the minimum necessary user-authorised conversation context.
- Return structured prompt/reply suggestions with explicit source context references where useful.
- Add Prism adapter (`sarvam-prism`) for bounded selection/scoring only.
- Create daily prompt and challenge enrollment/completion endpoints.
- Add prompt generation cache by theme/language/day to reduce repeated calls.

Frontend:
- Add daily prompt card.
- Add “Suggest a reply” with edit-before-send.
- Add challenge overview, day detail and completion feedback.
- Add family progress without competitive leaderboards.

Tests:
- AI suggestion does not auto-send.
- AI output is validated against a schema.
- Prompt is not visible to a user who is not a circle member.
- Prism is used only for supported decision types; prose remains generated by a language model.

**Exit gate:** judge can complete the main exchange and see one generated conversation starter plus the challenge flow.

### Phase 7 — Dictate, documents and family library

**Goal:** support users who prefer dictation and enable useful document-based family moments.

Dictate:
- Add a dictation endpoint using a pinned, currently available Dictate model version.
- Return both raw transcript and polished text when supported.
- User reviews/edits before send.

Document AI:
- Add private upload for PDF/image documents.
- Submit Sarvam Vision / Document AI parse or extract job.
- Poll provider job state in a background worker.
- Save extracted data as a draft.
- Present event/date fields for manual confirmation.
- Avoid automatically creating calendar events.

Frontend:
- Add dictate button to composer.
- Add document upload, parse progress, extracted-data preview and confirm UI.
- Add Family Library with visibility and delete controls.

**Exit gate:** a user can dictate a message or extract event details from a sample invitation and confirm the result.

### Phase 8 — Content Studio: dubbing and consent-based voices

**Goal:** demonstrate video/audio localization as an optional family feature.

- Add a separate “Make a multilingual greeting” workflow.
- Accept only owned or explicitly authorised video/audio.
- Submit Dubbing API job using selected source and target language codes.
- Track job status and store output in private storage.
- Label dubbed output as AI-generated/localised.
- Keep voice cloning off by default.
- If enabled, require the speaker to record/submit their own sample and explicitly consent; support revoke/delete where possible.

**Exit gate:** one short, consented sample greeting is dubbed into one additional supported language, or an honest demo clip shows the tested flow if the API entitlement is unavailable.

### Phase 9 — Cowork / Managed Agents (Optional)

**Goal:** demonstrate scheduled workflows without putting them on the critical path.

Cowork / Managed Agents:
- Verify the Cowork product named in hackathon materials is enabled for the Indus account.
- Public developer docs currently describe Managed Agents for agents, sessions, tools, approvals and schedules. Use only the account-supported API/product.
- Build one bounded workflow: prepare a weekly family prompt or create a recap draft for admin review.
- Require human approval before any message is delivered.

**Exit gate:** optional features are isolated behind capability flags and the core app works if unavailable.

### Phase 10 — Token Factory model registry and evaluation lab

**Goal:** account for all hackathon-listed Token Factory model families and demonstrate meaningful experiments without wasteful fan-out.

Implement a provider interface:

```python
class ChatModelProvider:
    async def generate(self, *, model_id: str, messages: list, response_schema: dict | None = None):
        ...
```

Implement registry configuration for:
- `sarvam-105b`
- `sarvam-105b-conversations`
- `glm5.3`
- `glm5.3-flash`
- `gemma4`
- `deepseekv4.1-flash-1017`
- `deepseekv4.1-flash-1214`
- `deepseekv4-pro` (provisioned access check)
- `kimi-k3.1-pro` (provisioned access check)
- `qwen38-27b`
- `clef` (decision API adapter, not chat generation)
- `embeddinggemma-2` (embedding adapter, not chat generation)
- `sarvam-prism` (decision API adapter)

Model Lab test cases:
1. Generate a warm, non-intrusive family conversation starter from a synthetic scenario.
2. Summarise a short synthetic multilingual transcript in 3 bullets.
3. Convert a synthetic family update into a structured recap.
4. Identify whether a draft contains an unsupported factual claim or inappropriate sensitive inference.
5. Compare model latency and usage metadata.

Rules:
- Use synthetic prompts only unless explicit participant consent is granted.
- Show unavailable/provisioned status instead of silently substituting a model.
- Record model ID, test case, latency, token usage and output score; do not persist real family conversation content in this lab.
- Never call every model for every ordinary user message.
- Clef and Prism are decision models; EmbeddingGemma is for vectors; do not send incompatible requests to them.

**Exit gate:** authorised developer can run a fixed evaluation against each accessible model and see unavailable models identified accurately.

### Phase 11 — QA, polish and submission

- Run formatting, lint, type-check and unit tests.
- Run API integration tests with mocked Sarvam responses.
- Run a small number of real Sarvam smoke tests using synthetic sample audio/text.
- Test permission rules using at least two family members and one unrelated user.
- Test iPhone-sized, Android-sized, tablet and desktop viewports.
- Test microphone permissions, upload failures, slow network and retry states.
- Remove console logs, API keys, test credentials and personal test data.
- Prepare README, environment setup, architecture diagram, feature list and demo script.
- Record a short demo showing a real multilingual voice relay.
- Submit product feedback through the official channel.

**Exit gate:** all P0 acceptance criteria from `prd.md` pass.

---

## 6. API integration map

### Sarvam API adapter modules

```text
backend/app/services/sarvam/
├── client.py                 # API key, timeouts, retries, request ID
├── models.py                 # Configured model registry and capability checks
├── speech_to_text.py         # Saaras v4
├── dictate.py                # Dictate
├── translation.py             # Mayura / Sarvam Translate
├── text_to_speech.py          # Bulbul
├── chat.py                    # Sarvam 105B and Token Factory chat models
├── decisions.py               # Prism and Clef
├── embeddings.py              # EmbeddingGemma 2
├── document_ai.py             # Sarvam Vision / Document AI
├── dubbing.py                 # Content Studio Dubbing API
├── voice_agents.py            # Voice Agents integration adapter
└── managed_agents.py          # Cowork / Managed Agents adapter (if enabled)
```

### Provider safety requirements

- Set explicit model IDs. Do not depend on provider defaults that can change.
- Store endpoint paths and provider version in one adapter/config location.
- Use bounded timeouts and retries.
- Distinguish `429`, `402`, `4xx` validation/authentication errors and `5xx` errors.
- Do not retry `402` insufficient-credit errors.
- Redact secrets and personal content from logs.
- Keep raw provider response samples in tests only when synthetic and scrubbed.
- Track usage metadata if returned by provider.

---

## 7. Environment variables

### Frontend `.env.example`

```env
VITE_API_BASE_URL=http://localhost:8000/api/v1
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
```

Only public Supabase URL/anon key and backend URL belong in the frontend environment. Never add `SARVAM_API_KEY`, database service-role key or backend secret here.

### Backend `.env.example`

```env
APP_ENV=development
APP_NAME=BaatLoop API
API_PREFIX=/api/v1
FRONTEND_ORIGINS=http://localhost:5173

SUPABASE_URL=
SUPABASE_JWT_AUDIENCE=authenticated
SUPABASE_SERVICE_ROLE_KEY=
DATABASE_URL=

SARVAM_API_KEY=
SARVAM_BASE_URL=https://api.sarvam.ai
SARVAM_V2_BASE_URL=https://api.sarvam.ai/v2

DEFAULT_CHAT_MODEL=sarvam-105b
DEFAULT_STT_MODEL=saaras:v4
DEFAULT_TTS_MODEL=bulbul:v4-flash
DEFAULT_TRANSLATION_MODEL=mayura:v1

# Sarvam Voice Agents (Samvaad) — AI Family Connect (server-side only)
ENABLE_LIVE_CALLS=false
SARVAM_VOICE_API_KEY=
SARVAM_ORG_ID=
SARVAM_WORKSPACE_ID=
SARVAM_VOICE_AGENT_APP_ID=
SARVAM_VOICE_AGENT_APP_VERSION=1
SARVAM_VOICE_CONNECTION_ID=
SARVAM_AGENT_PHONE_NUMBER=
SARVAM_VOICE_OUTBOUNDS_BASE_URL=https://apps.sarvam.ai/api/outbounds/v1
SARVAM_VOICE_ANALYTICS_BASE_URL=https://apps.sarvam.ai/api/analytics/v1
SARVAM_VOICE_TELEPHONY_PROVIDER=vobiz
SARVAM_EXOTEL_TRANSFER_CONFIGURED=false
SARVAM_VOICE_TRANSFER_ENABLED=false
SARVAM_TRANSFER_DESTINATION_VARIABLE=transfer_destination
SARVAM_CALL_WEBHOOK_URL=
SARVAM_CALL_WEBHOOK_TOKEN=
SARVAM_CALL_WEBHOOK_SECRET=
SARVAM_MAX_CALL_DURATION_SECONDS=300
SARVAM_CALLS_PER_USER_PER_HOUR=5

REDIS_URL=
MAX_AUDIO_UPLOAD_MB=20
MAX_AUDIO_DURATION_SECONDS=180
SIGNED_URL_TTL_SECONDS=300
AI_JOB_MAX_RETRIES=2
```

Tune limits to current provider and hosting constraints. The values above are initial application guardrails, not claims about Sarvam's maximum request limits.

---

## 8. Credit and usage management (2,000 Indus credits)

The number “2,000 credits” must not be converted to rupees or API requests until the Indus dashboard's credit rules are confirmed. Implement a usage ledger from the beginning.

Requirements:
- Track provider, model, feature, user, job ID, duration/tokens/pages where available, status and estimated credit impact.
- Set per-feature maximums and a global warning threshold.
- Cache translations and TTS per `message_id + language + style + model_version`.
- Keep Model Lab calls manual and small.
- Use short synthetic test clips and small documents during development.
- Disable dubbing and voice-agent calls by default until the core demo is stable; these may consume credits faster than text requests.
- Stop optional jobs when remaining credit balance falls below the configured reserve.
- Provide a developer-only usage panel.

Suggested order of validation:
1. One short Saaras test.
2. One Mayura and one Sarvam-Translate comparison.
3. One Bulbul test.
4. One Sarvam 105B tool/prompt test.
5. One Prism test.
6. Small batch of synthetic tests for each accessible Token Factory chat model.
7. One Document AI sample.
8. Only then test optional dubbing and voice agents.

---

## 9. Test strategy

### Backend unit tests
- Translation router selects supported provider/model path.
- Message state transitions are valid.
- Idempotency prevents duplicates.
- Access-control helper blocks non-members.
- Signed URLs are issued only after authorization.
- Model registry marks provisioned models unavailable when not enabled.
- Error mapping handles `402`, `429`, timeouts and provider errors.

### Backend integration tests
- Authenticated family circle creation and invite acceptance.
- Voice message upload and processing using mocked Sarvam adapters.
- Translation/TTS cache behaviour.
- Document AI parse job lifecycle with mocked provider.
- Message delete schedules removal of associated assets.

### Frontend tests
- Auth and onboarding validation.
- Recorder permission granted/denied states.
- Recording preview/discard/send.
- Original/translated audio player selection.
- Processing and retry states.
- Responsive navigation and mobile composer.
- Challenge completion flow.
- Invite acceptance and membership-denied screen.

### End-to-end test

Use two test accounts in different preferred languages. Record a short sample voice message, complete the Sarvam pipeline, reply from the second account, and verify that the first account can read/play the reply. Use synthetic non-sensitive test content.

---

## 10. Demo script (3–4 minutes)

1. **Opening (15 sec):** introduce BaatLoop and the Call Family More goal — overcoming language barriers and hesitation before calling.
2. **AI Family Connect — Connect Me (75 sec):** open `/app/family`, tap **Call Now** on Grandmother, pick Hindi + **Connect Me**, show verified transfer phone & consent, tap **Start Call**. Sarvam Voice Agent dials, introduces itself transparently as BaatLoop's AI, asks if she wants to speak with Yash, and invokes `call_transfer` to bridge Yash's real phone!
3. **Call outcome & summary (25 sec):** return to `/app/calls/:callId`, show verified transfer outcome, duration, summary, transcript retention toggle, and call history.
4. **Multilingual Voice Relay (45 sec):** send a short voice note between languages; show Saaras v4 transcript, Sarvam-Translate text, and Bulbul v4 Flash audio playback.
5. **AI prompt & 7-Day Challenge (25 sec):** show Prism-ranked AI conversation prompt and today's reconnect challenge task.
6. **Safety & Sarvam depth (20 sec):** highlight DNC, calling hours, dynamic `transfer_destination`, webhook verification, and Model Lab.
7. **Closing (10 sec):** reinforce that BaatLoop uses AI to start real human family conversations — never to replace them.

---

## 11. Definition of done

A feature is complete only when:
- Frontend screen and mobile state are implemented.
- Backend endpoint and request/response schema exist.
- Authentication and circle authorization are enforced server-side.
- Loading, empty, success, partial and error states exist.
- Real integration or a clearly labelled mock is used; no fake “success” state.
- Automated tests cover the critical behaviour.
- README documents setup and required environment variables.
- No provider secret or private key is exposed to the browser.

---

## 12. Official references

- [Sarvam model IDs and access](https://docs.sarvam.ai/api/getting-started/models)
- [Token Factory API](https://docs.sarvam.ai/api/token-factory)
- [Saaras](https://docs.sarvam.ai/api/api-guides-tutorials/models/saaras)
- [Dictate](https://docs.sarvam.ai/api/api-guides-tutorials/dictate/overview)
- [Mayura](https://docs.sarvam.ai/api/api-guides-tutorials/models/mayura)
- [Sarvam Translate](https://docs.sarvam.ai/api/api-guides-tutorials/models/sarvam-translate)
- [Document AI](https://docs.sarvam.ai/api/api-guides-tutorials/document-ai/overview)
- [Voice Agents](https://docs.sarvam.ai/voice-agents/overview)
- [Content Studio](https://docs.sarvam.ai/creative/studio-overview)
- [Dubbing API](https://docs.sarvam.ai/creative/api/dubbing/overview)
- [Managed Agents](https://docs.sarvam.ai/managed-agents/overview)
- [EmbeddingGemma 2](https://docs.sarvam.ai/api/token-factory/models/embeddinggemma-2)

---

**End of build plan**
