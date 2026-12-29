# BaatLoop — 15-Minute Demo Script (Sarvam Year-End Hackathon)

> **Project Title:** **BaatLoop** — *Discover a reason to connect. Keep every story alive.*  
> **Track:** **Resolution 06 — Call Family More**  
> **Team:** **Team Heisenbug**  
> **Members:** **Yash Gautam** & **Atul Kumar Mishra** *(Final-Year Computer Science & Engineering, RV College of Engineering, Bengaluru)*  
> **Live App:** https://baatloop.vercel.app  
> **Backend API Health:** https://baatloop-api.onrender.com/health  
> **GitHub Repository:** https://github.com/yash2083/BaatLoop  
> **Demo Audio Sample (`bulbul:v4-flash`):** https://baatloop.vercel.app/demo-audio/baatloop-bulbul-sample.wav  
> **Primary Demo Account:** `judge@baatloop.app` *(password shared privately in the submission form — never commit passwords to Git)* · Circle: **`Sharma Demo Family`**  
> **Optional 2nd Account (for live 2-device WebRTC call):** `nani.demo@baatloop.app` *(Nani, Hindi)*

---

## 1. Evaluation Rubric Alignment

Per the Sarvam Year-End Hackathon guidelines, **90%** of final scoring comes from manual judge review (and **10%** from leaderboard consistency). Every section below is timed to hit the five core judging dimensions:

| Rubric Pillar | How BaatLoop Addresses It | Primary Demo Segments |
|---|---|---|
| **Track Relevance & Impact (*Resolution 06 — Call Family More*)** | Solves *why* and *how* busy, multilingual Indian families stay close: gentle memory-grounded nudges → live WebRTC calls → voice chains → preserved memories → next reason to connect. No guilt streaks, no generic "Call your mom" reminders. | Segments 0, 1, 2, 5, 8 |
| **Depth of Sarvam AI Integration** | Uses **9 distinct Sarvam/Token Factory models** strictly server-side: `saaras:v4`, `mayura:v1`, `sarvam-translate:v1`, `bulbul:v4-flash`, `dictate-v1-2026-11-05`, `sarvam-105b` / `sarvam-105b-conversations`, `sarvam-prism`, `embeddinggemma-2` (768-dim), and `sarvam-vision-v1` (Document AI). | Segments 3, 4, 5, 6, 7 |
| **Technical Execution & Reliability** | Live deployed full-stack app (TanStack Start + React 19 on Vercel, FastAPI on Render, Supabase Postgres + `pgvector` + RLS migration `0008`, LiveKit Cloud SFU). Idempotent pipelines, credit guardrails, rate limits, `59/59` pytest, `16/16` Vitest. | Segments 2, 4, 7 |
| **UI/UX, Accessibility & Mobile Readiness** | Designed for grandparents and grandchildren alike: warm low-glare palette, 40px+ touch targets, Indic typography (`Noto Sans` for Devanagari, Kannada, Telugu, Bengali), voice-first input, desktop sidebar + mobile drawer, Lighthouse A11y **100**. | Segments 1, 3, 5 |
| **Privacy, Responsibility & Submission Completeness** | Original recordings always preserved alongside translations; no voice cloning; no silent call recording; explicit memory approval gate; strict `Private` vs `Circle` RLS; honest public docs & verified links. | Segments 2, 4, 7, 8 |

---

## 2. Pre-Recording Checklist (2 Minutes Before Recording)

- [ ] Open `https://baatloop-api.onrender.com/health` in a tab ~60 seconds early to wake up the Render free-tier container (`status: "ok"`, `sarvamConfigured: true`).
- [ ] Sign into `https://baatloop.vercel.app/auth?mode=login` as **`judge@baatloop.app`** (`Aarav Sharma`, **`Sharma Demo Family`**). Leave the browser at `100%` zoom, `1440×900` (or `1280×720` crisp 1080p capture).
- [ ] *(Optional for live 2-device call moment in Segment 2)* Have a phone or incognito window logged in as **`nani.demo@baatloop.app`**, muted initially to prevent echo.
- [ ] Turn system notifications off (Do Not Disturb). Keep speakers audible so **Bua's Kannada clip**, **Dadu's Bengali clip**, and the **55-second Family Roundtable** play clearly into the recording.
- [ ] Know the 2 minor quirks so you don't stumble on camera:
  1. On `/app/chains`, `Bua's Rainy-Day Coffee Question` currently shows its Bengali translation first (original Kannada transcript + audio are right there).
  2. On `/app/library`, `Sharma_Family_Monsoon_Booklet.txt` displays `Needs your review` awaiting optional event-date fields, even though its text is already indexed and cited inside Ask BaatLoop.
