# BaatLoop — Frontend Design Specification

**Version:** 2.0  
**Last updated:** 28 December 2026  
**Audience:** Frontend developer and backend integration developer  
**Companion documents:** `prd.md`, `buildplan.md`, `docs/sarvam-voice-agent-setup.md`

---

## 1. Design objective

Create a polished, warm, trustworthy, mobile-first web application for BaatLoop. The interface should feel like a thoughtful family communication product—not a generic AI dashboard, a social-media clone or a clinical healthcare tool.

The visual language should communicate:
- warmth and closeness without looking childish;
- simplicity for older family members;
- modern product quality for younger users;
- clarity around original audio, transcripts and translations;
- privacy and user control;
- strong mobile usability.

### Core design message

**One family. Many languages. Countless conversations.**

The central action is **Record a message**. Secondary actions are **Continue a conversation**, **View today's prompt** and **Invite family**.

---

## 2. Product and design decisions

### 2.1 Platform

- Build a responsive React + TypeScript web application.
- Design mobile layouts first, then expand to tablet and desktop.
- Support installable PWA behaviour where practical, but do not make native mobile capabilities a dependency for the demo.
- Use real semantic HTML controls and keyboard-accessible components.
- Keep all data mocked until the backend contract is ready. Mock content must be easy to replace with API responses.

### 2.2 Primary users

1. Young adults living away from home.
2. Parents coordinating family updates.
3. Older relatives who prefer voice messages over typing.
4. Family-circle administrators.

### 2.3 Design priorities

1. Voice recording and playback must be obvious and easy.
2. The original message must always remain accessible.
3. Language labels must be explicit and understandable.
4. UI must never imply that a translation is the original message.
5. No feature should send content or place a call without a clear user action/consent.
6. All key workflows must work at 360px width.

---

## 3. Visual identity

### 3.1 Brand personality

- Warm
- Human
- Calm
- Reassuring
- Contemporary
- Inclusive

Avoid:
- neon gradients;
- excessive glassmorphism;
- giant AI sparkle graphics;
- overly playful cartoon characters;
- a dashboard full of dense metrics;
- overly saturated primary colours;
- generic “AI assistant” visual tropes.

### 3.2 Colour tokens

Use these initial tokens consistently. Check contrast before finalising text/background combinations.

| Token | Hex | Usage |
|---|---|---|
| `--color-ink` | `#25343A` | Main text, dark navigation, headings. |
| `--color-ink-soft` | `#52636A` | Secondary text. |
| `--color-paper` | `#FAF8F4` | Main page background. |
| `--color-surface` | `#FFFFFF` | Cards and forms. |
| `--color-surface-warm` | `#F2EEE7` | Warm secondary surfaces. |
| `--color-terracotta` | `#BF7358` | Primary action, key highlights. |
| `--color-terracotta-dark` | `#95563F` | Hover/pressed state. |
| `--color-sage` | `#819786` | Positive/complete state. |
| `--color-sage-soft` | `#E7EEE8` | Subtle positive surface. |
| `--color-ochre` | `#D4AE69` | Prompt/challenge accent. |
| `--color-border` | `#E7E2D9` | Borders and dividers. |
| `--color-muted` | `#817F78` | Low-emphasis metadata. |
| `--color-danger` | `#B94D45` | Destructive action/error. |
| `--color-info` | `#557C92` | Informational state. |

Use terracotta as the main button colour with white text only after checking contrast. For small text on muted or sage backgrounds, use ink rather than white.

### 3.3 Typography

- Primary UI: **Inter** or **Geist Sans**.
- Indic-language fallback: **Noto Sans** and system fallback fonts.
- Headings: Manrope or the same primary family with strong weights.
- Use tabular numerals for time, duration and counts.
- Body text should be 15–16px desktop and at least 15px mobile.
- Avoid very light font weights.

### 3.4 Shape and spacing

- Page background: warm paper.
- Cards: white surface, 14–18px radius, subtle border, very restrained shadow.
- Inputs: 10–12px radius, visible focus ring.
- Buttons: 10–12px radius; pill shape reserved for small filters/chips.
- Spacing system: 4, 8, 12, 16, 20, 24, 32, 40, 48, 64.
- Desktop content max width: 1280px.
- Desktop sidebar width: 248px.
- Header height: 68–72px.
- Main content padding: 28–36px desktop, 16–20px mobile.

### 3.5 Iconography

Use Lucide icons consistently. Recommended: `mic`, `mic-off`, `play`, `pause`, `languages`, `message-circle`, `users`, `calendar-heart`, `heart`, `volume-2`, `send`, `plus`, `settings`, `bell`, `search`, `file-text`, `headphones`, `shield-check`, `arrow-left`, `more-horizontal`.

Every icon-only control must have an accessible label and tooltip where useful. Do not use emoji as the only control label.

---

## 4. Responsive layout system

### 4.1 Breakpoints

- Mobile: 0–639px.
- Large mobile / small tablet: 640–767px.
- Tablet: 768–1023px.
- Desktop: 1024px and above.
- Wide desktop: 1440px and above.

