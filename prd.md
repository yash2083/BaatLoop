# BaatLoop — Product Requirements Document (PRD)

**Version:** 1.0  
**Last updated:** 28 December 2026  
**Product:** BaatLoop  
**Track:** Sarvam Year-End Hackathon — Call Family More  
**Status:** Build specification for hackathon MVP  

---

## 1. Product summary

### 1.1 One-line description

**BaatLoop helps families stay meaningfully connected across distance, language and generations through multilingual voice conversations, thoughtful prompts and shared family activities.**

### 1.2 Product promise

A family member can speak naturally in their preferred language. BaatLoop helps another family member understand the message in theirs, reply in their own language, and continue the conversation without requiring everyone to use the same language or be online at the same time.

### 1.3 Product positioning

BaatLoop is not a replacement for phone or video calls, and it is not primarily a family photo archive. It is a **conversation continuity platform**: it makes it easier to start, understand, continue and return to family conversations.

### 1.4 Primary differentiator

**Conversation Relay:** an asynchronous, multilingual conversation flow that preserves the original voice message while making a translated transcript and optional translated audio available to the recipient. Replies can travel back in the same way.

The product should always make it clear which content is original, transcribed, translated or AI-generated.

---

## 2. Problem statement

Families often want to stay in touch but face practical barriers:

1. **Language differences:** family members may be more comfortable in different Indian languages or scripts.
2. **Different schedules:** people cannot always call at the same time, so conversations are delayed or abandoned.
3. **Low conversation momentum:** family members may not know what to ask or how to continue beyond a short greeting.
4. **Digital comfort gap:** some older relatives prefer recording a voice message over typing or navigating a complicated interface.
5. **Fragmented family updates:** useful stories, greetings, small life updates and event details are scattered across chat threads and calls.

BaatLoop addresses these barriers with a simple voice-first family space, not by trying to monitor or measure the quality of family relationships.

---

## 3. Goals and non-goals

### 3.1 Hackathon MVP goals

- Make it possible to create or join a private family circle.
- Let a member record or upload a short voice message.
- Transcribe the message using Sarvam speech recognition.
- Translate it into a recipient's preferred language.
- Generate optional translated audio for the recipient.
- Preserve and play the original audio alongside the translated version.
- Let the recipient reply in their own language and continue the same thread.
- Offer thoughtful, optional conversation starters based on user-approved context.
- Provide a seven-day family reconnection challenge.
- Deliver a polished, responsive web experience that works well on mobile screens.
- Make Sarvam APIs central to the product and demonstrable in the app.

### 3.2 Stretch goals

- Import family event details from an invitation or document.
- Create a multilingual voice or video greeting using Content Studio APIs.
- Offer an opt-in voice-agent check-in for relatives who prefer phone calls.
- Add a weekly family audio digest.
- Add a developer/demo-only Sarvam model evaluation lab.
- Connect Cowork or Managed Agents for scheduled, multi-step family coordination, subject to account access.

### 3.3 Non-goals for MVP

- Replacing WhatsApp, phone calls or video-calling platforms.
- Building a public social network or searchable public family directory.
- Automatically calling or messaging family members without clear consent.
- Cloning a relative's voice without explicit, documented permission from that person.
- Inferring emotions, mental health, family conflict, relationship quality or personal traits from speech.
- Automatically scheduling events on external calendars without confirmation.
- Training a custom foundation model.
- Running every available LLM on every user action.

---

## 4. Target users and personas

### Persona A — The young adult living away from home

- Age range: approximately 18–35.
- Often lives in another city for study or work.
- Uses a smartphone and is comfortable with messaging apps.
- Wants to stay connected but has an irregular schedule.
- May communicate more comfortably in English while older relatives prefer an Indian language.

**Primary need:** reply easily and keep conversations going without arranging a live call every time.

### Persona B — The parent coordinating family communication

- Age range: approximately 35–60.
- Coordinates family events, greetings and updates.
- May prefer short voice notes to long typed messages.
- Wants family members to hear important updates in a language they understand.