- [ ] If you submit an answer on the open `Technology` Three Generations prompt or approve a pending memory live, remember to note it (or leave `Draft: Mango Pickle` untouched so judges can still test approval!).

---

## 3. Master Time Allocation (Exact Total: 15:00)

| Time | Duration | Section | Lead Speaker | Sarvam Tech Highlighted |
|---|---|---|---|---|
| `00:00 – 01:15` | `1:15` | 0. Hook, Team Heisenbug & Product Thesis | Yash + Atul | Overview of 9-model Sarvam ecosystem |
| `01:15 – 02:30` | `1:15` | 1. Home Hub, Family Circle & Zero-Guilt Loop | Yash | `sarvam-105b-conversations` (Nudges & Ask Grandma) |
| `02:30 – 04:30` | `2:00` | **2. [CORE] In-App Calls (LiveKit) & AI Call Companion** | Atul | `sarvam-105b-conversations` (memory-grounded starters) |
| `04:30 – 06:45` | `2:15` | **3. [CORE] Multilingual Voice Relay & Voice Chains** | Yash | `saaras:v4`, `sarvam-translate:v1`, `mayura:v1`, `bulbul:v4-flash`, `dictate-v1-2026-11-05`, `sarvam-prism` |
| `06:45 – 09:15` | `2:30` | **4. [CORE] Family Memory Engine & Ask BaatLoop (RAG)** | Atul | `embeddinggemma-2` (768-dim), `sarvam-105b-conversations` tool calling, `sarvam-translate:v1` |
| `09:15 – 11:15` | `2:00` | **5. [CORE] Three Generations & Family Roundtable** | Yash | `sarvam-105b-conversations`, `sarvam-translate:v1`, `bulbul:v4-flash` (chunked WAV stitching) |
| `11:15 – 12:30` | `1:15` | 6. Family Library (Document AI) & Call Challenges | Atul | `sarvam-vision-v1` (Document AI), `sarvam-prism` |
| `12:30 – 13:50` | `1:20` | 7. Architecture, RLS Security, Testing & Extensions | Atul + Yash | Full backend Sarvam adapter stack + Twilio/WhatsApp & Samvaad PSTN adapters |
| `13:50 – 15:00` | `1:10` | 8. Privacy Principles, Mobile View & Closing | Yash + Atul | Responsible Indic AI recap |

*(Notice: **8 minutes 45 seconds** — nearly **60%** of the demo — is dedicated to the 4 flagship features: **Calling + AI Companion**, **Multilingual Voice + Chains**, **RAG Memory Engine + Ask BaatLoop**, and **Three Generations + Roundtable**.)*

---

## 4. Full 15-Minute Demo Script

### Segment 0 — Opening Hook, Team & Track (`00:00 – 01:15` · `1:15`)
**Speakers:** Yash (`00:00–00:45`), Atul (`00:45–01:15`)  
**Rubric Focus:** Track Relevance (*Resolution 06*), Problem Clarity  
**Sarvam Tech:** Full-stack overview (Speech, Translation, Reasoning, Embeddings, Document AI)

**Spoken Script:**
> **Yash:** "Namaste everyone! We are **Team Heisenbug** — **Yash Gautam** and **Atul Kumar Mishra**, final-year Computer Science students from **RV College of Engineering, Bengaluru**. For the Sarvam Year-End Hackathon under **Resolution 06: Call Family More**, we built **BaatLoop** — *Discover a reason to connect. Keep every story alive.*"
>
> **Yash:** "Every Indian family has the same quiet problem: we *want* to call our grandparents and parents more often, yet life gets busy, we live in different cities, we speak different languages across generations, and half the time we call and just say, *'Khaana khaaya? Sab theek hai?'* Meanwhile, family recipes, childhood stories, and traditions disappear across scattered chats and unsearchable voice notes."
>
> **Atul:** "BaatLoop is **not** another messaging app, and it is **not** a generic chatbot. It is a continuous, multilingual connection loop powered by **9 Sarvam AI models**: *Discover a reason to connect → jump into a live call or multilingual voice chain → preserve the stories you approve into a searchable family memory → and let those memories spark your very next conversation.*"

