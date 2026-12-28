# Sarvam Voice Agents (Samvaad) Setup Guide — Legacy Optional PSTN Integration

> **Note (BaatLoop v5.0):** This guide documents the **optional legacy v2.0 PSTN/telephony integration** (`backend/app/api/v1/voice_calls.py`, `/app/calls/:callId`, gated off by default with `ENABLE_LIVE_CALLS=false`). BaatLoop v5.0's primary calling experience on **`/app/connect`** uses **in-app WebRTC audio/video via LiveKit SFU** (`backend/app/api/v1/calls.py`) and does **not** require Sarvam Voice Agents, phone number rental, or telephony KYC.

This guide walks through configuring the **BaatLoop AI Family Connect** outbound calling agent inside the Sarvam dashboard so **Connect Me** (live transfer) and **AI Family Check-in** work end-to-end with your FastAPI backend.

> **Important:** Automated tests and local dev default to `ENABLE_LIVE_CALLS=false`. Never place automated calls in CI, and never hardcode personal phone numbers inside your Sarvam agent configuration.

---

## 1. Create the Voice Agent in Sarvam Dashboard

1. Sign in to the Sarvam dashboard → **Voice Agents (Samvaad)** → **Create Agent**.
2. Name: `BaatLoop Family Connect`.
3. **Speech / TTS Voice:** select **Bulbul v4** (do **not** select deprecated Bulbul v3 voices). Pick a warm, natural persona suitable for multilingual Indian speech.
4. **Languages:** enable English (`en-IN`), Hindi (`hi-IN`), Kannada (`kn-IN`), Tamil (`ta-IN`), Telugu (`te-IN`), Bengali (`bn-IN`), and any additional Indian languages your family speaks. Turn on natural turn-taking and barge-in / interruption handling.

---

## 2. Configure Dynamic Agent Variables

Create these exact agent variables under **Variables** in your Sarvam agent:

| Variable | Type | Example | Purpose |
|---|---|---|---|
| `initiator_name` | string | `Yash` | Display name of the BaatLoop user placing the call |
| `recipient_name` | string | `Grandmother` | Display name of the family member receiving the call |
| `preferred_language` | string | `hi-IN` | Target BCP-47 language code for the call |
| `call_purpose` | string | `General conversation` | Approved reason for calling |
| `initial_context` | string | `Calling to wish her good morning` | Optional short user-provided context |
| `transfer_destination` | string | `+919876543210` | **Dynamic** E.164 verified phone number of the initiating user (passed at call time by BaatLoop — never hardcoded!) |
| `call_mode` | string | `connect_me` or `ai_checkin` | Controls whether the agent asks to transfer to the caller or runs a short AI check-in |
| `recipient_agreed_to_transfer` | string | `yes` / `no` | Optional output variable set before invoking transfer so webhooks record explicit consent honestly |
| `transfer_attempted` | string | `yes` / `no` | Optional output variable updated when `call_transfer` is invoked |
| `callback_message` | string | *(free text)* | Optional short message left by the recipient if they decline transfer |

---

## 3. Enable Dynamic Call Transfer (`call_transfer`)

1. Open **Settings → In Call Actions** inside the Sarvam agent.
2. Enable **Call Forwarding / Call Transfer**.
3. Set the destination mode to **read dynamically from an agent variable**, and enter:
   `transfer_destination`
   *(Matches `SARVAM_TRANSFER_DESTINATION_VARIABLE=transfer_destination` in `backend/.env`.)*
4. Save the settings and confirm the `call_transfer` tool chip is available inside the agent instructions editor.

---

## 4. Recommended Agent Instructions & Call Flow

Paste the following into your Sarvam agent's system prompt, replacing `@call_transfer` with the actual tool chip (`@` → `call_transfer`):

```text
You are BaatLoop's AI family calling assistant calling {{recipient_name}} on behalf of {{initiator_name}}.

Strict rules:
- Always introduce yourself clearly as an AI assistant. NEVER impersonate {{initiator_name}} or pretend to be a human.
- Speak in short, warm, respectful sentences in {{preferred_language}}. Adapt naturally if {{recipient_name}} switches languages or mixes English and an Indian language.
- Respect interruptions and natural pauses.
- Purpose of call: {{call_purpose}}.
- Optional context: {{initial_context}}.

If call_mode is "connect_me":
1. Greet warmly: "Namaste! I am BaatLoop's AI assistant calling on behalf of {{initiator_name}}. They wanted to speak with you. Is this a convenient time?"
2. If the recipient says no or is busy: politely respect their answer, set recipient_agreed_to_transfer="no", optionally ask if they want to leave a brief message for {{initiator_name}} (store in callback_message), thank them, and end the call. Do NOT transfer.
3. If the recipient says yes, ask explicitly: "Would you like me to connect you directly to {{initiator_name}} now?"
4. ONLY after explicit agreement, set recipient_agreed_to_transfer="yes" and transfer_attempted="yes", say "Connecting you to {{initiator_name}} now", and invoke @call_transfer.
5. Never transfer automatically without explicit consent.

If call_mode is "ai_checkin":
1. Greet warmly: "Namaste! I am BaatLoop's AI family assistant. {{initiator_name}} asked me to check how you are doing. How has your day been?"
2. Have a brief, friendly conversation (1-3 short turns) around {{call_purpose}} and {{initial_context}}.
3. Never give medical advice or infer mental health or relationship quality.
4. Offer to pass along a short message to {{initiator_name}} (store in callback_message).
5. Thank them warmly and end the call. Do NOT invoke @call_transfer in ai_checkin mode.
```

