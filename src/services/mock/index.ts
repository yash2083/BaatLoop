/**
 * Demo-mode implementation of BaatLoopService. Nothing here leaves the browser.
 * Outputs are samples, never real transcription, translation or model results.
 */
import { getSession, updateSession } from "@/features/session/session";
import { languageName } from "@/lib/languages";
import { formatDuration } from "@/lib/format";
import type {
  Challenge,
  ConversationMessage,
  FamilyCircle,
  FamilyDocument,
  MessageProcessingStatus,
  Profile,
} from "@/types";
import type { BaatLoopService } from "../types";
import { DAILY_PROMPTS, DEMO_AUDIO, YOU_ID, buildChallenge, getDb } from "./db";

const delay = (ms = 320) => new Promise<void>((r) => setTimeout(r, ms));
const clone = <T>(value: T): T => structuredClone(value);

function id(prefix: string): string {
  const db = getDb();
  db.nextId += 1;
  return `${prefix}-${db.nextId}`;
}

function profile(): Profile {
  const s = getSession();
  return {
    id: YOU_ID,
    displayName: s?.displayName || "Arjun",
    avatarUrl: null,
    interfaceLanguage: s?.interfaceLanguage ?? "en-IN",
    preferredSpokenLanguage: s?.preferredSpokenLanguage ?? "en-IN",
  };
}

function findMessage(messageId: string): ConversationMessage {
  for (const list of Object.values(getDb().messages)) {
    const found = list.find((m) => m.id === messageId);
    if (found) return found;
  }
  throw new Error("Message not found");
}

const PIPELINE: MessageProcessingStatus[] = ["queued", "transcribing", "translating", "generating_audio", "ready"];
const STEP_MS = 2200;
const running = new Set<string>();

const SAMPLE_TRANSCRIPT = "Sample transcript — real transcription starts once the backend is connected.";
const SAMPLE_TRANSLATION = "Sample translation — real translation starts once the backend is connected.";

/** Moves a message through the processing steps, filling in sample results as each finishes. */
function advance(messageId: string) {
  if (running.has(messageId) || typeof window === "undefined") return;
  running.add(messageId);
  const tick = () => {
    const m = findMessage(messageId);
    const index = PIPELINE.indexOf(m.processingStatus);
    const next = PIPELINE[index + 1];
    if (index === -1 || !next) {
      running.delete(messageId);
      return;
    }
    if (m.processingStatus === "transcribing" && !m.originalTranscript) {
      m.originalTranscript = SAMPLE_TRANSCRIPT;
    }
    if (m.processingStatus === "translating" && m.translations.length === 0) {
      const own = m.sender.id === YOU_ID;
      const target = own ? "kn-IN" : profile().preferredSpokenLanguage;
      m.translations = [
        {
          id: `${m.id}-tr`,
          languageCode: target,
          languageLabel: languageName(target),
          translatedText:
            m.id === "m5"
              ? "I will make ellu bella for Sankranti. Tell me what you would like."
              : m.id === "m4"
                ? "It rained here today, so I stayed home and thought of all of you."
                : SAMPLE_TRANSLATION,
          status: "ready",
          audioUrl: null,
        },
      ];
    }
    if (m.processingStatus === "generating_audio") {
      for (const t of m.translations) {
        t.audioUrl = DEMO_AUDIO;
        t.audioDurationSec = Math.max(4, Math.round((m.durationSec ?? 8) * 0.8));
      }
    }
    m.processingStatus = next;
    delete m.failedSteps;
    if (next === "ready") running.delete(messageId);
    else window.setTimeout(tick, STEP_MS);
  };
  window.setTimeout(tick, STEP_MS);
}

function touchConversation(m: ConversationMessage) {
  const conv = getDb().conversations.find((c) => c.id === m.conversationId);
  if (!conv) return;
  conv.lastMessage = {
    senderName: "You",
    snippet: m.type === "voice" ? `Voice message · ${formatDuration(m.durationSec ?? 0)}` : (m.textBody ?? ""),
    type: m.type === "voice" ? "voice" : "text",
    createdAt: m.createdAt,
  };
  const db = getDb();
  db.conversations = [conv, ...db.conversations.filter((c) => c.id !== conv.id)];
}