**Actions on Screen:**
- Start on the public landing page **`https://baatloop.vercel.app`** (show hero with Kannada `Noto Sans Kannada` preview card, scroll briefly past the 6 feature cards and *"How the loop works"* 3-step strip + Privacy banner).
- Click **`Open BaatLoop`** (or switch tab directly to `/app/home` already signed in as **`Aarav Sharma`**, **`Sharma Demo Family`**).

---

### Segment 1 — Home Hub, Family Circle & Zero-Guilt Connection (`01:15 – 02:30` · `1:15`)
**Speaker:** Yash  
**Rubric Focus:** Track Relevance, UX/Accessibility, Zero-Guilt Engagement  
**Sarvam Tech:** `sarvam-105b-conversations` (AI Conversation Nudges & Ask Grandma weekly learning question)

**Spoken Script:**
> **Yash:** "We're signed into our seeded demo circle, **`Sharma Demo Family`**, as **Aarav Sharma**. First, let's glance at `/app/family` — we have **6 family members spanning 4 generations and 4 Indian languages**: Aarav and his sister Riya in **English**, Nani and Maa in **Hindi**, Dadu in **Bengali**, and Bua in **Kannada**. Notice the clean Unicode avatars, warm colors, and large readable controls designed so grandparents never feel overwhelmed."
>
> **Yash:** "Now back on **`Home`**, instead of sending guilt-tripping notifications like *'You haven't called in 5 days'*, BaatLoop uses **`sarvam-105b-conversations`** grounded in *only* approved memories to surface a gentle **AI Conversation Nudge** — right now, inspired by our Diwali terrace memory, with one-tap actions to **Start a call**, **Send a voice message**, **View the memory**, **Remind later**, or ask for **Another idea**."
>
> **Yash:** "Right beside it sits **Ask Grandma** — a weekly learning prompt to pick an elder's brain before stories fade — our **7-Day Reconnect Challenge** (currently **1 of 7 days done**), and our transparent **Family Connection Score: `57 / 100`**. Crucially, the score measures **participation breadth, voice notes, activities, approved memories, and completed call *count*** — **never** raw call duration. A heartfelt two-minute hello counts just as much as an hour-long call."

**Actions on Screen:**
- Click **`Family Circle`** (`/app/family`) → pause 5 seconds over the 6 members (`Aarav Sharma`, `Nani`, `Maa`, `Dadu`, `Bua`, `Riya`) showing `English`, `Hindi — हिन्दी`, `Bengali — বাংলা`, `Kannada — ಕನ್ನಡ` and generation badges.
- Click **`Home`** (`/app/home`).
- Point cursor sequentially at:
  1. **Next family call** card (`Filter Coffee Chat with Bua`)
  2. **AI Conversation Nudge** card (`Diwali Rangoli Evening on the Terrace`) — hover buttons without dismissing
  3. **Ask Grandma** weekly learning question
  4. **7-Day Reconnect Challenge** (`1 of 7 days done`, `Day 2: today`)
  5. **Family Connection Score** (`57 / 100`)
  6. **Conversations to continue** (4 threads visible)

---

### Segment 2 — [CORE] In-App Family Calling & AI Call Companion (`02:30 – 04:30` · `2:00`)
**Speaker:** Atul  
**Rubric Focus:** Track Relevance (*Call Family More*), Technical Execution, Privacy  
**Sarvam Tech:** `sarvam-105b-conversations` (AI Call Companion starters from approved memories & active quests)