**Primary need:** share updates once and make them accessible to the whole family.

### Persona C — The older relative

- Age range: approximately 55+.
- May be more comfortable speaking than typing.
- May use a regional language as their primary language.
- Needs large controls, readable text and a predictable interface.

**Primary need:** record, listen and reply with as few steps as possible.

### Persona D — Family-circle administrator

- Creates a circle and invites trusted relatives.
- Manages member access, circle language defaults and challenge participation.

**Primary need:** simple setup and control over who can see family content.

---

## 5. Product principles

1. **Voice-first, not voice-only.** Every voice interaction should have readable text; users can type whenever they prefer.
2. **Preserve the original.** Never silently replace original audio or text with generated output.
3. **Translation is assistance, not authority.** Show the source language and translated language. Allow users to view the original and flag a poor translation.
4. **Consent before action.** Users control who receives content, whether audio is generated, and whether an optional call is placed.
5. **Small, meaningful interactions.** Encourage a short personal exchange rather than maximising notifications or screen time.
6. **Accessible by default.** Large tap targets, clear labels, readable type and straightforward navigation.
7. **Private family spaces.** No public profiles, public feeds or public discovery in the MVP.

---

## 6. Core user journeys

### Journey 1 — Create a family circle

1. User signs up or signs in.
2. User selects their interface language and preferred spoken language.
3. User creates a family circle and chooses a name and optional image.
4. App creates an invite link or one-time invite code.
5. User shares the invite privately.
6. Invited member signs in, previews the circle name and requests/accepts membership according to the configured invite policy.
7. Circle admin can see members and remove access.

**Success condition:** two or more verified accounts can access the same private circle, and a user cannot access a circle they have not joined.

### Journey 2 — Send a multilingual voice message (primary demo journey)

1. Sender opens a family circle or an existing conversation.
2. Sender taps **Record a message**.
3. Sender records a short message, previews it and optionally adds a text caption.
4. Sender selects recipients or uses the thread's existing participants.
5. Backend stores the original audio in private storage.
6. Backend submits audio to Saaras v4 for transcription and language detection.
7. Backend translates the transcript into each recipient's preferred language:
   - Use Mayura for conversational, colloquial or code-mixed text where the language pair is supported.
   - Use Sarvam-Translate for formal translation or broader 22-language coverage.
8. Backend optionally creates translated audio with Bulbul v4 Flash for recipients who enable audio playback.
9. The message appears in the thread with clear states: processing, ready, or failed.
10. Recipient can play original audio, read original transcript, read translated text and play translated audio.
11. Recipient can reply by voice or text in their own language.

**Success condition:** sender and recipient can complete a two-way multilingual exchange, and both original and translated content remain distinguishable.

### Journey 3 — Continue a conversation with an AI prompt

1. A user opens a conversation thread.
2. User taps **Suggest a reply** or **Give us a conversation starter**.
3. Backend sends only the thread context needed for the request, subject to the user's permissions and consent settings.
4. Sarvam 105B generates a small number of optional prompts or reply drafts.
5. Prism may rank the suggestions against explicit criteria such as relevance, simplicity and suitability for the selected age group; it must not make sensitive judgements about people.
6. User edits, discards or sends the selected suggestion.

**Success condition:** user remains in control and no AI-generated message is sent without their action.

### Journey 4 — Complete the 7-Day Family Reconnect Challenge

1. A member starts or joins a challenge within a family circle.
2. The app shows one optional task for the current day.
3. Task examples: send a voice note, ask a relative about a childhood memory, share a small moment from the day, or arrange a family call.
4. Member marks a task complete by sending a message or manually confirming completion.
5. The app shows participation progress without ranking or shaming members.
6. At the end of the week, the app generates a simple recap of shared activities.

**Success condition:** a member can understand today's prompt, complete it and see the family's collective progress.

### Journey 5 — Understand a family document (stretch)