function challengeById(enrolmentId: string): Challenge {
  const found = Object.values(getDb().challenges).find((c) => c.enrolmentId === enrolmentId);
  if (!found) throw new Error("Challenge not found");
  return found;
}

function moveOn(challenge: Challenge, day: number, status: "completed" | "skipped") {
  const current = challenge.days.find((d) => d.day === day);
  if (!current) return;
  current.status = status;
  const next = challenge.days.find((d) => d.status === "upcoming");
  if (next) next.status = "today";
  else challenge.status = "completed";
}

const SAMPLE_OUTPUTS: Record<string, string> = {
  "prompt-generation": "“What is a smell that instantly takes you back to your childhood home?”",
  "transcript-recap":
    "Meera asked whether Arjun has eaten and when he is visiting. Arjun plans to come home for Sankranti; Asha offered to make sesame laddoos.",
  "structured-reply": '{\n  "tone": "warm",\n  "reply": "I would love ellu bella, Amma. Save some for me!",\n  "language": "en-IN"\n}',
  "safe-content": '{\n  "label": "safe",\n  "confidence": 0.98,\n  "categories": []\n}',
  similarity: '{\n  "dimensions": 768,\n  "cosine_similarity": 0.83\n}',
};

function hash(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i += 1) h = (h * 31 + text.charCodeAt(i)) % 9973;
  return h;
}