**Spoken Script:**
> **Atul:** "Since our track is literally *Call Family More*, calling is a first-class feature right inside **`Connect`**. These are real **WebRTC internet audio and video calls** powered by **LiveKit Cloud SFU** — supporting 1:1 audio, 1:1 video, and multi-member group calls, with **zero PSTN telephony required** and zero client-exposed secrets. Our FastAPI backend authorizes circle membership and mints short-lived HS256 room tokens exclusively server-side."
>
> **Atul:** "Here you can see two upcoming scheduled calls: **`Filter Coffee Chat with Bua`** tomorrow at 7:00 pm, and a 6-member **`Sunday Family Video Catch-Up`** on 3 January. We also see the transparent **`57 / 100` score breakdown** right next to it — `25/25` member breadth, `12/20` voice notes, `5/15` quests, `15/15` memories, and honestly **`0/25` completed calls** until a real live call completes with at least two participants."
>
> **Atul:** "What makes BaatLoop calling truly different from WhatsApp or Zoom is our optional **AI Call Companion** — *before, during, and after* a call. When I click **AI Companion** on the scheduled call, **`sarvam-105b-conversations`** pulls grounded conversation starters from our approved family memories and active quests — so you never run out of meaningful things to ask. And privacy is non-negotiable: **the Call Companion never listens to, transcribes, or records call audio automatically.** Post-call notes only propose *pending* memories for human review."
>
> *(Optional 20s live beat if 2nd phone is ready:)* "Quickly showing live connectivity — when Aarav starts a call, Nani receives a real-time incoming call banner with **Join / Decline**, video tiles, mute, camera toggle, and persistent active-call bar across tabs."

**Actions on Screen:**
- Click **`Connect`** (`/app/connect`).
- Highlight top action buttons (**`Audio call`**, **`Video call`**, **`Group call`**, **`Schedule`**) — note live capabilities configured (no missing-env warning).
- Scroll to **`Active & scheduled calls`** showing **`Filter Coffee Chat with Bua`** and **`Sunday Family Video Catch-Up`**.
- Click **`AI Companion`** on `Filter Coffee Chat with Bua` → show the memory-grounded starters panel (read 1 starter aloud), close dialog cleanly.
- Briefly hover the **`Family Connection Score`** breakdown bars (`Participating members 25/25`, `Voice messages 12/20`, `Quests & Ask Grandma 5/15`, `Approved memories 15/15`, `Completed calls 0/25`).
- *(Optional)* If using the second phone (`nani.demo@baatloop.app`), start a quick 10-second `Audio call` with Nani, show ringing → accept → mute/unmute → end (skip if solo recording to avoid echo).

---

### Segment 3 — [CORE] Multilingual Voice Conversations & Voice Chains (`04:30 – 06:45` · `2:15`)
**Speaker:** Yash  
**Rubric Focus:** Sarvam AI Depth (Speech & Translation showcase!), Accessibility, Innovation  
**Sarvam Tech:** **`saaras:v4`** (STT + language detection), **`sarvam-translate:v1`** & **`mayura:v1`** (translation routing), **`bulbul:v4-flash`** (TTS translated voice playback), **`dictate-v1-2026-11-05`** (voice composition), **`sarvam-prism`** (bounded follow-up / pass selection)

**Spoken Script:**
> **Yash:** "What happens when a grandmother speaks Kannada, a grandfather speaks Bengali, and the grandkids prefer English? That's where **Sarvam's Indic speech stack** shines inside **`Conversations`**."
>
> **Yash:** "Opening **`Bengaluru Filter Coffee & Monsoon Letters`**, here are two real voice messages synthesized via **`bulbul:v4-flash`** and uploaded through our live pipeline — **`saaras:v4`** transcribes and detects the spoken language, our smart translator routes between **`sarvam-translate:v1`** (for accurate, hallucination-free Indic-to-English across 22 languages) and **`mayura:v1`** (for code-mixed conversational replies), and **`bulbul:v4-flash`** generates playable translated audio variants — **while always preserving the original voice recording and transcript.** Never cloning, never replacing a loved one's real voice."
>
> **Yash:** "Let's listen to Bua in **Kannada** — *(play 5s clip)* — and Dadu in **Bengali** — *(play 5s clip)* — with instant English transcripts and **`Listen in English`** right underneath. When composing a reply, users can also tap voice dictation powered by **`dictate-v1-2026-11-05`** — super helpful for elders who dislike typing on phones."
>
> **Yash:** "And below any message, **`sarvam-105b-conversations`** + **`sarvam-prism`** suggest thoughtful, non-repetitive follow-ups and *"Pass the Conversation"* ideas. That leads directly to **`Voice Chains`** (`/app/chains`) — our *Pass the Conversation* timeline. Here's **`Bua's Rainy-Day Coffee Question`**: Aarav forwarded **only that single voice note** from Bua to Maa with a personal question — *'Maa, do you remember Bua's exact 80:20 chicory filter coffee ratio?'* Crucially, our backend enforces strict privacy: **forwarding copies only the selected message and never leaks unrelated sibling messages.** And **`Riya's School Project: Old Family Photos`** shows English, Bengali, and Hindi contributions stitched into one chronological story chain with AI summaries."

