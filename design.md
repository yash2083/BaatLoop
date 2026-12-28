# BaatLoop — Frontend Design Specification

**Version:** 5.0 (Shipped — Landing Redesign & UI Polish)  
**Last updated:** 28 December 2026  
**Tagline:** *Discover a reason to connect. Keep every story alive.*  
**Companion docs:** [prd.md](prd.md) · [buildplan.md](buildplan.md) · [README.md](README.md)

---

## 1. Visual Language & Accessibility
- **Warm editorial palette:** `#FAF8F4` paper background, `#25343A` ink & dark sidebar, `#BF7358` terracotta (deepened `--primary` for `>= 4.5:1` white button contrast), `#819786` / `#E7EEE8` sage, `#D4AE69` / `#F7EFDD` ochre, `#E7E2D9` borders.
- **Typography:** Manrope display (`h1–h4`, crisp `-0.015em` tracking) + Inter / Noto Sans (with Indic script fallbacks: Kannada, Devanagari, Telugu) + `tabular-nums` on durations, scores, and counts.
- **Controls & contrast:** `>= 44px` tap targets (`48px` primary call controls), disabled buttons at `opacity-65` for legible disabled states, status badges always pair **icon/text + colour**, never colour alone.
- **Milestone icon rule:** Earned milestones use sage `Award` pills; unearned milestones use hollow dashed `Circle` pills with muted border/text so they never look completed.
- **End-user copy rule:** Friendly family language throughout — avoid internal model/protocol jargon (`Fact`/`How-to` instead of `semantic`/`procedural`, `Voice Chains` instead of `Conversation Relay`/`Pass the Conversation`, `AI-generated voice` instead of `Bulbul v4 Flash`, `In-app audio & video calls` instead of `WebRTC`). Zero guilt-based copy or fabricated states.

---

## 2. Navigation Architecture
- **Desktop Sidebar (`>= 1024px`, `248px`, `DesktopSidebar.tsx`):**
  - Brand logo + `Record a message` CTA
  - **10 main links** (inside scrollable `min-h-0 flex-1 overflow-y-auto` region so compact `1024×768` viewports never clip the footer): `Home`, `Connect`, `Voice Chains`, `Ask BaatLoop`, `Family Memories`, `Family Quests`, `Three Generations`, `Conversations`, `Family Circle`, `Family Library`
  - Footer: `Help / About`, `Settings`, profile card (`Sonu` / active circle)
- **Top Bar (`TopBar.tsx`):**
  - Desktop: active route title, `DemoBadge` (when in demo mode), `CircleSwitcher`, Notifications, `UserMenu`.
  - Mobile & Tablet (`< 1024px`): **`Menu` hamburger button** opening a dark slide-over drawer (`Sheet`) containing a high-contrast dark-styled `CircleSwitcher` (`bg-sidebar-accent` + light text), `Record a message`, all **10** nav links, `Help / About`, and `Settings`.
- **Mobile Bottom Nav (`< 1024px`, `MobileBottomNav.tsx`):** 5 quick tabs — `Home`, `Connect`, `Chains`, `Quests`, `Memories`.

---

## 3. Screen Specifications

### Landing Page (`/`, `src/routes/index.tsx`)
- `overflow-x-clip` wrapper prevents decorative preview offsets from overflowing narrow phones.
- **Header:** Logo + `Features`, `How it works`, `Sign in`, `Start a family circle`.
- **Hero:** Eyebrow (*"Live calls · AI nudges · Voice chains · Family memories"*), H1 (*"Discover a reason to connect. Keep every story alive."*), matching arrow CTAs (`Start a family circle →`, `See how it works`).
- **HeroPreview:** Kannada→English voice message card (waveform, transcript, translation, *"original voice always kept"*) paired with a 3-tile loop strip (**AI Nudge** · **Call or Chain** · **Saved Memory**).
- **Features (`#features`):** *"Built to call family more"* — **6 balanced cards** in `sm:grid-cols-2 lg:grid-cols-3`:
  1. *In-App Family Calls & Companion*
  2. *AI Nudges & Ask Grandma*
  3. *Voice Message Chains*
  4. *Family Memories & Ask BaatLoop*
  5. *Call Challenges & Connection Score*
  6. *Three Generations*
- **How the loop works (`#how-it-works`):** 3 steps — *1. Discover a reason*, *2. Connect live or asynchronously*, *3. Preserve & keep going*.
- **Privacy banner (`#privacy`):** Explicitly states no automated phone calls, no voice cloning, no automatic call listening/recording, single-message forwarding privacy, approval-gated memories, and original voices preserved.

### Home (`/app/home`)
- Circle header with quick buttons (`Start a family call`, `Voice Chains`, `Ask BaatLoop`).
- **Today's conversation nudge:** Memory-grounded prompt, reason, primary action row (`Start a call`, `Send voice message`, `View memory`) separated from subtle ghost controls (`Remind later`, `Save`/`Saved`, `Dismiss`).
- **Ask Grandma · Learn something new:** Weekly elder-learning question with stacked mobile header actions (`Skip`, `New question`), call/voice/complete controls, and inline completion form proposing a pending memory.
- **Ask BaatLoop** quick input (short mobile-friendly placeholder), **Today's conversation** prompt card, **Conversations to continue**.
- Right rail: **Connection Score** (`score / 100` kept on 1 line, singular/plural `"1 call"` grammar), **Family connection**, **Family Memories**, **Family Quests**, **Three Generations**, **7-Day Reconnect Challenge**, **Invite someone**, **Weekly recap**.