export const mockService: BaatLoopService = {
  async signUpInstant(email) {
    await delay(120);
    return { created: true, email };
  },
  async signInDemo(email) {
    await delay(120);
    return { accessToken: `demo:${email}`, email };
  },
  async getProfile() {
    await delay(120);
    return profile();
  },
  async updateProfile(patch) {
    await delay();
    const next: Parameters<typeof updateSession>[0] = {};
    if (patch.displayName !== undefined) next.displayName = patch.displayName;
    if (patch.interfaceLanguage !== undefined) next.interfaceLanguage = patch.interfaceLanguage;
    if (patch.preferredSpokenLanguage !== undefined) next.preferredSpokenLanguage = patch.preferredSpokenLanguage;
    updateSession(next);
    return profile();
  },

  async listCircles() {
    await delay(150);
    return clone(getDb().circles);
  },
  async createCircle(name) {
    await delay();
    const db = getDb();
    const circle: FamilyCircle = { id: id("circle"), name, memberCount: 1, role: "owner" };
    db.circles.push(circle);
    db.members[circle.id] = [
      {
        id: YOU_ID,
        displayName: profile().displayName,
        relationship: null,
        preferredLanguage: profile().preferredSpokenLanguage,
        role: "owner",
        lastActiveAt: new Date().toISOString(),
        isYou: true,
      },
    ];
    db.challenges[circle.id] = buildChallenge(circle.id, []);
    return clone(circle);
  },
  async renameCircle(circleId, name) {
    await delay();
    const circle = getDb().circles.find((c) => c.id === circleId);
    if (!circle) throw new Error("Circle not found");
    circle.name = name;
    return clone(circle);
  },
  async listMembers(circleId) {
    await delay();
    const members = clone(getDb().members[circleId] ?? []);
    const me = profile();
    return members.map((m) =>
      m.isYou ? { ...m, displayName: me.displayName, preferredLanguage: me.preferredSpokenLanguage } : m,
    );
  },
  async setMemberRole(circleId, memberId, role) {
    await delay(200);
    const member = getDb().members[circleId]?.find((m) => m.id === memberId);
    if (member) member.role = role;
  },
  async updateMemberProfileMeta(circleId, memberId, patch) {
    await delay(150);
    const member = getDb().members[circleId]?.find((m) => m.id === memberId);
    if (member) {
      if (patch.relationship !== undefined) member.relationship = patch.relationship;
      if (patch.generationLabel !== undefined) member.generationLabel = patch.generationLabel;
    }
  },
  async removeMember(circleId, memberId) {
    await delay();
    const db = getDb();
    db.members[circleId] = (db.members[circleId] ?? []).filter((m) => m.id !== memberId);
    const circle = db.circles.find((c) => c.id === circleId);
    if (circle) circle.memberCount = db.members[circleId]?.length ?? 0;
  },
  async getAdminSettings(circleId) {
    await delay(150);
    const db = getDb();
    db.adminSettings[circleId] ??= { challengeEnabled: true, challengeReminders: false, inviteExpiryDays: 7 };
    return clone(db.adminSettings[circleId]);
  },
  async updateAdminSettings(circleId, patch) {
    await delay(200);
    const db = getDb();
    const current = db.adminSettings[circleId] ?? { challengeEnabled: true, challengeReminders: false, inviteExpiryDays: 7 };
    db.adminSettings[circleId] = { ...current, ...patch };
    return clone(db.adminSettings[circleId]);
  },

  async listInvites(circleId) {
    await delay(200);
    return clone(getDb().invites[circleId] ?? []);
  },
  async createInvite(circleId) {
    await delay(500);
    const db = getDb();
    const days = db.adminSettings[circleId]?.inviteExpiryDays ?? 7;
    const invite = {
      id: id("inv"),
      token: `demo-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + days * 86_400_000).toISOString(),
      maxUses: 5,
      uses: 0,
      status: "active" as const,
    };
    db.invites[circleId] = [invite, ...(db.invites[circleId] ?? [])];
    return clone(invite);
  },
  async revokeInvite(circleId, inviteId) {
    await delay(250);
    const invite = getDb().invites[circleId]?.find((i) => i.id === inviteId);
    if (invite) invite.status = "revoked";
  },
  async getInvitePreview(token) {
    await delay();
    const revoked = Object.values(getDb().invites)
      .flat()
      .some((i) => i.token === token && i.status !== "active");
    return {
      circleName: "The Rao Family",
      invitedBy: "Meera",
      memberNames: ["Meera", "Asha", "Ravi"],
      valid: token.startsWith("demo-") && !revoked,
    };
  },
  async acceptInvite(token) {
    await delay(500);
    if (!token.startsWith("demo-")) throw new Error("Invite is no longer valid");
    const circle = getDb().circles[0];
    if (!circle) throw new Error("Circle not found");
    return clone(circle);
  },

  async listConversations(circleId) {
    await delay();
    return clone(getDb().conversations.filter((c) => c.circleId === circleId));
  },
  async createConversation(circleId, title) {
    await delay();
    const db = getDb();
    const conversation = {
      id: id("conv"),
      circleId,
      title,
      memberIds: (db.members[circleId] ?? []).map((m) => m.id),
      lastMessage: null,
      unreadCount: 0,
    };
    db.conversations.unshift(conversation);
    db.messages[conversation.id] = [];
    return clone(conversation);
  },
  async getConversation(conversationId) {
    await delay(150);
    const found = getDb().conversations.find((c) => c.id === conversationId);
    if (found) found.unreadCount = 0;
    return found ? clone(found) : null;
  },
  async suggestFollowUps() {
    await delay(250);
    return {
      suggestions: [
        "What was your favourite part of that day?",
        "Who else in the family remembers that moment?",
      ],
      bestPick: "What was your favourite part of that day?",
      modelId: "sample",
      rankedBy: "sample",
    };
  },
  async suggestPassMember() {
    await delay(250);
    return {
      suggestedMemberId: null,
      reason: "Connect the backend to get AI-powered Pass the Conversation suggestions.",
      modelId: "sample",
    };
  },
  async addConversationParticipant(conversationId, userId, _note) {
    await delay(200);
    const found = getDb().conversations.find((c) => c.id === conversationId);
    if (!found) throw new Error("Conversation not found");
    if (!found.memberIds.includes(userId)) found.memberIds.push(userId);
    return clone(found);
  },
  async listMessages(conversationId, _opts) {
    await delay(200);
    const list = getDb().messages[conversationId] ?? [];
    for (const m of list) {
      if (m.processingStatus !== "ready" && m.processingStatus !== "partial" && m.processingStatus !== "failed") {
        advance(m.id);
      }
    }
    const me = profile();
    return clone(list).map((m) =>
      m.sender.id === YOU_ID ? { ...m, sender: { ...m.sender, displayName: me.displayName } } : m,
    );
  },
  async deleteMessage(messageId) {
    await delay(120);
    const db = getDb();
    for (const key of Object.keys(db.messages)) {
      db.messages[key] = (db.messages[key] ?? []).filter((m) => m.id !== messageId);
    }
  },
  async toggleReaction(_messageId, reaction) {
    await delay(100);
    return [{ emoji: reaction, count: 1, reactedByMe: true }];
  },
  async sendTextMessage(conversationId, text, attachmentName, replyToMessageId) {
    await delay(350);
    const me = profile();
    const message: ConversationMessage = {
      id: id("m"),
      conversationId,
      sender: { id: YOU_ID, displayName: me.displayName },
      type: "text",
      textBody: text,
      attachmentName: attachmentName ?? null,
      sourceLanguage: me.preferredSpokenLanguage,
      translations: [],
      processingStatus: "ready",
      ...(replyToMessageId ? { replyToMessageId } : {}),
      createdAt: new Date().toISOString(),
    };
    (getDb().messages[conversationId] ??= []).push(message);
    touchConversation(message);
    return clone(message);
  },
  async sendVoiceMessage(conversationId, upload, onProgress) {
    for (let step = 1; step <= 8; step += 1) {
      await delay(160);
      onProgress?.(step / 8);
    }
    const me = profile();
    const message: ConversationMessage = {
      id: id("m"),
      conversationId,
      sender: { id: YOU_ID, displayName: me.displayName },
      type: "voice",
      textBody: upload.caption?.trim() || null,
      originalAudioUrl: URL.createObjectURL(upload.blob),
      durationSec: upload.durationSec,
      originalTranscript: null,
      sourceLanguage: me.preferredSpokenLanguage,
      translations: [],
      processingStatus: "queued",
      createdAt: new Date().toISOString(),
    };
    (getDb().messages[conversationId] ??= []).push(message);
    touchConversation(message);
    advance(message.id);
    return clone(message);
  },
  async retryMessage(messageId) {
    await delay(250);
    const m = findMessage(messageId);
    const steps = m.failedSteps ?? [];
    m.processingStatus = steps.includes("transcript")
      ? "transcribing"
      : steps.includes("translation")
        ? "translating"
        : "generating_audio";
    delete m.failedSteps;
    advance(m.id);
    return clone(m);
  },
  async suggestReplies() {
    await delay(700);
    return [
      "That sounds lovely — I can't wait to be home.",
      "Thank you! Tell me how your day went too.",
      "I'll call this weekend so we can talk properly.",
    ];
  },
  async translateMessage(messageId, targetLanguage) {
    await delay(300);
    const m = findMessage(messageId);
    const tr = {
      id: `${m.id}-${targetLanguage}`,
      languageCode: targetLanguage,
      languageLabel: languageName(targetLanguage),
      translatedText: SAMPLE_TRANSLATION,
      status: "ready" as const,
      audioUrl: null,
    };
    m.translations = [...m.translations.filter((t) => t.languageCode !== targetLanguage), tr];
    return clone(tr);
  },
  async generateAudioVariant(messageId, targetLanguage) {
    await delay(400);
    const m = findMessage(messageId);
    const tr = m.translations.find((t) => t.languageCode === targetLanguage);
    if (tr) {
      tr.audioUrl = DEMO_AUDIO;
      tr.audioDurationSec = 6;
    }
    return { languageCode: targetLanguage, audioUrl: DEMO_AUDIO, audioDurationSec: 6, status: "ready" };
  },
  async dictateAudio(_blob, languageCode) {
    await delay(500);
    return {
      rawTranscript: "um hello amma i will call you on sunday evening",
      polishedText: "Hello Amma, I will call you on Sunday evening.",
      languageCode,
      modelId: "sample-dictate",
    };
  },
  async flagTranslation() {
    await delay(200);
  },

  async getDailyPrompt(_circleId, index) {
    await delay(200);
    const i = ((index % DAILY_PROMPTS.length) + DAILY_PROMPTS.length) % DAILY_PROMPTS.length;
    return { id: `prompt-${i}`, question: DAILY_PROMPTS[i] ?? "" };
  },
  async generateDailyPrompt() {
    await delay(450);
    return {
      id: `ai-prompt-${Date.now()}`,
      question: "What is one family recipe or snack you wish we could cook together this weekend?",
      selectedBy: "sarvam-prism",
      candidatesConsidered: 3,
      aiGenerated: true,
    };
  },
  async getWeeklyRecap(circleId) {
    await delay(450);
    return {
      circleId,
      messageCount: 5,
      summary:
        "Sample recap: Meera checked in on Arjun's plans for Sankranti, Asha offered to make ellu bella, and everyone shared a short update.",
      aiGenerated: true,
      modelId: "sample",
    };
  },
  async getChallenge(circleId) {
    await delay();
    const db = getDb();
    db.challenges[circleId] ??= buildChallenge(circleId, []);
    return clone(db.challenges[circleId]);
  },
  async completeChallengeDay(enrolmentId, day, conversationId) {
    await delay();
    const challenge = challengeById(enrolmentId);
    const target = challenge.days.find((d) => d.day === day);
    if (target && conversationId) target.linkedConversationId = conversationId;
    moveOn(challenge, day, "completed");
    challenge.circleMoments += 1;
    const name = profile().displayName;
    if (!challenge.participantNames.includes(name) && !challenge.participantNames.includes("Arjun")) {
      challenge.participantNames.push(name);
    }
    return clone(challenge);
  },
  async skipChallengeDay(enrolmentId, day) {
    await delay(250);
    const challenge = challengeById(enrolmentId);
    moveOn(challenge, day, "skipped");
    return clone(challenge);
  },
  async setChallengePaused(enrolmentId, paused) {
    await delay(250);
    const challenge = challengeById(enrolmentId);
    if (challenge.status !== "completed") challenge.status = paused ? "paused" : "active";
    return clone(challenge);
  },
  async restartChallenge(enrolmentId) {
    await delay();
    const challenge = challengeById(enrolmentId);
    const fresh = buildChallenge(challenge.circleId, challenge.participantNames);
    fresh.circleMoments = challenge.circleMoments;
    getDb().challenges[challenge.circleId] = fresh;
    return clone(fresh);
  },

  async listDocuments(circleId) {
    await delay();
    return clone(getDb().documents.filter((d) => d.circleId === circleId));
  },
  async uploadDocument(circleId, file) {
    await delay(600);
    const isImage = file.type.startsWith("image/");
    const doc: FamilyDocument = {
      id: id("doc"),
      circleId,
      name: file.name,
      category: "document",
      fileType: isImage ? "image" : file.type === "application/pdf" ? "pdf" : "text",
      uploadedBy: profile().displayName,
      createdAt: new Date().toISOString(),
      status: "processing",
      parsedText: null,
      extracted: null,
      reviewed: false,
    };
    getDb().documents.unshift(doc);
    window.setTimeout(() => {
      doc.status = "ready";
      doc.parsedText = "Sample extracted text — real document reading starts once the backend is connected.";
      doc.extracted = { eventName: "", date: "", time: "", location: "" };
    }, 4000);
    return clone(doc);
  },
  async saveDocumentFields(documentId, fields) {
    await delay();
    const doc = getDb().documents.find((d) => d.id === documentId);
    if (!doc) throw new Error("Document not found");
    doc.extracted = fields;
    doc.reviewed = true;
    return clone(doc);
  },
  async deleteDocument(documentId) {
    await delay(250);
    const db = getDb();
    db.documents = db.documents.filter((d) => d.id !== documentId);
  },

  async getSettings() {
    await delay(200);
    return clone(getDb().settings);
  },
  async updateSettings(patch) {
    await delay(200);
    const db = getDb();
    db.settings = { ...db.settings, ...patch };
    return clone(db.settings);
  },
  async listNotifications() {
    await delay(150);
    return clone(getDb().notifications);
  },

  async getWhatsAppLink() {
    await delay(120);
    return { configured: false, botDisplayNumber: null, linked: false };
  },
  async saveWhatsAppLink(input) {
    await delay(300);
    const tail = input.phone.replace(/\D/g, "").slice(-4) || "0000";
    return {
      configured: false,
      botDisplayNumber: null,
      linked: true,
      phoneMasked: `+********${tail}`,
      defaultCircleId: input.defaultCircleId ?? null,
      defaultConversationId: input.defaultConversationId ?? null,
      preferredLanguage: input.preferredLanguage ?? "en-IN",
      verified: false,
      notificationsEnabled: input.notificationsEnabled ?? true,
      sendVoiceReplies: input.sendVoiceReplies ?? true,
      optedOut: false,
      verificationCode: "123456",
    };
  },
  async updateWhatsAppLink(patch) {
    await delay(150);
    return {
      configured: false,
      linked: true,
      preferredLanguage: patch.preferredLanguage ?? "en-IN",
      notificationsEnabled: patch.notificationsEnabled ?? true,
      sendVoiceReplies: patch.sendVoiceReplies ?? true,
      verified: false,
    };
  },
  async unlinkWhatsApp() {
    await delay(150);
  },
  async sendWhatsAppTest() {
    throw new Error("Connect the backend with Meta WhatsApp Cloud API credentials to send test alerts.");
  },

  async getVoiceCallCapabilities() {
    await delay(120);
    return {
      configured: false,
      liveCallsEnabled: false,
      telephonyProvider: "vobiz",
      transferSupported: false,
      transferBlockReason:
        "Connect the backend with Sarvam Voice Agents (Samvaad) credentials and set SARVAM_VOICE_TRANSFER_ENABLED=true to enable live calls.",
      missingConfig: ["SARVAM_ORG_ID", "SARVAM_WORKSPACE_ID", "SARVAM_VOICE_AGENT_APP_ID", "SARVAM_VOICE_CONNECTION_ID", "SARVAM_AGENT_PHONE_NUMBER"],
      maxDurationSeconds: 300,
      callsPerHourLimit: 5,
      webhookConfigured: false,
      pricingNote: "Sarvam Voice Agents: ₹3.50/min (60s pulse); Vobiz PSTN forwarding: ₹0.40/30s pulse (excl. GST).",
    };
  },
  async getCallerPhone() {
    await delay(100);
    return { linked: false, verified: false, whatsappVerifiedAvailable: false };
  },
  async registerCallerPhone(phone) {
    await delay(200);
    const tail = phone.replace(/\D/g, "").slice(-4) || "0000";
    return {
      linked: true,
      phoneMasked: `+********${tail}`,
      verified: false,
      verificationSource: "otp",
      whatsappVerifiedAvailable: false,
      devVerificationCode: "123456",
    };
  },
  async verifyCallerPhone() {
    await delay(200);
    return { linked: true, phoneMasked: "+********0000", verified: true, verificationSource: "otp", whatsappVerifiedAvailable: false };
  },
  async updateMemberCallSettings(_memberId, patch) {
    await delay(200);
    const tail = (patch.phone ?? "").replace(/\D/g, "").slice(-4);
    return {
      hasPhone: Boolean(tail),
      phoneMasked: tail ? `+********${tail}` : null,
      phoneVerified: false,
      timezone: patch.timezone ?? "Asia/Kolkata",
      callingHoursStart: patch.callingHoursStart ?? "09:00",
      callingHoursEnd: patch.callingHoursEnd ?? "20:00",
      doNotCall: Boolean(patch.doNotCall),
      allowTranscriptRetention: Boolean(patch.allowTranscriptRetention),
      allowRecording: Boolean(patch.allowRecording),
    };
  },
  async initiateVoiceCall() {
    throw new Error("Live calling is disabled in demo mode. Connect the FastAPI backend and Sarvam Voice Agents.");
  },
  async listVoiceCalls() {
    await delay(120);
    return [];
  },
  async getVoiceCall() {
    throw new Error("Call not found in demo mode.");
  },
  async cancelVoiceCall() {
    throw new Error("Live calling is disabled in demo mode.");
  },
  async deleteVoiceCallContent() {
    throw new Error("Live calling is disabled in demo mode.");
  },

  async getQuestsDashboard() {
    await delay(150);
    return { quests: [], collectivePoints: 0, completedCount: 0, weeklyStreak: 0, badges: [] };
  },
  async createQuest(circleId, input) {
    await delay(200);
    return {
      id: id("quest"),
      circleId,
      title: input.title,
      description: input.description ?? "",
      category: input.category,
      instructions: input.instructions ?? ["Share a short response."],
      difficulty: input.difficulty,
      questType: input.questType,
      status: "active",
      pointsReward: input.pointsReward ?? 20,
      aiGenerated: false,
      participants: [],
      responses: [],
      myStatus: "pending",
      createdAt: new Date().toISOString(),
    };
  },
  async generateQuest(circleId, input) {
    await delay(300);
    return {
      id: id("quest"),
      circleId,
      title: "Ask about a favourite childhood festival",
      description: "Sample quest — connect the FastAPI backend for live Sarvam 105B generation.",
      category: input.category ?? "family_traditions",
      instructions: ["Send a voice message.", "Listen to their reply.", "Ask one follow-up."],
      difficulty: input.difficulty,
      questType: input.questType,
      status: "active",
      pointsReward: 20,
      aiGenerated: true,
      participants: [],
      responses: [],
      myStatus: "pending",
      createdAt: new Date().toISOString(),
    };
  },
  async joinQuest(questId) {
    throw new Error(`Demo mode: quest ${questId} unavailable.`);
  },
  async submitQuestResponse(questId) {
    throw new Error(`Demo mode: quest ${questId} unavailable.`);
  },
  async startConversationFromQuest(questId) {
    return mockService.createConversation(getDb().circles[0]?.id ?? "", `Quest ${questId}`);
  },

  async listThreeGenActivities() {
    await delay(150);
    return [];
  },
  async createThreeGenActivity(circleId, input) {
    await delay(200);
    return {
      id: id("tg"),
      circleId,
      question: input.question,
      category: input.category,
      status: "collecting",
      allowPartialComparison: input.allowPartialComparison ?? true,
      participants: [],
      responses: [],
      createdAt: new Date().toISOString(),
    };
  },
  async getThreeGenActivity() {
    throw new Error("Connect the backend for live Three Generations activities.");
  },
  async submitThreeGenResponse() {
    throw new Error("Connect the backend for live Three Generations responses.");
  },
  async compareThreeGenActivity() {
    throw new Error("Connect the backend for live Perspective Map comparisons.");
  },
  async createFamilyRoundtable() {
    throw new Error("Connect the backend for live Family Roundtable narration.");
  },
  async createQuestFromActivity() {
    throw new Error("Connect the backend for live quest creation.");
  },
  async continueActivityInConversation(activityId) {
    return mockService.createConversation(getDb().circles[0]?.id ?? "", `Three Gen ${activityId}`);
  },

  async listModels() {
    await delay(250);
    return clone(getDb().models);
  },
  async runModelTest(modelId, testCaseId, input) {
    const seed = hash(modelId + testCaseId);
    await delay(500 + (seed % 900));
    const output = SAMPLE_OUTPUTS[testCaseId] ?? "Sample output";
    return {
      modelId,
      latencyMs: 380 + (seed % 1400),
      inputTokens: Math.max(8, Math.round(input.length / 4)),
      outputTokens: Math.round(output.length / 4),
      output,
    };
  },
  async getUsageSummary() {
    await delay(200);
    return {
      totalRuns: 0,
      estimatedCreditsSpent: 0,
      creditBudget: 2000,
      creditRemainingEstimate: 2000,
      warningThreshold: 1500,
      reserveThreshold: 100,
      byModel: [],
    };
  },

  async listMemories() {
    return [];
  },
  async getMemory() {
    throw new Error("Connect the backend for live Family Memories.");
  },
  async createMemory() {
    throw new Error("Connect the backend for live Family Memories.");
  },
  async extractMemory() {
    throw new Error("Connect the backend for live memory extraction.");
  },
  async updateMemory() {
    throw new Error("Connect the backend for live Family Memories.");
  },
  async approveMemory() {
    throw new Error("Connect the backend for live Family Memories.");
  },
  async deleteMemory() {
    throw new Error("Connect the backend for live Family Memories.");
  },
  async searchMemories() {
    return [];
  },
  async proposeMemoryFromMessage() {
    throw new Error("Connect the backend to save memories.");
  },
  async proposeMemoryFromDocument() {
    throw new Error("Connect the backend to save document memories.");
  },

  async listChatSessions() {
    return [];
  },
  async createChatSession(input) {
    return {
      id: id("chat"),
      circleId: input.circleId,
      title: input.title ?? "New conversation",
      selectedLanguage: input.selectedLanguage ?? "en-IN",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      messages: [],
    };
  },
  async getChatSession() {
    throw new Error("Connect the backend for Ask BaatLoop.");
  },
  async deleteChatSession() {},
  async sendChatMessage() {
    throw new Error("Connect the backend for Ask BaatLoop.");
  },
  async sendVoiceChatQuery() {
    throw new Error("Connect the backend for voice queries.");
  },
  async confirmChatAction() {
    throw new Error("Connect the backend to confirm actions.");
  },
  async dismissChatAction() {},

  async getCallCapabilities() {
    return {
      provider: "livekit" as const,
      configured: false,
      livekitUrl: null,
      missingEnvVars: ["LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"],
      message: "Connect the backend and add LiveKit credentials for live WebRTC calling.",
    };
  },
  async listCallRooms() {
    return [];
  },
  async createCallRoom() {
    throw new Error("Connect the backend to schedule or start family calls.");
  },
  async getCallRoom() {
    throw new Error("Connect the backend to view call rooms.");
  },
  async getCallRoomToken() {
    throw new Error("LiveKit calling is unavailable in demo mode.");
  },
  async respondToCallRoom() {
    throw new Error("Connect the backend to respond to calls.");
  },
  async getCallCompanion(_roomId, phase) {
    return {
      phase,
      starters: ["How has your week been?", "What is a favourite family meal from childhood?"],
      followUpIdeas: ["Offer to save a story to Family Memories."],
      relatedMemories: [],
      activeQuests: [],
      audioMonitored: false,
    };
  },
  async savePostCallNote() {
    throw new Error("Connect the backend to save post-call notes.");
  },

  async listNudges() {
    return [];
  },
  async generateNudge() {
    throw new Error("Connect the backend for AI conversation nudges.");
  },
  async updateNudge() {
    throw new Error("Connect the backend to update nudges.");
  },

  async listLearningActivities() {
    return [];
  },
  async generateLearningActivity() {
    throw new Error("Connect the backend for Ask Grandma suggestions.");
  },
  async completeLearningActivity() {
    throw new Error("Connect the backend to complete Ask Grandma activities.");
  },
  async skipLearningActivity() {
    throw new Error("Connect the backend to skip Ask Grandma activities.");
  },

  async getVoiceChain(conversationId) {
    return { conversationId, circleId: getDb().circles[0]?.id ?? "", title: "Demo chain", items: [] };
  },
  async forwardMessageInChain() {
    throw new Error("Connect the backend to forward voice messages.");
  },
  async summarizeVoiceChain() {
    return {
      summary: "Connect the backend to summarize voice message chains.",
      followUpQuestion: "What happened next?",
      suggestGroupCall: false,
      groupCallReason: null,
    };
  },

  async listChallengePresets() {
    return [
      { key: "five_minute_connect", title: "5-Minute Connect", description: "Call one family member for a quick check-in.", category: "daily_connection", objectiveType: "call", questType: "daily", difficulty: "easy" },
      { key: "grandmas_stories", title: "Grandma's Stories", description: "Learn one childhood story from an elder.", category: "childhood_stories", objectiveType: "ask_grandma", questType: "weekly", difficulty: "medium" },
      { key: "sunday_family_hour", title: "Sunday Family Hour", description: "Organise a group family conversation.", category: "daily_connection", objectiveType: "group_call", questType: "group", difficulty: "medium" },
      { key: "recipe_exchange", title: "Recipe Exchange", description: "Learn one traditional family recipe.", category: "family_traditions", objectiveType: "recipe", questType: "weekly", difficulty: "medium" },
      { key: "generations_connect", title: "Generations Connect", description: "Ask three generations the same question.", category: "generational_learning", objectiveType: "voice_chain", questType: "group", difficulty: "deep" },
      { key: "just_checking_in", title: "Just Checking In", description: "Reach out without needing a special reason.", category: "daily_connection", objectiveType: "call", questType: "daily", difficulty: "easy" },
    ];
  },
  async getConnectionScore() {
    return {
      weekKey: "2026-W01",
      previousWeekKey: "2025-W52",
      score: 0,
      previousScore: 0,
      delta: 0,
      totalMembers: 1,
      metrics: {
        completedCalls: 0,
        voiceMessagesExchanged: 0,
        membersParticipated: 0,
        activitiesCompleted: 0,
        memoriesContributed: 0,
        chainsForwarded: 0,
      },
      breakdown: {
        membersBreadth: 0,
        completedCalls: 0,
        voiceMessages: 0,
        activitiesCompleted: 0,
        memoriesContributed: 0,
      },
      explanation: "Connect the backend for live Family Connection Score calculations.",
      milestones: [],
    };
  },
};