1. A user uploads an invitation, recipe, letter or family event document.
2. Backend submits the file to Sarvam Document AI / Sarvam Vision for parsing or extraction.
3. Extracted text and fields are presented for user review.
4. User confirms event name, date, time and other extracted values.
5. The app creates a family event draft; it does not silently create external calendar events.

**Success condition:** the user can review and correct extracted fields before saving an event.

### Journey 6 — Optional AI-assisted phone check-in (stretch)

1. Family member explicitly opts into AI-assisted check-in calls and selects language, permitted hours and frequency.
2. Circle admin or member schedules a one-off call or reminder.
3. The voice agent clearly identifies itself as an AI assistant and states why it is calling.
4. It asks a short, pre-approved check-in question and lets the person respond or end the call.
5. A transcript or summary is shared only with the people and circle permitted by the participant.
6. The recipient can disable future calls at any time.

**Success condition:** consent and opt-out are visible, and the agent never impersonates a relative.

---

## 7. Functional requirements

Priority labels: **P0** = required for hackathon demo; **P1** = valuable differentiator; **P2** = advanced/optional.

| ID | Priority | Requirement | Acceptance criteria |
|---|---|---|---|
| FR-001 | P0 | Authentication | User can sign up, sign in, sign out and recover access through the selected auth provider. |
| FR-002 | P0 | User profile | User can set display name, avatar, interface language and preferred spoken language. |
| FR-003 | P0 | Family circle | User can create a private circle and invite members using a secure invite token/link. |
| FR-004 | P0 | Membership access | Only active circle members can read circle messages and media. Admin can revoke membership. |
| FR-005 | P0 | Voice recording | Mobile and desktop users can record, preview, discard and send an audio message. |
| FR-006 | P0 | Audio upload | Audio is uploaded to private object storage and linked to a message record. |
| FR-007 | P0 | Transcription | Saaras v4 transcribes the original audio and records the detected/source language where available. |
| FR-008 | P0 | Translation | Backend generates a recipient-language translation using Mayura or Sarvam-Translate according to language coverage and style. |
| FR-009 | P0 | Translation display | UI shows original transcript and translated text with language labels. |
| FR-010 | P0 | Translated playback | Bulbul v4 Flash generates translated audio when recipient settings allow it. |
| FR-011 | P0 | Conversation thread | Members can send voice or text replies and see messages in chronological order. |
| FR-012 | P0 | Message states | UI shows processing, ready, failed and retry states without duplicating messages. |
| FR-013 | P0 | AI conversation prompt | Sarvam 105B can generate optional prompts or draft replies from approved thread context. |
| FR-014 | P0 | 7-day challenge | User can start/join, view daily prompt, mark completion and see circle progress. |
| FR-015 | P0 | Mobile-responsive UI | Primary journeys work on narrow mobile screens, including recording and playback. |
| FR-016 | P0 | Privacy controls | User can manage language preferences, audio generation preference and account access. |
| FR-017 | P1 | Prompt selection | Sarvam Prism scores/ranks prompt candidates against defined non-sensitive criteria. |
| FR-018 | P1 | Dictate input | User can dictate a message and receive polished text plus raw transcript. |
| FR-019 | P1 | Family weekly recap | App creates an opt-in summary from content visible to the requesting member. |
| FR-020 | P1 | Document understanding | User can upload a document and review parsed/extracted data before saving. |
| FR-021 | P1 | Video greeting localization | User can submit an owned/consented video for multilingual dubbing. |
| FR-022 | P2 | Voice-agent call | Opted-in user can receive an AI-disclosed check-in through an approved Voice Agents configuration. |
| FR-023 | P2 | Managed agent scheduling | Managed Agent/Cowork can orchestrate scheduled prompts or recaps if the hackathon account provides access. |
| FR-024 | P2 | Model evaluation lab | Developer/demo role can compare eligible Token Factory models on fixed, non-sensitive sample tasks. |
| FR-025 | P2 | Semantic family search | User can search their permitted message history by meaning using embeddings, subject to retention and consent settings. |

---

## 8. Sarvam product and model integration plan

### 8.1 Core Sarvam model/API integrations