### 4.2 Desktop app shell

- Fixed left sidebar on authenticated app routes.
- Top bar with current page title, circle selector, notification control and user avatar.
- Main content inside a max-width container.
- Right-side contextual panel only on pages where it adds value; do not force a three-column layout everywhere.

Sidebar navigation:
1. Home
2. Conversations
3. Family
4. Reconnect Challenge
5. Family Library

Bottom of sidebar:
- Help / About
- Settings
- Profile mini-card

Primary CTA at the top: **Record a message**.

### 4.3 Mobile app shell

- No persistent desktop sidebar.
- Compact top header with BaatLoop wordmark and avatar.
- Use bottom navigation with five destinations:
  - Home
  - Chats
  - Record (central, visually prominent)
  - Family
  - Profile
- Keep the record action reachable with one thumb.
- Use full-width cards and simple one-column layouts.
- Ensure the message composer remains above the mobile keyboard.
- Avoid nested scroll areas.

---

## 5. Information architecture and routes

| Route | Page | Access |
|---|---|---|
| `/` | Marketing / welcome | Public |
| `/auth` | Sign in / create account | Public |
| `/invite/:token` | Invite preview and join | Public-to-auth transition |
| `/onboarding` | Profile and language setup | Authenticated, incomplete profile |
| `/app/home` | Family dashboard | Authenticated member |
| `/app/conversations` | Conversation list | Authenticated member |
| `/app/conversations/:id` | Conversation detail | Conversation member |
| `/app/record` | Record voice message | Authenticated member |
| `/app/family` | Family member directory, **Call Now**, contact setup & call history | Circle member |
| `/app/calls/:callId` | AI Family Connect call status, transfer verification & completion screen | Call initiator / circle member |
| `/app/challenge` | 7-Day Reconnect Challenge | Circle member |
| `/app/library` | Family document/media library | Circle member |
| `/app/settings` | Personal settings and privacy | Authenticated user |
| `/app/admin` | Circle administration | Circle admin/owner |
| `/dev/model-lab` | Sarvam model evaluation | Developer/admin only |

---

## 6. Screen-by-screen specifications

## 6.1 Welcome / landing page (`/`)

**Purpose:** explain the product in a few seconds and direct the visitor to sign in or create a family circle.

### Desktop layout

- Slim header: BaatLoop logo on left; “How it works” and “Sign in” on right; primary “Start a family circle” action.
- Hero with headline: **Stay close, in every language.**
- Supporting copy: “Send a voice message in the language you love. Your family can listen and read in the language they prefer.”
- Hero visual: warm, editorial-style family interaction illustration or simple message relay preview—not a stock collage.
- Three compact feature cards:
  1. Speak naturally.
  2. Understand each other.
  3. Keep the conversation going.
- Privacy reassurance strip.
- CTA at bottom.

### Mobile layout

- Logo and sign-in link.
- Stacked headline and CTA.
- Smaller illustration with no decorative clutter.
- Three vertical feature rows.

### Interactions

- “Start a family circle” navigates to `/auth?mode=signup`.
- “Sign in” navigates to `/auth?mode=login`.
- Feature cards can scroll to page sections; no dead buttons.

---

## 6.2 Authentication (`/auth`)

**Purpose:** sign in or create an account without overwhelming a first-time user.

### Layout

- Centered card on warm background.
- BaatLoop wordmark and short welcome line.
- Segmented control: Sign in / Create account.
- Fields: email, password; confirm password on signup.
- Password visibility control.
- Continue button.
- Optional magic-link flow if enabled in Supabase.
- Clear inline validation and loading/error state.

### Mobile

- Full-width card with 16px page gutters.
- Inputs minimum 48px height.

### Requirements

- Do not add social sign-in buttons unless they are actually configured.
- Do not simulate successful login if backend is disconnected. Use a clear demo mode banner when using mock auth.

---

## 6.3 Onboarding (`/onboarding`)

**Purpose:** collect only the details needed to personalise the experience.

### Step 1 — Welcome
- “Let's set up your family space.”
- Display name.
- Optional avatar.

### Step 2 — Language
- Interface language dropdown.
- Preferred spoken language dropdown.
- Searchable language list with native script + English name, e.g. Kannada — ಕನ್ನಡ.
- Explain that language settings can be changed later.

### Step 3 — Family circle
- Create a new circle OR join from invite link.
- Circle name and optional photo.
- Continue.

### UX
- Small progress indicator (“Step 1 of 3”).
- Back and Continue actions.
- Autosave only after server confirmation.
- Allow the user to skip an optional avatar.

---

## 6.4 Home dashboard (`/app/home`)

**Purpose:** provide one calm view of family activity and the next meaningful action.

### Desktop layout

Header:
- Greeting: “Good evening, Yash” (dynamic name from profile).
- Circle selector.
- Notification icon.

Main content: 8/4 split grid.

**Left main column (8 columns):**
1. Welcome card with family circle name and member avatars.
2. Featured “Today's conversation” card:
   - one warm question;
   - “Record an answer” primary button;
   - “Try another prompt” secondary button.