---

## 5. Telephony Provider Setup (Transfer Compatibility)

| Provider | Transfer support | Setup notes |
|---|---|---|
| **Rent from Sarvam (Vobiz)** | Supported end-to-end | Recommended. Zero extra telephony setup required for `call_transfer` or forwarded-leg recordings. |
| **Vobiz (BYOT)** | Supported end-to-end | Recommended if bringing your own Vobiz account. |
| **Plivo (BYOT)** | Supported end-to-end | Connect Auth ID + Auth Token under **Deploy → Phone Numbers → Add Connection**, pointing Answer URL to `https://apps.sarvam.ai/api/app-runtime/v1/channels/plivo`. |
| **Exotel (BYOT)** | Extra setup required | Requires extra applets in your Exotel App. Keep `SARVAM_EXOTEL_TRANSFER_CONFIGURED=false` in BaatLoop until those applets are tested — BaatLoop disables **Connect Me** automatically if unset. |

Note the **Connection ID** and **Agent Phone Number** (E.164, e.g. `+91804XXXXXXX`) for your backend `.env`.

---

## 6. Webhook Setup & Verification

1. Expose your backend publicly over HTTPS (cloud deploy or `cloudflared tunnel --url http://localhost:8000` for dev).
2. Generate a random token and store it in `backend/.env` as `SARVAM_CALL_WEBHOOK_TOKEN`.
3. Set:
   ```env
   SARVAM_CALL_WEBHOOK_URL=https://<your-backend>/api/v1/webhooks/sarvam/instant-outbound
   ```
   BaatLoop appends `?token=<SARVAM_CALL_WEBHOOK_TOKEN>` (or use a workspace webhook config with `signing_secret` stored in `SARVAM_CALL_WEBHOOK_SECRET` so BaatLoop verifies the `Sarvam-Signature: sha256=<hex>` HMAC-SHA256 header).
4. Endpoint behavior:
   - Accepts `attempt_id`, `status` (`connected` | `no_answer` | `busy` | `failed`), `duration`, `interaction_id`, `failure_reason`, `final_agent_variables`, `interaction_transcript`, `channel_info`.
   - Rejects unauthenticated requests (`401`/`403`) and deduplicates repeated deliveries safely.
   - Does **not** treat `connected` alone as proof of a human transfer; verifies via `final_agent_variables` and (when `SARVAM_ORG_ID`/`WORKSPACE_ID`/`APP_ID` are set) the Sarvam Analytics API (`CALL_TRANSFER` end reason).

---

## 7. Pricing & Credit Guardrails

Per official [Sarvam Voice Agents Pricing](https://docs.sarvam.ai/voice-agents/pricing) (excluding GST):
- **Pay-as-you-go Voice Agent:** ₹3.50/min (billed in 60-second pulses, rounded up).
- **Rent from Sarvam / Vobiz telephony:** ₹0.20 per 30-second pulse.
- **Call Forwarding to PSTN (`call_transfer`):** ₹0.40 per 30-second pulse (forwarded minutes are **not** billed as agent minutes).
- **BYOT telephony:** Free on Sarvam's side (billed directly by Plivo/Exotel/Vobiz).

BaatLoop enforces `SARVAM_MAX_CALL_DURATION_SECONDS=300` and `SARVAM_CALLS_PER_USER_PER_HOUR=5` by default to protect your credit balance.

---

## 8. Backend Environment Variables (`backend/.env`)

```env
ENABLE_LIVE_CALLS=false
SARVAM_VOICE_API_KEY=                # Workspace X-API-Key (falls back to SARVAM_API_KEY if blank)
SARVAM_ORG_ID=
SARVAM_WORKSPACE_ID=
SARVAM_VOICE_AGENT_APP_ID=
SARVAM_VOICE_AGENT_APP_VERSION=1
SARVAM_VOICE_CONNECTION_ID=
SARVAM_AGENT_PHONE_NUMBER=           # E.164 e.g. +91804XXXXXXX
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
```

Never place any of these variables in the frontend `.env`.

---

## 9. Safe Manual Live-Call Test Procedure

1. Complete steps 1–6 in the Sarvam dashboard and publish agent version `1`.
2. Fill the variables above in `backend/.env`, set `SARVAM_VOICE_TRANSFER_ENABLED=true` (only on Vobiz / rented / Plivo / configured Exotel), and set `ENABLE_LIVE_CALLS=true`.
3. Restart FastAPI and verify `GET /api/v1/voice-calls/capabilities` returns `configured: true`, `liveCallsEnabled: true`, and `transferSupported: true`.
4. Open `/app/family`, verify **your own phone number** (developer-controlled SIM #1), and set a test family member's calling phone to **developer-controlled SIM #2**.
5. Tap **Call Now** → choose **Connect Me** → confirm consent → **Start Call**.
6. Answer SIM #2: verify the AI identifies itself as BaatLoop's AI, confirm once verbally, and verify SIM #1 rings and bridges real two-way human audio.
7. Repeat once and **decline** on SIM #2: verify polite hangup and `transferStatus = declined`.
8. Check `/app/calls/:callId` and `DELETE /api/v1/voice-calls/{callId}/content` to confirm transcript/summary deletion works.
9. Set `ENABLE_LIVE_CALLS=false` again if finished testing.