| Product/API | Model or API identifier | BaatLoop use | Priority | Notes |
|---|---|---|---|---|
| Saaras speech-to-text | `saaras:v4` | Transcribe family voice notes; source language; optionally use translate/transliteration modes where suitable. | P0 | Primary voice input model. |
| Mayura translation | `mayura:v1` | Conversational, colloquial and code-mixed translations. | P0 | 11-language set; suitable for casual family messages. |
| Sarvam-Translate | `sarvam-translate:v1` | Formal translations and broader scheduled-language coverage. | P0/P1 | 22 Indian languages + English; formal style. |
| Bulbul TTS | `bulbul:v4-flash` | Generate translated voice playback and spoken prompts. | P0 | Recipient can disable generated audio. |
| Dictate | `dictate-v1-2026-11-05` (pin version after confirming availability) | Convert spoken input into polished, sendable text; use for typed-message composer. | P1 | Dictate differs from verbatim transcription: it returns intended/cleaned text as well as raw transcript. |
| Sarvam 105B | `sarvam-105b` | Conversation prompt generation, reply drafts, structured orchestration and tool selection. | P0 | Main reasoning model. Always validate structured outputs server-side. |
| Sarvam 105B Conversations | `sarvam-105b-conversations` | Optional low-latency conversational experience or voice-agent dialogue. | P1 | Use only for a clear live-dialogue need. |
| Sarvam Prism | `sarvam-prism` | Structured choice/score decisions: select a suitable prompt, classify content workflow or rank candidate prompts. | P1 | Decisions API returns probabilities; it does not generate prose. |
| Sarvam Vision / Document AI | `sarvam-vision-v1` | Parse invitations, recipes, letters and extract event fields. | P1 | Use async job lifecycle and show extraction review state. |
| Voice Agents (Samvaad) | Agent configured in Sarvam console/API | Opt-in family check-in call and web voice-agent demo. | P2 | Must disclose AI identity and require consent. |
| Content Studio / Dubbing | Dubbing API | Localise a family video greeting into supported target languages. | P2 | Only process media the uploader owns or has permission to use. |
| Instant Voice Cloning | Voice cloning API | Optional consent-based personal narration voice. | P2 / gated | Require explicit speaker consent and clear deletion controls; do not use as a default feature. |
| Cowork / Managed Agents | Confirm product access; public developer docs expose Managed Agents | Scheduled prompts, recap workflows and multi-step coordination. | P2 | Do not make core app depend on account-specific preview access. |

### 8.2 Token Factory model catalogue and intended use

BaatLoop should support the listed models through a backend **Model Registry**. Do not call all models for every user request. Use a dedicated developer-only **Model Lab** to run the same fixed evaluation cases and compare outputs, latency and token usage. Only models with a clear product role should be enabled in user-facing flows.

| Model | Model ID | Access status documented by Sarvam | Potential BaatLoop use |
|---|---|---|---|
| Sarvam 105B | `sarvam-105b` | Serverless | Primary conversation reasoning and tool calling. |
| Sarvam 105B Conversations | `sarvam-105b-conversations` | Serverless | Natural dialogue and voice-agent conversation. |
| GLM-5.3 | `glm5.3` | Serverless | Long-horizon multi-step workflow planning; compare against 105B. |
| GLM-5.3 Flash | `glm5.3-flash` | Serverless | Lower-cost prompt drafting or lightweight classification experiments. |
| Gemma 4 31B | `gemma4` | Serverless | Image-input experiments for user-uploaded family photos or invitation imagery; user-facing use only after quality evaluation. |
| DeepSeek V4.1 Flash 1017 | `deepseekv4.1-flash-1017` | Serverless | Long transcript summarisation and thread continuity experiments. |
| DeepSeek V4.1 Flash 1214 | `deepseekv4.1-flash-1214` | Serverless | Newer checkpoint comparison for long-context tasks. |
| DeepSeek V4 Pro | `deepseekv4-pro` | Provisioned Throughput | Optional long-context comparison if account is enabled. |
| Kimi K3.1 Pro | `kimi-k3.1-pro` | Provisioned Throughput | Optional video-input / multimodal comparison if account is enabled. |
| Qwen 3.8 27B | `qwen38-27b` | Serverless | Multimodal and tool-calling comparison. |
| Clef | `clef` | Serverless | Image decision/scoring experiments through Decisions API; not a text-generation replacement. |
| EmbeddingGemma 2 | `embeddinggemma-2` | Serverless | Semantic retrieval of the requesting member's permitted message history. |

