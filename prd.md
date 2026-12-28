# BaatLoop — Product Requirements Document (PRD)

**Version:** 3.0  
**Last updated:** 28 December 2026  
**Product:** BaatLoop  
**Tagline:** *Make Every Conversation Count.*  
**Track:** Sarvam Year-End Hackathon — **Call Family More**  
**Status:** Active full-stack specification (three interconnected pillars, zero telephony dependencies)

---

## 1. Product Vision

**BaatLoop is an AI-powered multilingual family connection platform that helps families stay emotionally close across distance, languages, busy schedules and generations.**

We are not building a conventional messaging app, photo gallery, chatbot, or telephone calling app. BaatLoop actively creates meaningful family interactions through three interconnected pillars:

1. **Conversation Relay** — Continuous multilingual voice conversations with **Pass the Conversation** (user-approved member invites) and contextual **AI follow-up questions** (`sarvam-105b` + `sarvam-prism`) so conversations never die after one voice note.
2. **Family Quests** — Interactive daily, weekly, group and individual bonding quests across 6 categories, with voice/text submissions, defined completion conditions, and non-competitive collective points, streaks, milestones and badges.
3. **Three Generations (*"One Question. Three Perspectives."*)** — Signature intergenerational experience collecting async voice/text answers to one question across family members in different languages, generating a strictly grounded **Family Perspective Map** and an AI-narrated **Family Roundtable** audio recap (`bulbul:v4-flash`, never cloning voices).

### The Continuous Family Interaction Loop

All three pillars share a single family circle, language preferences and activity context:

`Family Quest` → response starts a `Conversation Relay` → AI suggests bringing in another relative (**Pass the Conversation**) → topic inspires a `Three Generations` activity → answers generate a `Family Perspective Map` + `Family Roundtable` → Roundtable creates the next `Family Quest`.

---

## 2. Existing Project Audit (28 December 2026)

| Feature / Area | Status | Notes |
|---|---|---|
| Auth (Supabase JWT ES256, refresh, password reset) | Implemented & working | Keep intact |
| Family Circles, Invites (hashed tokens), RLS, Storage | Implemented & working | Keep intact; add optional user-provided `generation_label` on `family_members` |
| Voice Relay (`saaras:v4` → `sarvam-translate:v1`/`mayura:v1` → `bulbul:v4-flash`) | Implemented & working | On-demand translate + TTS audio + flag translation working |
| Dictate (`dictate-v1-2026-11-05`), Document AI (`doc-ai/v1/job/parse`) | Implemented & working | Add action to turn parsed doc into Prompt / Quest / Three Generations |
| Model Lab + Usage Ledger (`ai_job_runs`) | Implemented & working | Keep intact for synthetic comparison & ₹1,999 credit tracking |
| **Pass the Conversation** & contextual AI follow-ups | Not implemented | Build in Phase 3 |
| Conversation timeline reactions, milestones & new filters (`unanswered`, `mine`, `grandparents`, `recent`) | Partially implemented | `message_reactions` table exists; wire endpoints + UI |
| **Family Quests** (6 categories, AI generator, voice/text responses, collective points/badges/streaks) | Not implemented | Build in Phase 4 (keep legacy 7-Day Challenge intact) |
| **Three Generations** (categories, custom Qs, responses, Perspective Map, Family Roundtable audio) | Not implemented | Build in Phase 5 |
| Unified Home dashboard & updated Desktop/Mobile nav | Needs update | Update in Phase 6 |
| Outbound Telephony / Voice Agents / Samvaad | Excluded by v3.0 | Removed from active UX & product dependencies |

---

## 3. Core Functional Requirements

### 3.1 Conversation Relay (`P0`)
- Original audio is ALWAYS preserved and playable alongside original transcript, translated text, and translated Bulbul v4 Flash audio (when language is supported by Bulbul).
- **Contextual AI follow-up questions:** `sarvam-105b` reads only the permitted thread context (bounded window) and drafts 2–3 short, culturally respectful, non-repetitive follow-ups; `sarvam-prism` scores/picks the best candidate. Users can tap to edit/send or skip.
- **Pass the Conversation:** `sarvam-105b` suggests inviting an existing circle member who is not yet in the thread when a topic fits; **users must approve** before any member is added to `conversation_members`.
- **Reactions & milestones:** Members can react to messages (`message_reactions`) and see milestones (e.g., quest linked, member joined, Roundtable linked).
- **Filters:** `All`, `Unanswered`, `Involving me`, `Grandparents` (based on user-provided `generation_label` / `relationship`), `Recent`.
- **Turn into Three Generations:** One click drafts a Three Generations question from the current conversation topic.