3. Recent conversations list with latest message, member, time and unread state.

**Right column (4 columns):**
1. Family connection card with member avatars and last activity. Avoid relationship scores.
2. 7-Day Reconnect Challenge progress card.
3. “Invite someone” card.

### Mobile layout

1. Greeting and avatar.
2. Family circle selector.
3. Today's prompt card.
4. Large “Record a message” button.
5. Recent conversation list.
6. Challenge card.
7. Invite family action.

### States

- New user with no circle: empty state with “Create your family circle”.
- Circle with no messages: warm onboarding state with “Send the first voice note”.
- Existing user: normal dashboard.
- Loading skeletons.
- API error with retry.

### Sample visual copy

- Heading: “A little hello goes a long way.”
- Prompt: “What is one small thing that made you smile today?”
- CTA: “Record your answer”.
- Recent section: “Conversations to continue”.

---

## 6.5 Conversations list (`/app/conversations`)

**Purpose:** make active and recent family threads easy to find.

### Desktop layout

- Page title “Conversations”.
- Search input.
- Filter chips: All, Unread, Voice, Text.
- Conversation list rows/cards:
  - member avatar(s);
  - conversation title;
  - last message snippet;
  - timestamp;
  - voice/text icon;
  - unread indicator.
- “New conversation” action.

### Mobile layout

- Title and search icon/input.
- Filter chips horizontally scrollable.
- Full-width conversation rows.
- Bottom navigation retained.

### Empty state

“Your next family conversation starts here.” + “Start a conversation”.

---

## 6.6 Conversation detail (`/app/conversations/:id`)

**Purpose:** deliver the signature Conversation Relay experience.

### Desktop layout

- Header with back button, conversation title, member avatars and more menu.
- Message thread in central column, max width approximately 760px.
- Optional right context panel with members and thread details.
- Composer anchored to bottom of content panel.

### Message card anatomy

**Voice message card:**
- Sender avatar/name and timestamp.
- Original audio player with play/pause, waveform/progress and duration.
- Source-language chip: “Original · Kannada”.
- Transcript disclosure: “View transcript”.
- Translation block with visible target language: “English translation”.
- Audio variant control: “Listen in English”.
- Small disclosure: “AI translation — check the original for nuance”.
- Reply action and optional reaction.

**Text message card:**
- Sender name and time.
- Original text.
- Translation disclosure if requested/available.
- “View original” where translation is displayed.

**Processing state:**
- “Preparing your message…” with specific step such as Transcribing, Translating or Creating audio.
- Do not display a fake waveform or pretend the audio is ready.

**Partial state:**
- Show original audio and successful transcript/translation.
- Identify which variant failed and provide a retry action.

**Failed state:**
- “Your original message is safe, but we couldn't prepare the translation.”
- Play original and Retry.

### Composer

- Text input / textarea.
- Record voice control.
- Attach button (P1; documents only).
- Send button.
- “Suggest a reply” optional action.

### Mobile layout

- Header with back, conversation name and menu.
- Thread fills screen.
- Message cards use full width.
- Composer fixed above safe-area bottom; expands while typing.
- Record control is large enough for thumb interaction.
- Audio player controls remain visible and easy to tap.

### Critical design rule

Never render translated text as though it were the sender's original words. Always visually distinguish “Original”, “Transcript” and “Translation”.

---

## 6.7 Voice recording (`/app/record` and modal)

**Purpose:** make sending a voice message simple for every generation.

### Entry points

- Central mobile Record tab.
- Primary “Record a message” button on home.
- Microphone action in a conversation composer.

### Recording state

- Large central microphone button.
- Clear status: “Recording”.
- Timer.
- Simple live waveform or animated level indicator only if actual microphone data is available.
- Stop button.
- Cancel/discard action.

### Preview state

- Play/pause preview.
- Duration.
- Re-record and Send buttons.
- Optional caption field.
- Recipient/circle context.

### Upload state

- Upload progress.
- “You can leave this screen after the upload completes” only if background upload is supported; otherwise do not claim it.

### Permission-denied state

- Explain how to enable microphone access.
- Offer text composer fallback.

### Accessibility

- Recording state conveyed with text and icon, not colour alone.
- Keyboard controls on desktop.
- Touch controls minimum 48px.

---

## 6.8 Family page (`/app/family`)

**Purpose:** show who belongs to the circle, place real phone calls with **Call Now**, manage calling preferences, review recent call history, and invite relatives.

### Layout

- Circle name, family cover image or monogram, member count, **Invite family** button and caller **Verified phone** status strip.
- Member cards:
  - avatar/initials;
  - name, relationship label and admin/member role badge;
  - preferred language & last active time;
  - calling readiness badge (phone configured / DNC / needs phone);
  - prominent **Call Now** primary button (touch-friendly `>= 44px`);
  - **Send Voice Message** secondary button;
  - compact **Call settings** icon/menu (masked E.164 phone, timezone, calling hours, do-not-call, transcript retention consent).
- **Recent calls** section underneath listing mode badge (`Connect Me` vs `AI Family Check-in`), recipient, duration, connection status, verified transfer outcome badge, timestamp, and link to `/app/calls/:callId`.