**Access gate:** at startup, fetch/check the current model catalogue where supported, keep a configured allowlist, and mark unsupported/provisioned models as `unavailable` rather than failing the user experience. The exact model list and access status can change; validate in the Indus account immediately before integration.

### 8.3 Model-routing rules

- Use `sarvam-105b` for the primary AI prompt/reply generation path.
- Use Prism only when the task is a bounded choice or score, such as selecting one of several prompt candidates.
- Use Mayura for casual family chat translation when the language pair is supported; use Sarvam-Translate for broader language coverage or formal text.
- Use `embeddinggemma-2` only when semantic search is enabled and the user has consented to indexing their content.
- Use other Token Factory chat models in Model Lab and optionally as fallback after quality tests; do not fan out every personal message to multiple models.
- Use Clef only for image-related decision tasks if a validated need exists.
- Use provisioned DeepSeek V4 Pro and Kimi K3.1 Pro only after successful access validation.

---

## 9. Information architecture

### Public/authenticated entry
- `/` — landing page / product introduction.
- `/auth` — sign in / sign up.
- `/invite/:token` — preview and join a family circle.

### Authenticated app
- `/app/home` — personal dashboard, recent conversations and daily prompt.
- `/app/conversations` — list of family conversations.
- `/app/conversations/:conversationId` — message thread and conversation relay.
- `/app/record` — voice recording composer.
- `/app/family` — member directory and circle settings.
- `/app/challenge` — 7-Day Reconnect Challenge.
- `/app/library` — optional family documents and generated media.
- `/app/settings` — profile, language, privacy and notification preferences.

### Admin/developer-only
- `/app/admin` — circle-level management tools.
- `/dev/model-lab` — model evaluation console; not visible to ordinary family members.

---

## 10. High-level data model

Use UUID primary keys and UTC timestamps. Store media in private object storage; keep only storage keys and metadata in PostgreSQL.

### `profiles`
- `id` UUID, references auth user.
- `display_name` text.
- `avatar_path` nullable text.
- `interface_language` text, e.g. `en-IN`.
- `preferred_spoken_language` text, e.g. `kn-IN`.
- `created_at`, `updated_at`.

### `family_circles`
- `id` UUID.
- `name` text.
- `created_by` UUID.
- `avatar_path` nullable text.
- `default_language` nullable text.
- `created_at`, `updated_at`.

### `family_members`
- `id` UUID.
- `circle_id` UUID.
- `user_id` UUID.
- `role` enum: `owner`, `admin`, `member`.
- `status` enum: `invited`, `active`, `removed`.
- `joined_at` nullable timestamp.
- Unique constraint on `(circle_id, user_id)`.

### `family_invites`
- `id` UUID.
- `circle_id` UUID.
- `token_hash` text; never store raw invite token.
- `created_by` UUID.
- `expires_at` timestamp.
- `max_uses`, `uses_count` integers.
- `revoked_at` nullable timestamp.

### `conversations`
- `id` UUID.
- `circle_id` UUID.
- `title` nullable text.
- `created_by` UUID.
- `created_at`, `updated_at`.

### `conversation_members`
- `conversation_id` UUID.
- `user_id` UUID.
- `joined_at` timestamp.
- `muted_at` nullable timestamp.

### `messages`
- `id` UUID.
- `conversation_id` UUID.
- `sender_id` UUID.
- `message_type` enum: `voice`, `text`, `system`.
- `text_body` nullable text.
- `original_audio_path` nullable text.
- `source_language` nullable text.
- `processing_status` enum: `queued`, `transcribing`, `translating`, `generating_audio`, `ready`, `partial`, `failed`.
- `created_at`, `updated_at`, `deleted_at` nullable timestamp.

