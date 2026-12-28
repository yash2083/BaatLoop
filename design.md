# BaatLoop — Frontend Design Specification

**Version:** 5.0  
**Last updated:** 28 December 2026  
**Tagline:** *Give families more reasons — and easier ways — to stay close.*

---

## 1. Visual Language
Preserves BaatLoop's warm editorial palette (`#FAF8F4` paper, `#25343A` ink, `#BF7358` terracotta, `#819786` / `#E7EEE8` sage, `#D4AE69` / `#F7EFDD` ochre, `#E7E2D9` borders), Manrope display + Inter/Noto Sans UI, `>= 44px` tap targets (`48px` primary call controls for elderly usability), zero guilt-based dark patterns, zero fabricated states.

## 2. Navigation
- **Desktop Sidebar:** `Home`, `Connect`, `Voice Chains`, `Ask BaatLoop`, `Family Memories`, `Family Quests`, `Three Generations`, `Family Circle`, `Family Library`, plus `Record a message` CTA and `Settings`.
- **Mobile Bottom Nav (5 items):** `Home`, `Connect`, `Chains`, `Quests`, `Memories`.

## 3. New & Upgraded Screen Specs
- **Home (`/app/home`):** Quickly answers *who to connect with, why, what to talk about, call/voice now, and this week's family activity*. Prominent cards: *Today's conversation nudge* (with reason + memory citation + Call / Voice / Snooze / Dismiss), *Ask Grandma* weekly card, *Family Connection Score (0–100)*, *Ask BaatLoop* quick input, *Conversations*, *Family Quests*, *Three Generations*.
- **Connect (`/app/connect`):** LiveKit WebRTC call center — Start 1:1 Audio / Video / Group Call, Schedule a Call, Incoming call card (Accept / Decline), Live Room View (camera/mic/end controls, participant grid, collapsible non-obstructing **AI Call Companion** panel), honest setup banner when LiveKit credentials are unset, Post-Call sheet (Save memory proposal, add note, schedule next call), Call History, and transparent **Family Connection Score** breakdown.
- **Voice Chains (`/app/chains`):** Visual chronological timeline linking sender avatars, audio players, transcripts, translations, reply connectors (`↓`), **Forward with question** dialog, chain summary + optional *Start a group call* button.
- **Family Quests (`/app/quests`):** Unified view showing classic quests + **Family Call Challenges** presets, shared progress bar, transparent verification pills (`Verified call`, `Verified voice`, `Self-reported`), and collective family milestones.