### Call Configuration modal / mobile bottom sheet

Opens when tapping **Call Now** (`Dialog` on desktop, bottom-anchored `Sheet` on mobile):
- Selected family member avatar, name & **masked** phone number (read from backend).
- Calling mode segmented radio cards:
  - **Connect Me** (primary): "AI calls first, introduces itself, and transfers the live call to your verified phone if they agree." *(Disabled with explicit reason if `capabilities.transferSupported` is false.)*
  - **AI Family Check-in** (secondary): "AI has a short friendly check-in and posts a concise summary to your conversation."
- Preferred language selector (`LanguageSelect`).
- Call purpose selector: `General conversation`, `Family update`, `Birthday greeting`, `Custom message`.
- Optional short context textarea (sent as `initial_context`).
- Caller's verified transfer phone display (masked) with quick link to verify if unverified (required for Connect Me).
- Plain-language disclosure banner: *"Your family member will receive an actual phone call from BaatLoop's AI assistant. If they agree, you will receive a call to connect with them."*
- Required confirmation checkbox (authorisation to contact + verified transfer phone for Connect Me) and optional transcript retention consent checkbox.
- Primary **Start Call** button with loading spinner, inline validation errors, calling-hours/DNC warning, and live-calling-disabled banner when `ENABLE_LIVE_CALLS=false`.

### Call Status & Completion screen (`/app/calls/:callId`)

- Uses ONLY states backed by real backend/provider events — never invents fake live ringing progress:
  - `preparing`, `submitted` ("Call request submitted"), `calling`, `connected`, `transferring`, `transferred` ("Successfully transferred"), `completed`, `no_answer`, `busy`, `failed`, `transfer_unsuccessful`, `cancelled`.
- Animated calm waveform around the family member's avatar while non-terminal; polls `GET /api/v1/voice-calls/{callId}` until terminal.
- Shows recipient name, call mode badge, language, duration, connection status, and **verified transfer outcome** (`Succeeded`, `Declined`, `Failed`, `Unverified` — never fakes success on `connected` alone).
- Post-call **Summary** card (clearly labelled AI-generated) + **Transcript** disclosure (only when retention consent allowed and transcript exists).
- Actions: **Send a follow-up voice message**, **Call again**, **Cancel** (only while `preparing`), and **Delete transcript & summary** (with confirm dialog).

### Invite modal

- Generate invite link or code.
- Copy link button.
- Expiry/usage explanation.
- Revoke invite action.
- Do not expose raw tokens in logs or public pages.

### Mobile

- One-column member list with full-width **Call Now** + **Send Voice Message** actions (`min-h-11` / `48px` primary).
- Call configuration opens as a scrollable bottom sheet respecting safe-area insets.
- Call status/completion controls sit cleanly with zero horizontal overflow at `360px` / `390px`.

---

## 6.9 7-Day Reconnect Challenge (`/app/challenge`)

**Purpose:** turn family connection into small, optional actions.

### Desktop layout

- Hero panel: “7 days. A little more connected.”
- Explanation: “Small moments, shared across the week.”
- Progress row with 7 day markers.
- Current day card with task, example and CTA.
- Week timeline with completed/upcoming prompts.
- Family participation shown as collective progress, not a competitive score.

### Mobile layout

- Compact progress indicator.
- Current day's task first.
- “Complete today's challenge” action.
- Horizontal or vertical timeline below.

### Example prompts

1. Send a voice message to someone in your family.
2. Ask a parent about a favourite childhood memory.
3. Learn something new from a grandparent.
4. Share one small moment from today.
5. Reconnect with a relative you have not spoken to recently.
6. Ask a family member to teach you a recipe, phrase or skill.
7. Plan a family call together.

### Interaction

- Mark complete.
- Optionally attach a conversation/message as evidence.
- “Skip today” should not shame the user or break access to the next task.

---

## 6.10 Family Library (`/app/library`)

**Purpose:** optional space for family documents and generated media.

### Layout

- Header: “Family Library”.
- Tabs: Documents, Voice & Video (if implemented), Saved moments.
- Upload card.
- File cards with file type, uploader, date and processing status.
- Search/filter.

### Document AI detail view

- Original document preview.
- Parsed text or extracted fields.
- Clearly marked “AI extracted — review before saving”.
- Editable fields for event name/date/time/location.
- Confirm and Save button.
- Delete original button.

### Empty state

“Keep useful family details in one place. Start with an invitation, recipe or letter.”

---

## 6.11 Settings (`/app/settings`)

Sections:

**Profile**
- Display name, avatar.

**Language**
- Interface language.
- Preferred spoken language.
- Default outgoing voice language.
- Translation style preference where applicable.

**Voice and playback**
- Auto-generate translated audio on/off.
- Default voice selection from allowed standard voices.
- Playback speed (frontend playback control, if supported).

**Privacy and consent**
- Who can see profile details.
- Family circle memberships.
- Voice-agent call opt-in and schedule, only if feature enabled.
- Voice-clone consent and delete control, only if feature enabled.
- Download my data.
- Delete message/account actions with confirmation.