### `message_transcripts`
- `id` UUID.
- `message_id` UUID.
- `transcript_text` text.
- `language_code` text.
- `transcript_kind` enum: `raw`, `dictated`.
- `provider_model` text.
- `created_at`.

### `message_translations`
- `id` UUID.
- `message_id` UUID.
- `recipient_language` text.
- `translated_text` text.
- `translation_model` text.
- `style` text.
- `status` enum: `queued`, `ready`, `failed`.
- Unique constraint on `(message_id, recipient_language, style)`.

### `message_audio_variants`
- `id` UUID.
- `message_id` UUID.
- `recipient_language` text.
- `audio_path` text.
- `tts_model` text.
- `status` enum: `queued`, `ready`, `failed`.

### `message_reactions`
- `id` UUID.
- `message_id` UUID.
- `user_id` UUID.
- `reaction` text.

### `daily_prompts`
- `id` UUID.
- `circle_id` UUID nullable.
- `prompt_text` text.
- `language_code` text.
- `theme` text.
- `created_by_model` text.
- `active_date` date.

### `challenge_enrolments`
- `id` UUID.
- `circle_id` UUID.
- `challenge_key` text.
- `starts_on` date.
- `status` enum: `active`, `completed`, `paused`.

### `challenge_completions`
- `id` UUID.
- `enrolment_id` UUID.
- `user_id` UUID.
- `day_number` integer.
- `completed_at` timestamp.
- `evidence_message_id` nullable UUID.

### `family_documents` (P1)
- `id` UUID.
- `circle_id` UUID.
- `uploaded_by` UUID.
- `storage_path` text.
- `document_type` text.
- `parse_status` text.
- `extracted_json` JSONB.
- `created_at`.

### `ai_job_runs`
- `id` UUID.
- `user_id` UUID.
- `circle_id` nullable UUID.
- `job_type` text.
- `provider` text.
- `model_id` text.
- `status` text.
- `input_tokens`, `output_tokens` nullable integers.
- `estimated_credits` nullable numeric.
- `error_code` nullable text.
- `created_at`, `completed_at`.

### `consent_records`
- `id` UUID.
- `user_id` UUID.
- `consent_type` text, e.g. `voice_agent_calls`, `voice_clone`, `content_processing`.
- `scope` JSONB.
- `granted_at` timestamp.
- `revoked_at` nullable timestamp.

---

## 11. Backend API requirements