### 3.2 Family Quests (`P0`)
- **6 Categories:** `Childhood Stories`, `Family Traditions`, `Daily Connection`, `Generational Learning`, `Family Trivia`, `Creativity and Activities`.
- **Types:** `daily`, `weekly`, `group`, `individual`.
- **AI Generation:** `sarvam-105b` generates contextual, non-repeating quests informed by member count, relationships, languages, prior quest titles, and optional approved conversation snippet; `sarvam-prism` selects category/relevance.
- **Participation & Completion:** Voice or text responses (voice transcribed via `saaras:v4`), clear instructions and completion conditions, custom quests, due date.
- **Non-competitive rewards:** Collective circle points, participation streaks (no penalty for missing a day), milestone badges, duplicate-reward prevention via unique `(quest_id, user_id)` completion constraints.
- **Cross-feature bridge:** Any quest response can launch or link into a **Conversation Relay**.

### 3.3 Three Generations — *"One Question. Three Perspectives."* (`P0`)
- **10 Categories + Custom Questions:** `Childhood and memories`, `Love and relationships`, `Career and ambitions`, `Happiness and life`, `Family traditions`, `Technology and society`, `Parenting and education`, `Festivals and celebrations`, `Life lessons`, `Dreams and aspirations`.
- **Async Responses:** Selected participants receive the question translated into their preferred language; they answer independently via voice (`saaras:v4` transcription + translation) or text.
- **Family Perspective Map:** Strictly grounded in actual participant responses — **never invents opinions, psychological profiles, or stereotypes**. Displays `shared_themes`, respectful `differences`, `highlights`, and `summary` via `sarvam-105b` JSON output, supporting partial comparisons when allowed.
- **Family Roundtable:** Generates a concise narrator script introducing actual contributions, shared ideas, respectful differences, and a **closing follow-up question**; synthesizes narrator audio with `bulbul:v4-flash` (stored privately; **never clones or imitates family voices**). Clearly labelled as an AI narrator.
- **Cross-feature bridges:** Roundtable can generate the next **Family Quest** or continue into a **Conversation Relay**.

---

## 4. Sarvam AI Integration Matrix

| Product | Model ID | BaatLoop Role |
|---|---|---|
| Saaras v4 | `saaras:v4` | Voice message, quest response & Three Generations transcription + language detection |
| Mayura | `mayura:v1` | Colloquial/code-mixed translation (11 core languages, on-demand) |
| Sarvam Translate | `sarvam-translate:v1` | Accurate translation across 22 Indian languages + English |
| Bulbul v4 Flash | `bulbul:v4-flash` | Translated playback audio + **Family Roundtable** AI narrator audio |
| Sarvam 105B | `sarvam-105b` | Primary reasoning: follow-ups, Pass-the-Conversation suggestion, quests, Perspective Map, Roundtable script |
| Sarvam 105B Conversations | `sarvam-105b-conversations` | Fast reply drafts, weekly recaps, document field extraction |
| Sarvam Prism | `sarvam-prism` | Bounded candidate scoring/ranking for prompts, follow-ups & quest categories |
| Dictate | `dictate-v1-2026-11-05` | Voice-to-polished-text composer input |
| Document AI | `sarvam-vision-v1` (`/doc-ai/v1/job/parse`) | Parse recipes, invitations, letters → turn into Prompt / Quest / Three Generations |
| Token Factory Models | `/v2/models` catalogue | Developer Model Lab comparisons only (never fanned out in user flows) |

**Explicitly excluded:** Voice Agents / Samvaad, outbound telephony, Vobiz, Plivo, Exotel, call transfer, phone number rental, KYC, voice cloning.

---

## 5. Security, Privacy & Credit Management
- Private circles, server-side membership checks, RLS on every public table, private storage buckets with short-lived signed URLs.
- Generation/life-stage labels (`grandparent`, `parent`, `young_adult`, `child`, `other`) are **optional and user-provided** — never inferred from voice.
- No voice cloning, no invented family quotes, clear AI labels on translations, summaries, Perspective Maps and Roundtable narration.
- Transcript deletion, document deletion, per-user rate limits, upload size/duration limits, translation/TTS caching, and honest `ai_job_runs` usage estimates (approx. ₹1,999 shared Indus credit budget — never displays fabricated live balances).

---

## 6. Hackathon Demo Flow (Success Criteria)
1. Home shows unified family dashboard and suggests asking Grandmother about her childhood festival.
2. User sends voice question → translated cleanly → Grandmother replies in Kannada → `saaras:v4` + `sarvam-translate:v1` + `bulbul:v4-flash`.
3. `sarvam-105b` suggests a contextual follow-up + **Pass the Conversation** suggests inviting Mother (user approves).
4. Create **Three Generations** activity (*"What is your favourite festival memory?"*) → members respond in different languages.
5. **Family Perspective Map** renders shared themes, respectful differences & grounded summary.
6. **Create Family Roundtable** synthesizes clearly labelled AI narrator audio (`bulbul:v4-flash`).
7. Roundtable generates the next **Family Quest**.
8. Zero app errors, mobile-responsive across 360–1440px, zero secrets exposed.