### Connect (`/app/connect`)
- Quick-start actions: `Audio call`, `Video call`, `Group call`.
- Honest amber setup banner **only** when LiveKit credentials are unset (`capabilities.configured === false`); automatically hidden when LiveKit Cloud is connected.
- Live Media Stage (`livekit-client` `Room`), incoming call banner, **Active & scheduled calls**, **AI Call Companion** panel (collapsible *Before / During / After*, sage badge *"Not listening to call audio"*), **Call history** (crisp `ended`/`cancelled` status pills + post-call note editor).
- **Keep the loop going** sits under `Call history` to balance the 2-column desktop layout.
- Right rail: **Family Connection Score** (`score / 100`, 3×2 aligned metric grid with 1-line `Voice chains` label, 5 breakdown bars, explanation text, 6 earned/unearned milestone pills).

### Voice Chains (`/app/chains`)
- Chain selector (defaults past empty quest placeholders), `Summarize chain` button, outlined `Full thread` button.
- Connected vertical timeline (`↓` connectors) with sender avatar, audio player, transcript, translation, forward note, and **Forward with question** dialog displaying the single-message privacy guarantee.
- Inline voice/text reply composer at the bottom.

### Ask BaatLoop (`/app/ask`)
- Desktop `272px` sticky chat history sidebar (`line-clamp-2` titles, reuse empty sessions); mobile `History` sheet.
- Wrapping header subtitle, language & document scope selectors.
- Chat column uses flex rows (`justify-end` for user bubbles hugging text up to `75%`, `w-full max-w-full` for assistant cards) so header card, user bubbles, assistant cards, and bottom composer share the exact same right edge with `pb-4` breathing space above the sticky composer.
- Grounded citations, persisted `approved`/`dismissed` action preview cards, and accessible mobile send button (`aria-label="Send question"`).

### Family Memories (`/app/memories`)
- Multilingual search bar (`"Search memories in any language…"`), `Approved` / `Pending review` / `All` tabs, category dropdown.
- Friendly badges (`Recipes`/`Traditions`/`Stories`, `Story`/`Fact`/`How-to`, visibility pill, `Needs approval`, `Outdated`), detail modal with edit/revision history/approve/reject/delete.

### Family Quests (`/app/quests`)
- Collective family stats strip (`Family points`, `Weekly streak`, `Quests completed`, classic `7-Day Challenge` link).
- **Family Call Challenges** card with 6 presets in equal-height flex cards (`mt-auto` aligns `Start challenge` buttons cleanly across tablet 2×3 rows) + 6-item milestone strip.
- Type chips + responsive full-width mobile category select; quest cards pin `+{pts} pts` top-right and show `Verified call` / `Verified voice` / `Self-reported` pills.

### Settings (`/app/settings`)
- Profile, Language, Voice & playback, Privacy & consent (updated copy clarifying BaatLoop never places automated phone calls, clones voices, or listens/records live calls automatically), Notifications (`Include my activity in Family Connection Score` toggle + concise `Conversation nudges` select labels: `Daily — one gentle idea`, `Weekly — once a week`, `Off — nudges paused`), and optional WhatsApp chatbot card.

---

## 4. Route Inventory (`src/routes/`)
| Route | Access | Purpose |
|---|---|---|
| `/` | Public | BaatLoop v5.0 landing page |
| `/auth` | Public | Sign in / Sign up |
| `/invite/$token` | Public | Circle invite preview & acceptance |
| `/onboarding` | Signed-in (`ssr: false`) | Create/join first family circle |
| `/app/home` | Signed-in | Daily hub: nudges, Ask Grandma, score, Ask bar, conversations |
| `/app/connect` | Signed-in | LiveKit calls, scheduling, AI Companion, Connection Score |
| `/app/chains` | Signed-in | Voice Chains timeline, forwarding & summary |
| `/app/ask` | Signed-in | Ask BaatLoop grounded RAG chatbot |
| `/app/memories` | Signed-in | Family Memories library & approval workflow |
| `/app/quests` | Signed-in | Family Quests & 6 Call Challenge presets |
| `/app/three-generations` | Signed-in | Perspective Map & AI-narrated Family Roundtable |
| `/app/conversations` & `/$id` | Signed-in | Conversations list & full message thread |
| `/app/record` | Signed-in | Standalone voice message recorder |
| `/app/family` | Signed-in | Circle members, language & invite management |
| `/app/challenge` | Signed-in | Classic 7-Day Reconnect Challenge |
| `/app/library` | Signed-in | Uploaded family documents & Q&A launch |
| `/app/settings` | Signed-in | Profile, language, playback, privacy, nudges, WhatsApp |
| `/app/admin` | Circle admin | Circle roles, invites & challenge settings |
| `/dev/model-lab` | Signed-in (`noindex`) | Sarvam model comparison lab |
| `/app/calls/$callId` | Signed-in (legacy) | Legacy optional PSTN call status view |