**Actions on Screen:**
- Click **`Conversations`** (`/app/conversations`) → show all 4 threads.
- Open **`Bengaluru Filter Coffee & Monsoon Letters`**.
- **Press Play on Bua's Kannada voice note (`0:05`)** → pause or let finish → click **`View transcript`** briefly so Kannada script + English translation show side by side.
- **Press Play on Dadu's Bengali voice note (`0:05`)** → point out `Listen in English` button (don't regenerate unless needed).
- Hover the composer mic/dictate control and `RelayAssistBar` (AI follow-up / pass suggestion area).
- Click **`Voice Chains`** (`/app/chains`) → show **`Riya's School Project: Old Family Photos`** (English→Bengali, Bengali→English, Hindi→English), then switch to **`Bua's Rainy-Day Coffee Question`** → point out **`Forwarded link`**, `To Maa`, Aarav's question quote, and the `0:05` playable forwarded audio (`forwarded.wav`). *(If mentioning translations on the forwarded link, note briefly: "Here you see Bua's original Kannada transcript and audio right alongside the cross-lingual translation.")*

---

### Segment 4 — [CORE] Family Memory Engine & Ask BaatLoop (Cross-Lingual RAG) (`06:45 – 09:15` · `2:30`)
**Speaker:** Atul  
**Rubric Focus:** Sarvam AI Depth (`embeddinggemma-2` + Tool Calling), Grounding & Honesty, Security/RLS  
**Sarvam Tech:** **`embeddinggemma-2`** (768-dim task-prefixed embeddings), **`sarvam-105b-conversations`** (structured extraction + grounded RAG + native tool calling), **`sarvam-translate:v1`** (cross-lingual retrieval normalization)

**Spoken Script:**
> **Atul:** "Now let's look at the intelligence core of BaatLoop: the **Family Memory Engine** and **Ask BaatLoop**. First, inside **`Family Memories`** (`/app/memories`), every story is structured into episodic, semantic, or procedural memories — **never** dumped blindly from chat logs."
>
> **Atul:** "Look at the diversity here: **7 Approved memories** across **Hindi** (*Nani's Litti Chokha Recipe*), **Bengali** (*Dadu's 1978 Darjeeling Train Ride*), **Kannada** (*Bua's Bengaluru Brass Davara Filter Coffee*), and **English** (*Chhath Puja*, *Papa's Bajaj Chetak*, *Diwali Rangoli*). Notice the **`Private`** badge on **`Surprise Plan for Nani's 75th Birthday`** — enforced at the Postgres RLS layer so even family circle admins cannot see another member's private memory! And under **`Pending review (2)`**, you see drafts awaiting human approval — **no AI guess ever enters permanent family memory without explicit user approval.**"
>
> **Atul:** "Now let's jump to **`Ask BaatLoop`** (`/app/ask`). We didn't stuff the entire family history into an LLM context window. We built a genuine **hybrid RAG pipeline** inside PostgreSQL: **768-dimensional `embeddinggemma-2` vectors** (with proper `title: none | text:` document prefixes and `task: search result | query:` query prefixes) combined with **PostgreSQL full-text search**, filtered by **family circle, approval status, and user permissions *before* retrieval**."
>
> **Atul:** "Look at **`Dadu & Bua's heritage stories`** — we asked in **English**: *'Where did Dadu travel in 1978 and how does Bua brew her filter coffee?'* It seamlessly retrieved and synthesized across **four sources in three languages + an uploaded booklet**: Dadu's **Bengali** train story, Bua's **Kannada** coffee recipe, Aarav's own private birthday note (properly visible only to him), and **`Sharma_Family_Monsoon_Booklet.txt p.1`**! Every claim is grounded with clickable source cards — and if nothing exists in memory, BaatLoop **honestly says so** instead of hallucinating family history."
>
> **Atul:** "Let's ask one quick live follow-up right now to show real-time Sarvam execution: *'What are the ingredients in Nani's litti chokha and when do we celebrate Chhath Puja?'* — notice it responds cleanly in seconds with clickable source citations, and via **`sarvam-105b-conversations` tool calling**, users can even ask Ask BaatLoop to draft a new Family Quest or save a memory right from chat, always with human confirm/dismiss cards."