**Notifications**
- New message notification preferences.
- Challenge reminder preferences.
- Quiet hours.

Use plain-language descriptions. Avoid legalistic dense text in the main UI; link to a full privacy policy if available.

---

## 6.12 Admin page (`/app/admin`)

- Circle name and image.
- Members and roles.
- Pending invites.
- Invite expiry and revoke.
- Remove member with confirmation.
- Challenge settings.
- No admin access to private personal messages beyond normal circle membership permissions.

---

## 6.13 Developer Model Lab (`/dev/model-lab`)

**Purpose:** show judges the depth of Sarvam integrations without exposing internal tools to everyday users.

### Access

- Developer/admin role only.
- Never linked in consumer navigation.
- Use synthetic test prompts by default.

### Layout

- Page title: “Sarvam Model Lab”.
- Model selector with family, model ID, provider status and access badge.
- Test case selector:
  1. Family prompt generation.
  2. Transcript recap.
  3. Structured reply draft.
  4. Safe-content classification.
- Input panel with a synthetic example.
- Run button.
- Output comparison cards with latency, token usage and result.
- Unavailable state for provisioned models not enabled on the account.

### Model types

- Chat models: Sarvam 105B, 105B Conversations, GLM, Gemma, DeepSeek, Kimi, Qwen.
- Decision models: Prism, Clef.
- Embedding model: EmbeddingGemma 2.

Do not show all models as though they are all chat models. Use type-specific test interfaces.

---

## 7. Shared component inventory

Build reusable components rather than designing every screen independently.

### Navigation and layout
- `AppShell`
- `DesktopSidebar`
- `MobileBottomNav`
- `TopBar`
- `PageHeader`
- `CircleSwitcher`
- `ProtectedRoute`