All app endpoints should be versioned under `/api/v1`. Exact payload schemas should be committed in the backend OpenAPI specification and shared with the frontend.

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/auth/session/verify` | Optional session/JWT verification helper if needed. |
| GET/POST | `/circles` | List and create circles. |
| GET/PATCH/DELETE | `/circles/{circle_id}` | Read/update/archive a circle. |
| POST | `/circles/{circle_id}/invites` | Create invite. |
| POST | `/invites/{token}/accept` | Accept invite. |
| GET/POST | `/circles/{circle_id}/conversations` | List/create conversations. |
| GET | `/conversations/{conversation_id}/messages` | Cursor-paginated messages. |
| POST | `/conversations/{conversation_id}/messages/text` | Send a text message. |
| POST | `/conversations/{conversation_id}/messages/voice` | Create message and return upload instructions or accept multipart audio. |
| GET | `/messages/{message_id}` | Read message processing state and variants. |
| POST | `/messages/{message_id}/retry` | Retry failed AI processing where safe. |
| DELETE | `/messages/{message_id}` | Delete message and schedule media cleanup. |
| POST | `/messages/{message_id}/suggestions` | Generate optional conversation prompts/reply drafts. |
| POST | `/messages/{message_id}/translate` | Request translation for a target language. |
| POST | `/messages/{message_id}/audio-variant` | Request translated TTS variant. |
| GET/POST | `/challenge` | Read/start challenge. |
| POST | `/challenge/{enrolment_id}/complete` | Mark daily challenge complete. |
| POST | `/documents` | Upload and queue Document AI job. |
| GET | `/documents/{document_id}` | Read parse state and extracted data. |
| POST | `/voice-agent/consent` | Store/update opt-in consent. |
| POST | `/voice-agent/schedule` | Schedule an approved check-in if configured. |
| GET/PATCH | `/profile` | Read/update profile and language preferences. |
| GET/PATCH | `/settings/privacy` | Read/update privacy settings. |
| GET | `/dev/models` | Return configured Model Lab models to authorised developer/admin. |
| POST | `/dev/model-evaluations` | Run a fixed test case against selected allowed models. |

### API behaviour requirements

- Authenticate all private routes using the Supabase-issued user token or the selected auth mechanism.
- Enforce circle membership on every read/write, not only in the frontend.
- Use cursor pagination for messages.
- Use idempotency keys for message creation, AI job creation and retry.
- Never expose Sarvam API keys to the browser.
- Return processing status immediately for long-running transcription, document, dubbing and TTS jobs; update status through polling or Supabase Realtime.
- Use signed, short-lived URLs for private media playback/download.
- Apply rate limits per user and per circle to prevent accidental credit consumption.

---

## 12. Non-functional requirements

### Security and privacy

- Private-by-default family circles.
- Row-level security on all family-scoped tables.
- Private storage buckets for audio, images, documents and generated media.
- Signed URLs with short expiry.
- Server-side secrets only; no Sarvam key in frontend bundles, local storage or public environment variables.
- Validate MIME type, file size, audio duration and file signatures.
- Sanitize uploaded filenames and metadata.
- Use least-privilege backend access.
- Provide deletion for user messages and uploaded media; queue deletion of derived transcripts/audio where applicable.
- Do not use personal family content for model benchmarking. Model Lab must use synthetic or explicitly consented test fixtures.
- Require explicit consent for voice cloning and AI phone calls; retain consent timestamp, scope and revocation.
- AI-generated content must be labelled.

### Accessibility

- WCAG 2.2 AA target for core workflows.
- Keyboard access for desktop actions.
- Visible focus states.
- Minimum 44px touch targets on mobile.
- Respect reduced-motion preferences.
- Use labels and text in addition to icons.
- Use Noto Sans or a tested multilingual font fallback for Indian scripts.

### Reliability and performance targets

- Initial app shell should load quickly on a typical mobile network; optimise media and defer non-critical assets.
- Message list should support pagination and incremental loading.
- AI processing must be asynchronous and recoverable.
- Failed AI calls must not lose the original voice message.
- Retry must not create duplicate messages or duplicate billable jobs.
- Use exponential backoff for transient provider errors and stop retrying on permanent validation/authentication errors.
- Provide a visible fallback: original audio can still be played when transcription/translation fails.

### Observability

- Structured request logs with request ID, user ID, action type, provider, model ID, duration and status.
- Do not log raw audio, full transcripts or API secrets by default.
- Track API usage and estimated credits per job.
- Add per-feature kill switches so expensive integrations can be disabled independently.

---

## 13. Success metrics

### Product metrics

- Family circles with at least two active members.
- Percentage of new users who send or receive a first voice message.
- Voice messages that reach `ready` state.
- Percentage of translated messages that are played/read.
- Replies received per conversation thread.
- Challenge enrolments and day completion rate.
- Weekly active family circles.

### Quality metrics

- Transcription failure rate.
- Translation failure rate and user-reported translation issues.
- Median processing time by API stage.
- TTS generation success rate.
- Duplicate message/job rate.
- Permission-denied events correctly blocked.

### Hackathon demonstration metrics

- A judge can create/join a circle without developer assistance.
- A voice message can be recorded, transcribed, translated, played and replied to end-to-end.
- At least two different Indian languages are demonstrated live.
- At least three distinct Sarvam products are visibly used in meaningful workflows.
- The app works at a mobile viewport and a desktop viewport.
- A README and demo video explain setup and the main journey.

---

## 14. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Language/model access mismatch | Some chosen language pairs or models may not be available. | Build a language/model capability registry and fall back to original audio/text. Test actual Indus key access early. |
| Excessive API usage | 2,000 credits may be consumed before the demo. | Cache translations/TTS per message-language pair, enforce quotas, and keep model comparison opt-in. |
| Slow long-running jobs | User may think the app is stuck. | Use clear processing states, background jobs and realtime/polling updates. |
| Poor transcription in noisy audio | Conversation meaning may be distorted. | Preserve audio, show transcript for review and permit correction. |
| Translation changes nuance | Family message may be misunderstood. | Label translation, preserve source, allow original playback and corrections. |
| Voice cloning misuse | Privacy and trust harm. | Keep out of MVP; require explicit per-speaker consent and deletion. |
| Unwanted AI calls | User trust harm and cost. | Optional P2 feature with opt-in, quiet hours, frequency caps and immediate opt-out. |
| Shared family-device access | Private content may be exposed. | Session security, explicit sign-out, no public links for media and role-based access. |
| Preview feature unavailable | Cowork or provisioned models cannot be used. | Treat as optional adapters; core product must work without them. |

---

## 15. Release acceptance checklist

### Core demo must pass

- [ ] User can create an account and profile.
- [ ] User can create a family circle and invite a second test account.
- [ ] Both members can open a private conversation.
- [ ] Member A can record and send a voice note.
- [ ] The app stores original audio privately.
- [ ] Saaras transcription completes or a visible error/fallback is shown.
- [ ] Translation is generated into member B's preferred language.
- [ ] Bulbul audio can be generated and played if enabled.
- [ ] Member B can reply in another language.
- [ ] Member A can view/play the reply and translation.
- [ ] AI suggestions are optional and never auto-send.
- [ ] Reconnect Challenge can be started and completed.
- [ ] Mobile and desktop layouts are usable.
- [ ] Unauthorized users cannot read circle messages or media.
- [ ] Sarvam secrets are not exposed in frontend source or network responses.

### Submission readiness

- [ ] Public repository exists.
- [ ] README has setup, env vars, architecture, supported features and troubleshooting.
- [ ] Demo deployment or a reproducible demo video is available.
- [ ] Demo data is synthetic or participants have consented.
- [ ] Product feedback is submitted through the hackathon channel.
- [ ] Latest build stage and actual Sarvam products used are accurately documented.

---

## 16. Official technical references

Use the official documentation as the source of truth. Model IDs, access, limits and pricing may change; validate before implementation and submission.

- [Sarvam Models and model IDs](https://docs.sarvam.ai/api/getting-started/models)
- [Token Factory](https://docs.sarvam.ai/api/token-factory)
- [Open-weight model catalogue](https://docs.sarvam.ai/api/token-factory/models)
- [Saaras speech-to-text](https://docs.sarvam.ai/api/api-guides-tutorials/models/saaras)
- [Dictate](https://docs.sarvam.ai/api/api-guides-tutorials/dictate/overview)
- [Mayura](https://docs.sarvam.ai/api/api-guides-tutorials/models/mayura)
- [Sarvam Translate](https://docs.sarvam.ai/api/api-guides-tutorials/models/sarvam-translate)
- [Bulbul / text-to-speech](https://docs.sarvam.ai/api/api-guides-tutorials/models)
- [Sarvam Prism](https://docs.sarvam.ai/api/token-factory/models/sarvam-prism)
- [Document AI](https://docs.sarvam.ai/api/api-guides-tutorials/document-ai/overview)
- [Voice Agents](https://docs.sarvam.ai/voice-agents/overview)
- [Content Studio](https://docs.sarvam.ai/creative/studio-overview)
- [Dubbing API](https://docs.sarvam.ai/creative/api/dubbing/overview)
- [Managed Agents](https://docs.sarvam.ai/managed-agents/overview)
- [EmbeddingGemma 2](https://docs.sarvam.ai/api/token-factory/models/embeddinggemma-2)

---

**End of PRD**
