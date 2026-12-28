# BaatLoop — Product Requirements Document (PRD)

**Version:** 5.0  
**Last updated:** 28 December 2026  
**Product:** BaatLoop  
**Tagline:** *Give families more reasons — and easier ways — to stay close.*  
**Track:** Sarvam Year-End Hackathon — **Call Family More**

---

## 1. Product Vision

**Discover a reason to connect → Start a conversation → Continue asynchronously or through a live WebRTC call → Preserve meaningful moments → Create another reason to connect.**

BaatLoop combines the existing **Family Memory Engine** (pgvector `0.8.2` + `embeddinggemma-2` + **Ask BaatLoop** RAG chatbot), **Conversation Relay**, **Family Quests**, and **Three Generations** with seven cohesive connection experiences — **zero PSTN / telephony / Voice Agent dependencies**:

1. **AI-Powered Conversation Nudges** — Personalised, memory-grounded reasons to reach out (dismiss, save, snooze, complete, **Start a call**, **Send a voice message**, **View related memory**). Zero guilt loops or fabricated history.
2. **In-App Family Voice & Video Calling (WebRTC / LiveKit SFU)** — Real 1:1 audio, 1:1 video, and group family calls between authenticated BaatLoop users with backend-issued LiveKit JWT room tokens, incoming/missed/declined/cancelled/ended/scheduled states, call history, and honest configuration gating when LiveKit credentials are unset.
3. **AI Call Companion** — Before call (memory-grounded starters), during call (optional lightweight non-listening side panel), after call (optional save memory, add note, create activity, schedule next call). Never listens to or records calls automatically.
4. **Voice Message Chain** — Extends existing `messages` & `conversations` with reply trees, forwarding + personal question note, chronological chain view, private-media signed URLs, privacy preservation on forwarding, Sarvam transcription/translation, chain summary, and honest group-call suggestion.
5. **Ask Grandma** — Weekly family-learning experience targeting any selected elder/relative, grounded in actual approved memories, supporting skip/regenerate, complete with text or voice, and propose new memory.
6. **Family Call Challenges** — Extends existing `family_quests` with call/voice/learning objectives, transparent verification labels (`verified_call`, `verified_voice`, `verified_memory`, `self_reported`), shared non-competitive progress board, and family milestones (never rewards raw call duration or ranks members).
7. **Family Connection Score** — Transparent, explainable weekly score (`0–100`) derived strictly from voluntary recorded activities (calls, voice messages, participating members, completed activities, approved memories), week-over-week comparison, privacy opt-out, zero relationship/emotional inferences.

---

## 2. Existing Repository Audit (28 December 2026)

| Module / Capability | Status before v5.0 | v5.0 Action |
|---|---|---|
| Supabase Auth (ES256 JWT), Circles, Invites, RLS, Private Storage | Implemented & verified | Reuse intact |
| Family Memory Engine (`0006`, pgvector `0.8.2`, `embeddinggemma-2`, revisions, permissions) | Implemented & live QA verified | Reuse for nudges, starters, Ask Grandma & post-call saves |
| Ask BaatLoop RAG chatbot (`/app/ask`, tool calling, Hindi TTS, persisted action cards) | Implemented & live QA verified | Preserve intact |
| Conversation Relay (`messages`, `conversations`, transcripts, translations, Bulbul v4) | Implemented & live QA verified | Extend `messages` with `reply_to_message_id`, `forwarded_from_message_id`, `chain_note`, `addressed_to_user_id` for **Voice Message Chains** |
| Family Quests (`0005`, 6 categories, collective rewards) | Implemented & live QA verified | Extend `family_quests` with `challenge_kind`, `verification_source`, `objective_type`, `linked_room_id` for **Family Call Challenges** & milestones |
| Three Generations (`0005`, Perspective Map, Roundtable audio) | Implemented & live QA verified | Preserve intact |
| **Conversation Nudges** | Not implemented | Build (`0007`, `/nudges`, UI on Home) |
| **In-App WebRTC Calling (LiveKit SFU) & Scheduling** | Not implemented (previous code was PSTN Voice Agents — excluded) | Build (`livekit-client` + backend JWT tokens, `call_rooms`, `call_participants`, `call_events`, `/connect`) |
| **AI Call Companion** | Not implemented | Build (before/during/after panels in `/connect`) |
| **Ask Grandma Weekly Learning** | Not implemented | Build (`weekly_learning_activities`, `/learn`, Home card) |
| **Family Connection Score** | Not implemented | Build (`connection_activity_events`, explainable `0–100` formula, `/connect` & Home summary) |
| **LiveKit Cloud / SFU Credentials** | Not configured in `backend/.env` | Implement full real integration + explicit config-required notice until `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` are provided |

---

## 3. Privacy, Security & Non-Fabrication Guarantees
- All family endpoints validate circle membership & ownership server-side; Supabase RLS enabled on all `0007` tables (`TO authenticated`, `(select auth.uid())`, `app_private.is_circle_member(circle_id)`).
- LiveKit room access tokens are minted **exclusively** by FastAPI after verifying participant membership in `call_rooms` / `call_participants`; `LIVEKIT_API_SECRET` never enters frontend code.
- **No fake calls:** Without LiveKit credentials, calling UI clearly states media infrastructure is not configured rather than simulating audio/video connectivity.
- Forwarding a voice chain never leaks unrelated private messages; private storage uses short-lived signed URLs.
- No automatic call recording or transcription; every AI-generated memory enters `approval_status='pending'` for explicit user review.
- Activity tracking respects opt-out privacy (`track_connection_activity`) and never makes psychological or relationship-quality inferences.