**Actions on Screen:**
- Click **`Family Memories`** (`/app/memories`).
- Scroll briefly past Approved memories highlighting Hindi (`लिट्टी चोखा`), Bengali (`১৯৭৮`), Kannada (`ಫಿಲ್ಟರ್ ಕಾಫಿ`), and the **`Private`** lock badge on `Surprise Plan for Nani's 75th Birthday`.
- Click **`Pending review (2)`** tab → show both drafts (`Draft: Dadu's Rainy-Day Shukto Notes`, `Draft: Mango Pickle Drying on the Terrace`) with Approve/Edit/Reject controls *(don't delete them)*.
- Click **`Ask BaatLoop`** (`/app/ask`).
- Click **`Nani's recipes & Chhath Puja`** briefly (3 citations), then click **`Dadu & Bua's heritage stories`** (4 cross-lingual citations — hover the `kn-IN`, `bn-IN`, `en-IN`, and `Sharma_Family_Monsoon_Booklet.txt p.1` source cards).
- **Live query:** Click the composer, type: **`What are the ingredients in Nani's litti chokha?`** → hit Send → wait ~2–4s for the live grounded Sarvam answer + citation cards!

---

### Segment 5 — [CORE] Three Generations & AI-Narrated Family Roundtable (`09:15 – 11:15` · `2:00`)
**Speaker:** Yash  
**Rubric Focus:** Emotional Impact (*Call Family More*), Innovation, Sarvam Voice Craft  
**Sarvam Tech:** **`sarvam-105b-conversations`** (perspective synthesis + roundtable script), **`sarvam-translate:v1`** (cross-lingual responses), **`bulbul:v4-flash`** (multi-chunk stitched WAV narration)

**Spoken Script:**
> **Yash:** "Our signature intergenerational experience is **`Three Generations`** — *One Question. Multiple Perspectives.*"
>
> **Yash:** "Open **`What does a perfect Sunday look like to you?`** — answered independently by **Nani in Hindi**, **Maa in Hindi**, and **Aarav in English**. **`sarvam-105b-conversations`** generates a respectful, grounded **Family Perspective Map**: shared themes (togetherness, warmth, slow mornings) and gentle differences — **never** stereotyping generations or inventing opinions nobody gave."
>
> **Yash:** "Even better — click into the **Family Roundtable**! Our backend generates a narrated script with a clearly identified AI host (never imitating or cloning any family member's voice), splits it into chunks under 500 characters, synthesizes them with **`bulbul:v4-flash`**, and stitches a single seamless WAV file. Let's listen to a quick clip of our **55-second Family Roundtable**! — *(play 10–12 seconds of `roundtable-en-IN.wav`)* — and right below it, the Roundtable even suggests a **next Family Quest**, closing our continuous product loop."
>
> **Yash:** "And right above sits a second activity still in progress: **`What technology surprised you the most growing up?`** — Nani already shared color TV & Ramayan in **Hindi**, Dadu shared direct phone calls in **Bengali**, Bua shared video calls in **Kannada**, and **Aarav's slot is open** so judges testing our account can jump in and submit their own perspective live!"

**Actions on Screen:**
- Click **`Three Generations`** (`/app/three-generations`).
- Open **`What does a perfect Sunday look like to you?`** (`3/3 answered · completed`).
- Show Nani, Maa, and Aarav's side-by-side cards, then scroll to **`Family Perspective Map`** (`SHARED THEMES` + `DIFFERENT PERSPECTIVES`).
- **Press Play on the `0:55` Family Roundtable audio player** (`roundtable-en-IN.wav`) — play ~10–12 seconds clearly, scroll briefly over the AI-narrator transcript and `Suggested next quest`.
- Scroll/click to **`What technology surprised you the most growing up?`** (`3/4 answered · collecting`) — show Hindi, Bengali, Kannada answers and point at **`Aarav Sharma · Young adult (waiting)`** *(leave it open for judges, don't submit on camera!)*.

---

### Segment 6 — Family Library (Document AI) & Family Quests (`11:15 – 12:30` · `1:15`)
**Speaker:** Atul  
**Rubric Focus:** Ecosystem Breadth, Real-World Heritage Preservation, Feature Integration  
**Sarvam Tech:** **`sarvam-vision-v1` (Document AI)**, **`sarvam-prism`** (quest category/activity scoring), **`sarvam-105b-conversations`** (doc chat & quest drafting)

**Spoken Script:**
> **Atul:** "Families don't just share audio — they have old handwritten recipes, letters, and festival notes. Inside **`Family Library`** (`/app/library`), we support PDFs, DOCX, scanned images, and text documents via **`sarvam-vision-v1` (Document AI)** and our chunked `pgvector` indexer. Here is **`Sharma_Family_Monsoon_Booklet.txt`**: parsed, downloadable via an expiring signed URL, searchable inside Ask BaatLoop with page citations (`p.1`), and ready for **`Chat with this document`** or proposing new structured memories."
>
> **Atul:** "And to turn memories into ongoing habits, **`Family Quests`** (`/app/quests`) pairs **6 preset Call Challenges** (*5-Minute Connect, Grandma's Stories, Sunday Family Hour, Recipe Exchange, Generations Connect, Just Checking In*) with custom quests scored via **`sarvam-prism`**. Notice **`Just Checking In with Dadu`** is **`Completed`** — awarding **`15 family points`**, a **`1 wk streak`**, and the **`First Quest Shared`** badge — with transparent **`Verified call` / `Verified voice` / `Self-reported`** badges so collective participation always beats aggressive competition."

**Actions on Screen:**
- Click **`Family Library`** (`/app/library`) → click `Sharma_Family_Monsoon_Booklet.txt` → show extracted text (`TEXT WE READ FROM IT`), signed download link, and **`Chat with this document`** button.
- Click **`Family Quests`** (`/app/quests`) → show `15` points, `1 wk` streak, `First Quest Shared` badge, completed **`Just Checking In with Dadu`**, active **`Sunday Family Hour`** and **`Learn Nani's Winter Litti Secret`**, and scroll briefly past the 6 Call Challenge cards.

---

### Segment 7 — Architecture, Security, Testing & Extensions (`12:30 – 13:50` · `1:20`)
**Speaker:** Atul (`12:30–13:15`), Yash (`13:15–13:50`)  
**Rubric Focus:** Technical Execution, Security/Privacy Hardening, Honest Engineering  
**Sarvam Tech:** Full 9-model backend adapter architecture + optional WhatsApp cookbook & Samvaad PSTN adapters

**Spoken Script:**
> **Atul:** "Under the hood — quick look at our architecture in **`README.md`** — the frontend is **TanStack Start + React 19 + TypeScript** on **Vercel**, the API is **FastAPI + async SQLAlchemy** on **Render**, media runs through **LiveKit Cloud SFU**, and storage/auth/vectors live on **Supabase PostgreSQL with `pgvector` (768-dim) + `pg_trgm` FTS**. Every single **`SARVAM_API_KEY`**, **`LIVEKIT_API_SECRET`**, and Supabase service key stays strictly on the backend — **zero secrets ever touch the browser.**"
>
> **Atul:** "On security: migration **`0008_rls_and_privacy_hardening.sql`** locks down every table with non-recursive `SECURITY DEFINER` helpers in `app_private`, removes admin bypass on private memories and documents, validates invite tokens atomically with row locks, adds rolling per-user/per-circle rate limits and Sarvam credit-reserve guardrails, and restricts **`/dev/model-lab`** strictly to allowlisted developer accounts (`judge@baatloop.app` gets a clean `403` lockout). Everything is verified with **`59/59` pytest backend tests**, **`16/16` Vitest frontend tests**, and **Lighthouse A11y `100`**."
>
> **Yash:** "We also built two optional bridge modules behind feature flags so teams can extend BaatLoop beyond the browser: a **Twilio / Meta WhatsApp webhook bot** following the official Sarvam cookbook (`saaras:v4` → `mayura:v1`/`sarvam-translate:v1` → `bulbul:v4-flash` for elders on WhatsApp), and a documented **Sarvam Voice Agents (Samvaad)** outbound PSTN adapter (`docs/sarvam-voice-agent-setup.md`, intentionally off by default via `ENABLE_LIVE_CALLS=false` — no telephony required for this live web demo)."

**Actions on Screen:**
- Switch tab to **`https://github.com/yash2083/BaatLoop`** → scroll smoothly to the **Mermaid Architecture diagram** in `README.md` (pause 8s while Atul explains data flow & backend-only keys).
- Briefly flash **`/dev/model-lab`** in tab 2 (shows **`Developer access required`** clean `403` lockout — proves real RBAC!).
- Return cleanly to **`https://baatloop.vercel.app/app/home`** (or `/privacy`).

---

### Segment 8 — Privacy Commitment, Mobile View & Closing (`13:50 – 15:00` · `1:10`)
**Speaker:** Yash (`13:50–14:30`), Atul (`14:30–15:00`)  
**Rubric Focus:** Responsible AI, Accessibility (Mobile), Clear Call-to-Action  
**Sarvam Tech:** Summary of Sarvam-first multilingual AI

**Spoken Script:**
> **Yash:** "Before we wrap up, here is what BaatLoop **refuses** to do — documented publicly at **`/privacy`**: we **never** clone a family member's voice, **never** silently record live calls, **never** auto-save private chats into shared family memory without approval, **never** leak sibling messages when forwarding a Voice Chain, and **never** use guilt streaks. And the entire app is **mobile-responsive** with a slide-over drawer and 40px+ touch targets so parents and grandparents can actually use it on their phones."
>
> **Atul:** "Every link in our submission — the live app on Vercel, Render API health, public GitHub repo, privacy page, and our playable `bulbul:v4-flash` Hindi audio sample — works publicly without any access wall, and judges have full access to **`Sharma Demo Family`** with 6 members across 4 languages, real playable audio, cross-lingual RAG citations, and an open Three Generations prompt ready to try."
>
> **Yash + Atul:** "Sarvam's Indic models made it possible to keep every voice authentic across English, Hindi, Kannada, and Bengali — helping families **call each other more, understand each other deeper, and keep every story alive.** Thank you from **Team Heisenbug** — Yash Gautam and Atul Kumar Mishra, RV College of Engineering!"

**Actions on Screen:**
- Click **`Privacy & Data`** link or open **`https://baatloop.vercel.app/privacy`** (pause 5s).
- Briefly narrow DevTools or resize browser to **`390×844` mobile view** on `/app/home` (5 seconds — show clean touch-friendly layout + drawer toggle!).
- Restore desktop view or switch back to landing page **`https://baatloop.vercel.app`** displaying title/tagline for the closing frame.

---

## 5. Quick Sarvam AI Stack Reference Table (Cheat Sheet for Q&A)

| Feature in BaatLoop | Sarvam Model / API | Exact Role |
|---|---|---|
| Voice Message Transcription & Detection | `saaras:v4` | Transcribes Hindi, Kannada, Bengali, English & code-mixed speech; detects source language |
| Smart Translation (Indic ↔ English) | `sarvam-translate:v1` *(default)* / `mayura:v1` *(codemix)* | Accurate translation preserving original transcripts alongside translated text |
| Translated Voice Playback & Family Roundtable | `bulbul:v4-flash` | Natural Indic TTS variants & multi-chunk stitched 55s Roundtable WAV (`< 500` chars/chunk) |
| Voice-First Message Composition | `dictate-v1-2026-11-05` | Spoken audio → polished text for elders & mobile users |
| Ask BaatLoop RAG, Nudges, Companion, 3Gen, Extraction | `sarvam-105b-conversations` *(+ `sarvam-105b` available)* | Grounded Q&A, native tool calling, structured JSON memory extraction, Perspective Map, Roundtable script |
| Bounded Decisions & Ranking | `sarvam-prism` | Picks best follow-up prompts, quest categories & pass-the-conversation targets |
| Hybrid Family Memory Embeddings | `embeddinggemma-2` | 768-dim task-prefixed vectors (`title: none \| text:` & `task: search result \| query:`) in `pgvector` |
| Family Library Document Parsing | `sarvam-vision-v1` *(Document AI)* | Parses PDF, DOCX, images, TXT into page-cited chunks for RAG & memory proposals |
| Optional PSTN Outbound Calling *(flag off)* | Sarvam Voice Agents (*Samvaad*) | Documented adapter in `docs/sarvam-voice-agent-setup.md` (`ENABLE_LIVE_CALLS=false`) |
| Optional WhatsApp Bot *(flag off)* | Twilio / Meta + `saaras:v4` → `sarvam-translate:v1` / `mayura:v1` → `bulbul:v4-flash` | Follows official Sarvam WhatsApp Bot cookbook |
