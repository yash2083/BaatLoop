# BaatLoop — Frontend Design Specification

**Version:** 3.0  
**Last updated:** 28 December 2026  
**Tagline:** *Make Every Conversation Count.*  
**Companion documents:** `prd.md`, `buildplan.md`

---

## 1. Visual Language (Preserve Existing Warm Design System)
- **Palette:** Warm ivory paper `#FAF8F4`, deep ink `#25343A`, muted ink `#52636A`, terracotta primary `#BF7358`, sage positive `#819786` / `#E7EEE8`, warm ochre highlight `#D4AE69` / `#F7EFDD`, subtle border `#E7E2D9`.
- **Typography:** Inter / Geist Sans UI + Manrope display headings + Noto Sans fallback for Indian scripts; tabular numerals for durations, dates and collective counts.
- **Shape:** 14–18px card radius, 10–12px buttons, pill chips for filters/categories/badges, restrained shadows, zero purple AI gradients or dense admin dashboards.
- **Accessibility:** `>= 44px` tap targets (`48px` primary mobile), keyboard focus rings, `prefers-reduced-motion`, colour never sole status indicator, zero autoplay audio, clear separation between **Original**, **Transcript**, **Translation**, and **AI-generated**.

---

## 2. Navigation Architecture
- **Desktop Sidebar (`248px`):**
  1. Logo + prominent **Record a message** CTA
  2. `Home` (`/app/home`)
  3. `Conversations` (`/app/conversations`)
  4. `Family Quests` (`/app/quests`)
  5. `Three Generations` (`/app/three-generations`)
  6. `Family Circle` (`/app/family`)
  7. `Family Library` (`/app/library`)
  - Bottom: `Help / About`, `Settings` (`/app/settings`), Profile mini-card.
- **Mobile Bottom Nav (5 items, thumb-friendly, zero overflow at 360px):**
  - `Home`, `Chats`, `Quests`, `Generations`, `Family` (with prominent accessible **Record a message** CTA on Home, Chats, and detail views).

---

## 3. Core Screen Specifications

### 3.1 Landing (`/`)
- Headline: **Make Every Conversation Count.**
- Supporting copy highlighting the three pillars (**Conversation Relay**, **Family Quests**, **Three Generations**) across Indian languages.
- Clean visual relay preview + privacy note + **Start a family circle** & **Sign in** CTAs.

### 3.2 Home Dashboard (`/app/home`)
Answers: *"What is happening in my family, and how can I participate?"*
- Greeting (from `profile.displayName`), active circle card, prominent **Record a message** button.
- **Suggested next interaction** card bridging the 3 pillars (active Quest → Relay → Three Generations).
- **Conversations to continue** (recent / unanswered threads with language & participant badges).
- **Active Family Quests** preview card (points/streak/next step, link to `/app/quests`).
- **Three Generations** featured card (response progress / View Perspective Map, link to `/app/three-generations`).
- **Weekly family participation summary** (collective counts + optional AI weekly recap bullet list).

### 3.3 Conversations (`/app/conversations` & `/app/conversations/:id`)
- Filters: `All`, `Unanswered`, `Involving me`, `Grandparents`, `Recent`.
- Cards show title, participant avatars (fallback initial if solo), last message snippet, time, language tags, unread count, quest/activity link badge.
- Thread view:
  - Preserved original audio + transcript disclosure + translated text + on-demand **Translate** (Accurate / Code-mix) + **Listen in [language]** (Bulbul v4 Flash) + flag translation + message reactions (`❤️`, `😊`, `🙏`, `👍`).
  - **AI follow-up questions** bar (`sarvam-105b` + `sarvam-prism`) — tap to edit in composer or dismiss.
  - **Pass the Conversation** banner/dialog — AI suggests an existing circle member to invite; **user explicitly approves** before adding to the thread.
  - **Start Three Generations from this chat** button in thread header/actions.
  - System milestone cards when a quest links, a member joins, or a Roundtable links.

### 3.4 Family Quests (`/app/quests`)
- Warm editorial layout (not childish gamification!).
- Top collective summary bar: **Family Points**, **Weekly Streak** (non-punitive), **Completed Quests**, and unlocked **Family Badges**.
- Tabs: `Active`, `Recommended`, `Completed`, `7-Day Reconnect` (links to existing `/app/challenge`).
- Filters: `Daily`, `Weekly`, `Group`, `Individual` + 6 categories (`Childhood Stories`, `Family Traditions`, `Daily Connection`, `Generational Learning`, `Family Trivia`, `Creativity & Activities`).
- Actions: **Generate AI Quest** (`sarvam-105b` + `sarvam-prism`), **Create custom quest**, open Quest detail modal/drawer to **Join**, read instructions, submit **Text** or **Voice** response (with `saaras:v4` transcription), mark completed when conditions met, or **Continue in Conversation Relay**.

### 3.5 Three Generations (`/app/three-generations`)
Signature hackathon showcase — *"One Question. Three Perspectives."*
- Featured question hero card + **Start new activity** dialog (pick from 10 categories / presets or write a custom question, choose participants, allow partial comparison toggle).
- Activity detail view:
  - Participant progress chips (responded / waiting) with optional user-provided generation labels.
  - Independent answer composer: **Record voice** or **Write answer** (shown in viewer's preferred language).
  - **Family Perspective Map**: stacked cards on mobile, responsive multi-column side-by-side grid on desktop! Each card displays **Original audio**, **Original transcript**, **Translated text**, and generation label clearly. Beneath: grounded **Shared Themes** (sage), **Different Perspectives** (ochre), **Highlights**, and **AI Collective Summary**.
  - **Family Roundtable** player card: **Create Family Roundtable** button → shows clearly labelled **AI Narrator** script + Bulbul v4 Flash `AudioPlayer` (or honest text-only badge if language isn't supported by Bulbul), **never impersonating family members**.
  - Cross-feature actions: **Generate next Family Quest** & **Continue in Conversation Relay**.

### 3.6 Family Circle (`/app/family`)
- Circle header, member count, **Invite family** CTA.
- Member cards: avatar, name, role badge, relationship, **optional user-provided generation label** (Grandparent / Parent / Young adult / Child / Other), preferred language, last active, and **Send Voice Message** button (telephony `Call Now` removed).
- Pending invitations & quick link to circle admin settings.

### 3.7 Family Library (`/app/library`)
- Keep Document AI upload/parse/review/delete intact.
- Add **Turn into…** actions on reviewed documents: **Conversation Starter**, **Family Quest**, and **Three Generations Question**.