### Family & AI Family Connect
- `FamilyAvatar`
- `FamilyAvatarGroup`
- `FamilyMemberCard` (includes **Call Now**, **Send Voice Message**, calling settings)
- `CallConfigDialog` (responsive desktop dialog / mobile bottom sheet)
- `CallMemberSettingsDialog` (masked E.164 phone, timezone, calling hours, DNC, transcript retention)
- `CallerPhoneCard` (verify initiating user's phone separately from profile metadata)
- `CallHistoryList`
- `CallStatusView` (`/app/calls/:callId` animated waveform, honest states, summary, transcript, delete action)
- `InviteFamilyDialog`
- `CircleCard`

### Conversation
- `ConversationListItem`
- `MessageThread`
- `VoiceMessageCard`
- `TextMessageCard`
- `AudioPlayer`
- `TranscriptDisclosure`
- `TranslationPanel`
- `ProcessingStatus`
- `MessageComposer`
- `VoiceRecorder`
- `ReplySuggestionPanel`

### Challenge
- `ChallengeHero`
- `ChallengeProgress`
- `ChallengeDayCard`
- `ChallengeTimeline`

### Documents/media
- `DocumentUploadCard`
- `DocumentProcessingCard`
- `ExtractedFieldsReview`
- `MediaLibraryCard`

### Feedback and forms
- `LanguageSelect`
- `EmptyState`
- `ErrorState`
- `SkeletonCard`
- `ConfirmDialog`
- `Toast`
- `StatusBadge`
- `AudioPermissionHelp`

---

## 8. Interaction and motion guidelines

- Keep transitions subtle: 150–220ms for hover/focus/expand.
- Use motion only to communicate state changes, not as decoration.
- Respect `prefers-reduced-motion`.
- Buttons need hover, focus, active, disabled and loading states.
- Audio players need play/pause, progress, duration and accessible labels.
- Recording must provide clear start/stop confirmation.
- Use toast feedback for successful copy/send/save actions.
- Destructive actions require a confirmation dialog.
- No auto-playing audio or video.
- No auto-sending generated content.
- No surprise outbound call.

---

## 9. Data and state requirements for the frontend

The frontend should be built against typed interfaces, even when data is initially mocked.

### Example types

```ts
export type LanguageCode = string;

export type MessageProcessingStatus =
  | "queued"
  | "transcribing"
  | "translating"
  | "generating_audio"
  | "ready"
  | "partial"
  | "failed";

export interface Profile {
  id: string;
  displayName: string;
  avatarUrl?: string | null;
  interfaceLanguage: LanguageCode;
  preferredSpokenLanguage: LanguageCode;
}

export interface FamilyCircle {
  id: string;
  name: string;
  avatarUrl?: string | null;
  memberCount: number;
  role: "owner" | "admin" | "member";
}

export interface MessageTranslation {
  id: string;
  languageCode: LanguageCode;
  languageLabel: string;
  translatedText: string;
  status: "queued" | "ready" | "failed";
  audioUrl?: string | null;
}

export interface ConversationMessage {
  id: string;
  conversationId: string;
  sender: { id: string; displayName: string; avatarUrl?: string | null };
  type: "voice" | "text" | "system";
  textBody?: string | null;
  originalAudioUrl?: string | null;
  originalTranscript?: string | null;
  sourceLanguage?: LanguageCode | null;
  translations: MessageTranslation[];
  processingStatus: MessageProcessingStatus;
  createdAt: string;
}
```

### Frontend state rules

- Server data belongs in TanStack Query.
- Temporary recording state belongs in local component/hook state.
- Do not duplicate the entire message list in multiple independent stores.
- Use optimistic UI only where rollback is straightforward; otherwise show pending state until backend confirms.
- Refetch or subscribe after Realtime events.
- Show a distinct error state for network failures vs provider processing failures.

---

## 10. Backend integration contract expected by frontend

The frontend should integrate through the FastAPI REST API, not directly with Sarvam.

Expected endpoints include:

```text
GET    /api/v1/profile
PATCH  /api/v1/profile
GET    /api/v1/circles
POST   /api/v1/circles
GET    /api/v1/circles/{circleId}
POST   /api/v1/circles/{circleId}/invites
POST   /api/v1/invites/{token}/accept
GET    /api/v1/circles/{circleId}/conversations
POST   /api/v1/circles/{circleId}/conversations
GET    /api/v1/conversations/{conversationId}/messages
POST   /api/v1/conversations/{conversationId}/messages/text
POST   /api/v1/conversations/{conversationId}/messages/voice
GET    /api/v1/messages/{messageId}
POST   /api/v1/messages/{messageId}/suggestions
POST   /api/v1/messages/{messageId}/retry
GET    /api/v1/challenge
POST   /api/v1/challenge
POST   /api/v1/challenge/{enrolmentId}/complete
POST   /api/v1/documents
GET    /api/v1/documents/{documentId}
GET    /api/v1/voice-calls/capabilities
GET    /api/v1/voice-calls/phone
POST   /api/v1/voice-calls/phone
POST   /api/v1/voice-calls/phone/verify
PATCH  /api/v1/family-members/{memberId}/call-settings
POST   /api/v1/voice-calls
GET    /api/v1/voice-calls
GET    /api/v1/voice-calls/{callId}
POST   /api/v1/voice-calls/{callId}/cancel
DELETE /api/v1/voice-calls/{callId}/content
POST   /api/v1/webhooks/sarvam/instant-outbound
GET    /api/v1/settings/privacy
PATCH  /api/v1/settings/privacy
```

Use a single API client module with:
- base URL from `VITE_API_BASE_URL`;
- Supabase access token in the Authorization header;
- typed request/response functions;
- standard error mapping;
- request cancellation for route changes;
- upload progress support for large media.

### Suggested message response shape

```json
{
  "id": "message_uuid",
  "conversationId": "conversation_uuid",
  "type": "voice",
  "processingStatus": "ready",
  "sourceLanguage": "kn-IN",
  "originalAudioUrl": "short-lived-signed-url",
  "originalTranscript": "ನಮಸ್ಕಾರ, ಹೇಗಿದ್ದೀಯ?",
  "translations": [
    {
      "languageCode": "en-IN",
      "languageLabel": "English",
      "translatedText": "Hello, how are you?",
      "status": "ready",
      "audioUrl": "short-lived-signed-audio-url"
    }
  ],
  "createdAt": "2026-12-28T10:00:00Z"
}
```

This is an illustrative frontend contract, not a provider response. The backend should map provider payloads into this stable shape.

---

## 11. Master prompt

Use the following as the initial frontend build prompt, followed by the screen-specific follow-up prompts in the next section.

```text
Build a polished, responsive, mobile-first full-stack-ready frontend for a product named BaatLoop.

PRODUCT:
BaatLoop is a multilingual family connection platform. Family members can send voice messages in their preferred Indian languages. The app shows the original audio, a transcript, a translation in the recipient's preferred language and optional translated audio. It also helps families continue conversations through thoughtful prompts and a 7-Day Reconnect Challenge.

CORE DIFFERENTIATORS:
1. BaatLoop AI Family Connect — real outbound telephone calling through Sarvam Voice Agents (Samvaad) with Connect Me (AI introduces itself, confirms consent, dynamically transfers to the caller's verified phone) and AI Family Check-in (short consented check-in with summary).
2. Conversation Relay — preserve the original voice message and make translated text/audio available to family members who prefer another language. Always label Original, Transcript and Translation separately.

TECHNICAL REQUIREMENTS:
- Use React + TypeScript + Vite.
- Use Tailwind CSS, shadcn/ui and Lucide icons.
- Use React Router for routes.
- Use TanStack Query for server data.
- Create reusable components and feature folders.
- Keep all Sarvam integrations out of the browser. The app will connect to a separate FastAPI backend later.
- Create one typed API client abstraction using VITE_API_BASE_URL and a bearer token placeholder/helper.
- For now, use realistic local mock data behind service functions so the visual product is usable. Keep mock services replaceable with HTTP calls.
- Never show fake success for a real API action. In demo mode, make the mock mode explicit in code and show a small non-intrusive demo indicator.
- Do not create an actual database or expose any secret keys in frontend code.

VISUAL DIRECTION:
Create a warm, premium, trustworthy product. Do not make it look like a generic AI dashboard or social media clone.
- Main background warm ivory #FAF8F4.
- Main ink #25343A.
- Primary action terracotta #BF7358.
- Muted sage #819786.
- Soft warm surface #F2EEE7.
- White cards with subtle borders #E7E2D9 and restrained shadows.
- Use Inter or Geist Sans, with Noto Sans/system fallbacks for Indian scripts.
- Card radius 14–18px; buttons 10–12px; clear spacing; high-contrast text.
- Use authentic, subtle family imagery only where it helps. Avoid excessive stock photos, gradients, glassmorphism and AI sparkle graphics.
- Use Lucide icons, not emoji-only controls.

RESPONSIVE APP SHELL:
Desktop: fixed left sidebar around 248px, top bar, max-width content area. Sidebar links: Home, Conversations, Family, Reconnect Challenge, Family Library, Settings. Put a prominent Record a message CTA near the top.
Mobile: no sidebar. Use a compact top header and bottom navigation: Home, Chats, central Record, Family, Profile. Make all primary actions easy to reach with one thumb. Support 360px width without horizontal scrolling.

PAGES:
1. / — landing page with headline “Stay close, in every language.” and CTA “Start a family circle”.
2. /auth — sign in/create account card.
3. /onboarding — three steps: profile, language preferences, create/join family circle.
4. /app/home — greeting, family circle, Today's Conversation prompt, Record CTA, recent conversations and challenge progress.
5. /app/conversations — searchable conversation list with filters.
6. /app/conversations/:id — message thread with original audio, transcript disclosure, translation panel and translated audio player. Composer supports text and voice.
7. /app/record — large microphone record state, timer, preview, discard/re-record and send states.
8. /app/family — member grid/list, prominent Call Now + Send Voice Message actions, caller verified phone card, call configuration modal/sheet, call contact settings, recent call history, and invite family dialog.
8b. /app/calls/:callId — dedicated call status, animated waveform, honest provider-backed states, verified transfer outcome, post-call summary, permitted transcript, delete content, follow-up voice message, and call again.
9. /app/challenge — 7-day timeline, current daily task and collective progress.
10. /app/library — family documents and media cards with upload/processing states.
11. /app/settings — profile, language, voice playback, privacy and notification preferences.
12. /dev/model-lab — admin-only UI to compare Sarvam model outputs using synthetic test cases; not visible in consumer navigation.

KEY INTERACTIONS:
- All links and buttons must work in the frontend prototype.
- Recording UI should have recording, preview, permission-denied and upload states. If browser microphone access is not implemented yet, make a clearly labelled demo recording simulation; do not claim a real recording succeeded.
- Show message processing steps: queued, transcribing, translating, generating audio, ready, partial, failed.
- Let the user toggle between original and translated audio.
- Let the user expand the original transcript and translation separately.
- AI reply suggestions must be editable and require user action before sending.
- Challenge tasks can be marked complete in local demo state.
- Invite dialog should support copy-link interaction with a generated demo link.
- Add loading skeletons, empty states, error states, toasts and confirmation dialogs.

ACCESSIBILITY:
- Minimum 44px tap targets (48px preferred for primary mobile controls).
- Visible keyboard focus.
- Semantic headings and labels.
- Accessible labels for icon-only buttons.
- Do not use colour alone to convey status.
- Respect reduced-motion preference.
- No autoplay audio/video.

CODE QUALITY:
- Use clear folder structure: app, components, features, hooks, lib, types and styles.
- Use typed interfaces for Profile, FamilyCircle, ConversationMessage, MessageTranslation and Challenge.
- Separate mock services from UI components.
- Do not put all logic in App.tsx.
- Use reusable AudioPlayer, VoiceMessageCard, TranslationPanel, VoiceRecorder, FamilyAvatar, EmptyState, ProcessingStatus and ChallengeProgress components.
- Build the home, conversation thread and recording experience to a high level of polish first.
```

---

## 12. Follow-up prompts (use one at a time)

### Prompt A — Refine the design system

```text
Refine the existing BaatLoop design system before adding more features. Create consistent colour tokens, typography, spacing, button variants, input styles, card styles, status badges, modal styles and responsive breakpoints. Ensure the visual language is warm, premium and calm. Remove generic gradients, excessive shadows and decorative AI graphics. Verify contrast and mobile tap targets. Do not change the product's information architecture.
```

### Prompt B — Build the home dashboard

```text
Implement /app/home using the established BaatLoop design system. Desktop should have a clear main column and a smaller contextual column. Mobile should become a single-column layout. Include greeting, family circle card, Today's Conversation prompt, prominent Record a message action, recent conversations and 7-Day Reconnect Challenge progress. Include realistic empty, loading and error states. All buttons must have meaningful prototype interactions.
```

### Prompt C — Build the conversation relay thread

```text
Build /app/conversations/:id as the most polished screen in BaatLoop. Include original voice message cards, original audio player, source language label, expandable transcript, clearly separate translated text, translated audio player, reply action and composer. Add processing states for transcribing, translating and generating audio, plus partial and failure states. Never make a translation look like the original message. Make the mobile composer fixed above the safe-area bottom and avoid nested scrolling.
```

### Prompt D — Build the voice recorder

```text
Build the voice recording experience for mobile and desktop. Include microphone permission request, idle, recording, stopped preview, discard, re-record, upload progress and failure states. Use browser microphone APIs only if implemented correctly; otherwise present an explicit demo simulation. Show recording status with icon and text, not colour alone. Ensure the main record control is thumb-friendly and accessible.
```

### Prompt E — Build Family and Invite flows

```text
Implement /app/family with a clean member list, member language labels, circle role badges and a clear Invite family action. Create an invite dialog with generated demo invite link, copy-to-clipboard feedback, expiry explanation and revoke state. Add admin/member states. Make mobile layout single-column and accessible.
```

### Prompt F — Build the 7-Day Challenge

```text
Implement /app/challenge as a friendly, non-competitive family activity. Show a seven-day progress path, today's task, example action, mark-complete interaction and collective circle progress. Avoid leaderboards, streak shaming or pressure. Include completed, skipped, upcoming and paused states. Make it responsive.
```

### Prompt G — Prepare API integration

```text
Prepare the frontend for a separate FastAPI backend. Do not call Sarvam APIs from the browser. Create a typed API client that reads VITE_API_BASE_URL and obtains the current Supabase access token through the auth client. Move all mock data into service modules that implement the same function signatures as the future HTTP client. Create TypeScript types for Profile, FamilyCircle, Conversation, ConversationMessage, MessageTranslation, Challenge and Document. Add clear loading/error handling and preserve the existing UI.
```

### Prompt H — Responsive and accessibility audit

```text
Audit the entire BaatLoop app at 360px, 390px, 768px, 1024px and 1440px. Fix horizontal overflow, clipped dialogs, hidden buttons, tiny tap targets, sticky composer overlap, text wrapping and bottom navigation safe-area issues. Check keyboard navigation, focus visibility, labels, contrast and reduced-motion behaviour. Do not redesign the brand; fix usability issues while preserving the established visual system.
```

---

## 13. Mock data guidelines

Use believable but fictional sample people and messages. Do not use actual user or family details in screenshots.

Suggested demo family:
- Meera — Kannada (`kn-IN`).
- Arjun — English (`en-IN`).
- Asha — Hindi (`hi-IN`).
- Ravi — Telugu (`te-IN`).

Example message:
- Original language: Kannada.
- Original transcript: a short greeting such as “ನಮಸ್ಕಾರ, ಹೇಗಿದ್ದೀಯ?”
- English translation: “Hello, how are you?”
- Status: Ready.

Clearly mark all demo content as sample data where needed.

---

## 14. Frontend handoff checklist

Before connecting the backend:

- [ ] All specified routes exist.
- [ ] Desktop sidebar and mobile bottom navigation work.
- [ ] Home, conversations, voice recorder and challenge have polished layouts.
- [ ] Original audio, transcript, translation and generated audio are visually distinct.
- [ ] Every loading/empty/error/partial/success state is represented.
- [ ] No dead CTA or non-functional icon button remains.
- [ ] No secret or Sarvam key exists in frontend source.
- [ ] API calls are isolated in service modules.
- [ ] Typed request/response interfaces exist.
- [ ] Mobile layouts work at 360px and 390px.
- [ ] Keyboard focus and accessibility labels are present.
- [ ] Demo data is synthetic and clearly separated from real data.

After backend connection:

- [ ] Replace mock auth with Supabase Auth session.
- [ ] Replace mock family/conversation services with FastAPI requests.
- [ ] Send JWT bearer token on protected API calls.
- [ ] Use backend-provided signed URLs for private media.
- [ ] Subscribe to authorised Realtime updates or poll message status.
- [ ] Test two real accounts with different preferred languages.
- [ ] Verify error, retry and upload interruption behaviour.

---

## 15. Reference documents

- Product requirements: `prd.md`
- Engineering sequence and API integration: `buildplan.md`
- Official Sarvam model catalogue: [Sarvam Models](https://docs.sarvam.ai/api/getting-started/models)
- Official Token Factory documentation: [Token Factory](https://docs.sarvam.ai/api/token-factory)
- Speech-to-text: [Saaras](https://docs.sarvam.ai/api/api-guides-tutorials/models/saaras)
- Translation: [Mayura](https://docs.sarvam.ai/api/api-guides-tutorials/models/mayura) and [Sarvam Translate](https://docs.sarvam.ai/api/api-guides-tutorials/models/sarvam-translate)
- Document processing: [Document AI](https://docs.sarvam.ai/api/api-guides-tutorials/document-ai/overview)
- Phone/web voice agent: [Voice Agents](https://docs.sarvam.ai/voice-agents/overview)
- Audio/video localisation: [Content Studio](https://docs.sarvam.ai/creative/studio-overview)
- Agent orchestration: [Managed Agents](https://docs.sarvam.ai/managed-agents/overview)

---

**End of frontend design specification**
