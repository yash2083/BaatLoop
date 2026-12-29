/**
 * FastAPI implementation of BaatLoopService (design.md §10 / prd.md §11).
 * Used automatically once VITE_API_BASE_URL is set.
 */
import { apiRequest, apiUpload, resolveApiUrl } from "@/lib/api/client";
import type {
  AudioVariantResult,
  ChatMessage,
  ChatSession,
  ConversationMessage,
  FamilyMemory,
  FamilyQuest,
  ThreeGenActivity,
  VoiceChain,
  WeeklyLearningActivity,
} from "@/types";
import type { BaatLoopService } from "./types";

const V1 = "/api/v1";

function newIdempotencyKey(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function hydrateQuestUrls(q: FamilyQuest): FamilyQuest {
  return {
    ...q,
    responses: q.responses.map((r) => ({ ...r, audioUrl: resolveApiUrl(r.audioUrl) })),
  };
}

function hydrateThreeGenUrls(a: ThreeGenActivity): ThreeGenActivity {
  return {
    ...a,
    responses: a.responses.map((r) => ({ ...r, originalAudioUrl: resolveApiUrl(r.originalAudioUrl) })),
    roundtable: a.roundtable
      ? { ...a.roundtable, narrationAudioUrl: resolveApiUrl(a.roundtable.narrationAudioUrl) }
      : null,
  };
}

function hydrateMessageUrls(msg: ConversationMessage): ConversationMessage {
  return {
    ...msg,
    originalAudioUrl: resolveApiUrl(msg.originalAudioUrl),
    translations: msg.translations.map((t) => ({
      ...t,
      audioUrl: resolveApiUrl(t.audioUrl),
    })),
  };
}

function hydrateMemoryUrls(mem: FamilyMemory): FamilyMemory {
  return { ...mem, sourceAudioUrl: resolveApiUrl(mem.sourceAudioUrl) };
}

function hydrateChatMessageUrls(msg: ChatMessage): ChatMessage {
  return { ...msg, audioUrl: resolveApiUrl(msg.audioUrl) };
}

function hydrateChatSessionUrls(s: ChatSession): ChatSession {
  return { ...s, messages: (s.messages ?? []).map(hydrateChatMessageUrls) };
}

function hydrateVoiceChainUrls(chain: VoiceChain): VoiceChain {
  return { ...chain, items: chain.items.map((item) => ({ ...item, audioUrl: resolveApiUrl(item.audioUrl) })) };
}

function hydrateLearningUrls(a: WeeklyLearningActivity): WeeklyLearningActivity {
  return { ...a, answerAudioUrl: resolveApiUrl(a.answerAudioUrl) };
}

export const httpService: BaatLoopService = {
  signUpInstant: (email, password) =>
    apiRequest(`${V1}/auth/signup`, { method: "POST", body: { email, password } }),
  signInDemo: (email) =>
    apiRequest(`${V1}/auth/demo-login`, { method: "POST", body: { email } }),
  getProfile: () => apiRequest(`${V1}/profile`),
  updateProfile: (patch) => apiRequest(`${V1}/profile`, { method: "PATCH", body: patch }),

  listCircles: () => apiRequest(`${V1}/circles`),
  createCircle: (name) => apiRequest(`${V1}/circles`, { method: "POST", body: { name } }),
  renameCircle: (circleId, name) => apiRequest(`${V1}/circles/${circleId}`, { method: "PATCH", body: { name } }),
  listMembers: (circleId) => apiRequest(`${V1}/circles/${circleId}/members`),
  setMemberRole: (circleId, memberId, role) =>
    apiRequest(`${V1}/circles/${circleId}/members/${memberId}`, { method: "PATCH", body: { role } }),
  updateMemberProfileMeta: (circleId, memberId, patch) =>
    apiRequest(`${V1}/circles/${circleId}/members/${memberId}/profile`, { method: "PATCH", body: patch }),
  removeMember: (circleId, memberId) =>
    apiRequest(`${V1}/circles/${circleId}/members/${memberId}`, { method: "DELETE" }),
  getAdminSettings: (circleId) => apiRequest(`${V1}/circles/${circleId}/settings`),
  updateAdminSettings: (circleId, patch) =>
    apiRequest(`${V1}/circles/${circleId}/settings`, { method: "PATCH", body: patch }),

  listInvites: (circleId) => apiRequest(`${V1}/circles/${circleId}/invites`),
  createInvite: (circleId) => apiRequest(`${V1}/circles/${circleId}/invites`, { method: "POST" }),
  revokeInvite: (circleId, inviteId) =>
    apiRequest(`${V1}/circles/${circleId}/invites/${inviteId}`, { method: "DELETE" }),
  getInvitePreview: (token) => apiRequest(`${V1}/invites/${encodeURIComponent(token)}`),
  acceptInvite: (token) => apiRequest(`${V1}/invites/${encodeURIComponent(token)}/accept`, { method: "POST" }),

  listConversations: (circleId, filter) =>
    apiRequest(`${V1}/circles/${circleId}/conversations${filter ? `?filter=${encodeURIComponent(filter)}` : ""}`),
  createConversation: (circleId, title, opts) =>
    apiRequest(`${V1}/circles/${circleId}/conversations`, {
      method: "POST",
      body: { title, conversationType: opts?.conversationType ?? "relay", initialPrompt: opts?.initialPrompt ?? null },
    }),
  getConversation: (conversationId) => apiRequest(`${V1}/conversations/${conversationId}`),
  suggestFollowUps: (conversationId) => apiRequest(`${V1}/conversations/${conversationId}/follow-ups`, { method: "POST" }),
  suggestPassMember: (conversationId) =>
    apiRequest(`${V1}/conversations/${conversationId}/pass-suggestion`, { method: "POST" }),
  addConversationParticipant: (conversationId, userId, note) =>
    apiRequest(`${V1}/conversations/${conversationId}/participants`, {
      method: "POST",
      body: { userId, ...(note ? { note } : {}) },
    }),
  listMessages: async (conversationId, opts) => {
    const qs = opts?.before
      ? `?before=${encodeURIComponent(opts.before)}&limit=50`
      : `?latest=true&limit=100`;
    const rows = await apiRequest<ConversationMessage[]>(`${V1}/conversations/${conversationId}/messages${qs}`);
    return rows.map(hydrateMessageUrls);
  },
  deleteMessage: (messageId) => apiRequest(`${V1}/messages/${messageId}`, { method: "DELETE" }),
  toggleReaction: (messageId, reaction) =>
    apiRequest(`${V1}/messages/${messageId}/reactions`, { method: "POST", body: { reaction } }),
  sendTextMessage: async (conversationId, text, attachmentName, replyToMessageId) => {
    const msg = await apiRequest<ConversationMessage>(`${V1}/conversations/${conversationId}/messages/text`, {
      method: "POST",
      headers: { "Idempotency-Key": newIdempotencyKey() },
      body: {
        text,
        attachmentName: attachmentName ?? null,
        ...(replyToMessageId ? { replyToMessageId } : {}),
      },
    });
    return hydrateMessageUrls(msg);
  },
  sendVoiceMessage: async (conversationId, upload, onProgress) => {
    const mime = (upload.blob.type || "audio/webm").split(";")[0]?.trim().toLowerCase() ?? "audio/webm";
    const ext =
      mime === "audio/mp4" || mime === "audio/m4a"
        ? "m4a"
        : mime === "audio/ogg"
          ? "ogg"
          : mime === "audio/mpeg" || mime === "audio/mp3"
            ? "mp3"
            : mime === "audio/wav" || mime === "audio/x-wav"
              ? "wav"
              : mime === "audio/aac"
                ? "aac"
                : "webm";
    const form = new FormData();
    form.append("audio", upload.blob, `voice-message.${ext}`);
    form.append("durationSec", String(Math.min(180, Math.round(upload.durationSec))));
    if (upload.caption) form.append("caption", upload.caption);
    const msg = await apiUpload<ConversationMessage>(
      `${V1}/conversations/${conversationId}/messages/voice`,
      form,
      onProgress,
      undefined,
      { "Idempotency-Key": upload.idempotencyKey || newIdempotencyKey() },
    );
    return hydrateMessageUrls(msg);
  },
  retryMessage: async (messageId) => {
    const msg = await apiRequest<ConversationMessage>(`${V1}/messages/${messageId}/retry`, { method: "POST" });
    return hydrateMessageUrls(msg);
  },
  suggestReplies: (messageId) => apiRequest(`${V1}/messages/${messageId}/suggestions`, { method: "POST" }),
  translateMessage: (messageId, targetLanguage, style = "natural") =>
    apiRequest(`${V1}/messages/${messageId}/translate`, {
      method: "POST",
      body: { targetLanguage, style },
    }),
  generateAudioVariant: async (messageId, targetLanguage) => {
    const res = await apiRequest<AudioVariantResult>(`${V1}/messages/${messageId}/audio-variant`, {
      method: "POST",
      body: { targetLanguage },
    });
    return { ...res, audioUrl: resolveApiUrl(res.audioUrl) ?? res.audioUrl };
  },
  dictateAudio: (blob, languageCode) => {
    const form = new FormData();
    form.append("audio", blob, "dictation.webm");
    form.append("languageCode", languageCode);
    return apiUpload(`${V1}/dictate`, form);
  },
  flagTranslation: async (messageId, languageCode) => {
    await apiRequest(`${V1}/messages/${messageId}/translations/flag`, {
      method: "POST",
      body: { targetLanguage: languageCode },
    });
  },

  getDailyPrompt: (circleId, index) => apiRequest(`${V1}/circles/${circleId}/prompt?index=${index}`),
  generateDailyPrompt: (circleId) =>
    apiRequest(`${V1}/circles/${circleId}/prompt/generate`, { method: "POST" }),
  getWeeklyRecap: (circleId) => apiRequest(`${V1}/circles/${circleId}/recap`),
  getChallenge: (circleId) => apiRequest(`${V1}/challenge?circleId=${circleId}`),
  completeChallengeDay: (enrolmentId, day, conversationId) =>
    apiRequest(`${V1}/challenge/${enrolmentId}/complete`, {
      method: "POST",
      body: { day, conversationId: conversationId ?? null },
    }),
  skipChallengeDay: (enrolmentId, day) =>
    apiRequest(`${V1}/challenge/${enrolmentId}/skip`, { method: "POST", body: { day } }),
  setChallengePaused: (enrolmentId, paused) =>
    apiRequest(`${V1}/challenge/${enrolmentId}`, { method: "PATCH", body: { paused } }),
  restartChallenge: (enrolmentId) => apiRequest(`${V1}/challenge`, { method: "POST", body: { enrolmentId } }),

  listDocuments: (circleId) => apiRequest(`${V1}/documents?circleId=${circleId}`),
  uploadDocument: (circleId, file) => {
    const form = new FormData();
    form.append("file", file);
    form.append("circleId", circleId);
    return apiUpload(`${V1}/documents`, form);
  },
  saveDocumentFields: (documentId, fields) =>
    apiRequest(`${V1}/documents/${documentId}`, { method: "PATCH", body: fields }),
  deleteDocument: (documentId) => apiRequest(`${V1}/documents/${documentId}`, { method: "DELETE" }),

  getSettings: () => apiRequest(`${V1}/settings/privacy`),
  updateSettings: (patch) => apiRequest(`${V1}/settings/privacy`, { method: "PATCH", body: patch }),
  listNotifications: () => apiRequest(`${V1}/notifications`),

  getWhatsAppLink: () => apiRequest(`${V1}/whatsapp/link`),
  saveWhatsAppLink: (input) => apiRequest(`${V1}/whatsapp/link`, { method: "POST", body: input }),
  updateWhatsAppLink: (patch) => apiRequest(`${V1}/whatsapp/link`, { method: "PATCH", body: patch }),
  unlinkWhatsApp: () => apiRequest(`${V1}/whatsapp/link`, { method: "DELETE" }),
  sendWhatsAppTest: async () => {
    await apiRequest(`${V1}/whatsapp/notify-test`, { method: "POST" });
  },

  getVoiceCallCapabilities: () => apiRequest(`${V1}/voice-calls/capabilities`),
  getCallerPhone: () => apiRequest(`${V1}/voice-calls/phone`),
  registerCallerPhone: (phone) => apiRequest(`${V1}/voice-calls/phone`, { method: "POST", body: { phone } }),
  verifyCallerPhone: (input) => apiRequest(`${V1}/voice-calls/phone/verify`, { method: "POST", body: input }),
  updateMemberCallSettings: (memberId, patch) =>
    apiRequest(`${V1}/family-members/${memberId}/call-settings`, { method: "PATCH", body: patch }),
  initiateVoiceCall: (input) => apiRequest(`${V1}/voice-calls`, { method: "POST", body: input }),
  listVoiceCalls: (circleId) =>
    apiRequest(`${V1}/voice-calls${circleId ? `?circleId=${encodeURIComponent(circleId)}` : ""}`),
  getVoiceCall: (callId) => apiRequest(`${V1}/voice-calls/${callId}`),
  cancelVoiceCall: (callId) => apiRequest(`${V1}/voice-calls/${callId}/cancel`, { method: "POST" }),
  deleteVoiceCallContent: (callId) => apiRequest(`${V1}/voice-calls/${callId}/content`, { method: "DELETE" }),

  getQuestsDashboard: async (circleId, opts) => {
    const q = new URLSearchParams();
    if (opts?.questType) q.set("questType", opts.questType);
    if (opts?.category) q.set("category", opts.category);
    const qs = q.toString() ? `?${q.toString()}` : "";
    const res = await apiRequest<{
      quests: FamilyQuest[];
      collectivePoints: number;
      completedCount: number;
      weeklyStreak: number;
      badges: string[];
    }>(`${V1}/circles/${circleId}/quests${qs}`);
    return { ...res, quests: res.quests.map(hydrateQuestUrls) };
  },
  createQuest: async (circleId, input) =>
    hydrateQuestUrls(await apiRequest<FamilyQuest>(`${V1}/circles/${circleId}/quests`, { method: "POST", body: input })),
  generateQuest: async (circleId, input) =>
    hydrateQuestUrls(
      await apiRequest<FamilyQuest>(`${V1}/circles/${circleId}/quests/generate`, { method: "POST", body: input }),
    ),
  joinQuest: async (questId) =>
    hydrateQuestUrls(await apiRequest<FamilyQuest>(`${V1}/quests/${questId}/join`, { method: "POST" })),
  submitQuestResponse: async (questId, input) => {
    const form = new FormData();
    if (input.textResponse) form.append("textResponse", input.textResponse);
    if (input.audio) form.append("audio", input.audio, "quest-voice.webm");
    form.append("durationSec", String(Math.round(input.durationSec ?? 0)));
    return hydrateQuestUrls(await apiUpload<FamilyQuest>(`${V1}/quests/${questId}/responses`, form));
  },
  startConversationFromQuest: (questId) =>
    apiRequest(`${V1}/quests/${questId}/start-conversation`, { method: "POST" }),

  listThreeGenActivities: async (circleId) => {
    const rows = await apiRequest<ThreeGenActivity[]>(`${V1}/circles/${circleId}/three-generations`);
    return rows.map(hydrateThreeGenUrls);
  },
  createThreeGenActivity: async (circleId, input) =>
    hydrateThreeGenUrls(
      await apiRequest<ThreeGenActivity>(`${V1}/circles/${circleId}/three-generations`, { method: "POST", body: input }),
    ),
  getThreeGenActivity: async (activityId) =>
    hydrateThreeGenUrls(await apiRequest<ThreeGenActivity>(`${V1}/three-generations/${activityId}`)),
  submitThreeGenResponse: async (activityId, input) => {
    const form = new FormData();
    if (input.responseText) form.append("responseText", input.responseText);
    if (input.audio) form.append("audio", input.audio, "perspective-answer.webm");
    if (input.languageCode) form.append("languageCode", input.languageCode);
    form.append("durationSec", String(Math.round(input.durationSec ?? 0)));
    return hydrateThreeGenUrls(
      await apiUpload<ThreeGenActivity>(`${V1}/three-generations/${activityId}/responses`, form),
    );
  },
  compareThreeGenActivity: async (activityId) =>
    hydrateThreeGenUrls(
      await apiRequest<ThreeGenActivity>(`${V1}/three-generations/${activityId}/compare`, { method: "POST" }),
    ),
  createFamilyRoundtable: async (activityId) =>
    hydrateThreeGenUrls(
      await apiRequest<ThreeGenActivity>(`${V1}/three-generations/${activityId}/roundtable`, { method: "POST" }),
    ),
  createQuestFromActivity: async (activityId) =>
    hydrateQuestUrls(
      await apiRequest<FamilyQuest>(`${V1}/three-generations/${activityId}/next-quest`, { method: "POST" }),
    ),
  continueActivityInConversation: (activityId) =>
    apiRequest(`${V1}/three-generations/${activityId}/continue-conversation`, { method: "POST" }),

  listModels: () => apiRequest(`${V1}/dev/models`),
  runModelTest: (modelId, testCaseId, input) =>
    apiRequest(`${V1}/dev/model-evaluations`, {
      method: "POST",
      body: { modelId, testCaseId, input },
    }),
  getUsageSummary: () => apiRequest(`${V1}/dev/usage`),

  listMemories: async (circleId, opts) => {
    const q = new URLSearchParams({ circleId });
    if (opts?.category) q.set("category", opts.category);
    if (opts?.memoryType) q.set("memoryType", opts.memoryType);
    if (opts?.approvalStatus) q.set("approvalStatus", opts.approvalStatus);
    if (opts?.visibility) q.set("visibility", opts.visibility);
    const rows = await apiRequest<FamilyMemory[]>(`${V1}/memories?${q.toString()}`);
    return rows.map(hydrateMemoryUrls);
  },
  getMemory: async (memoryId) => hydrateMemoryUrls(await apiRequest<FamilyMemory>(`${V1}/memories/${memoryId}`)),
  createMemory: async (input) =>
    hydrateMemoryUrls(await apiRequest<FamilyMemory>(`${V1}/memories`, { method: "POST", body: input })),
  extractMemory: async (input) =>
    hydrateMemoryUrls(await apiRequest<FamilyMemory>(`${V1}/memories/extract`, { method: "POST", body: input })),
  updateMemory: async (memoryId, patch) =>
    hydrateMemoryUrls(await apiRequest<FamilyMemory>(`${V1}/memories/${memoryId}`, { method: "PATCH", body: patch })),
  approveMemory: async (memoryId, decision, opts) =>
    hydrateMemoryUrls(
      await apiRequest<FamilyMemory>(`${V1}/memories/${memoryId}/approve`, {
        method: "POST",
        body: { decision, ...opts },
      }),
    ),
  deleteMemory: (memoryId) => apiRequest(`${V1}/memories/${memoryId}`, { method: "DELETE" }),
  searchMemories: (input) => apiRequest(`${V1}/memories/search`, { method: "POST", body: input }),
  proposeMemoryFromMessage: async (messageId) =>
    hydrateMemoryUrls(await apiRequest<FamilyMemory>(`${V1}/messages/${messageId}/propose-memory`, { method: "POST" })),
  proposeMemoryFromDocument: async (documentId) =>
    hydrateMemoryUrls(await apiRequest<FamilyMemory>(`${V1}/documents/${documentId}/propose-memory`, { method: "POST" })),

  listChatSessions: async (circleId) => {
    const rows = await apiRequest<ChatSession[]>(`${V1}/chat/sessions?circleId=${encodeURIComponent(circleId)}`);
    return rows.map(hydrateChatSessionUrls);
  },
  createChatSession: async (input) =>
    hydrateChatSessionUrls(await apiRequest<ChatSession>(`${V1}/chat/sessions`, { method: "POST", body: input })),
  getChatSession: async (sessionId) =>
    hydrateChatSessionUrls(await apiRequest<ChatSession>(`${V1}/chat/sessions/${sessionId}`)),
  deleteChatSession: (sessionId) => apiRequest(`${V1}/chat/sessions/${sessionId}`, { method: "DELETE" }),
  sendChatMessage: async (sessionId, input) =>
    hydrateChatMessageUrls(
      await apiRequest<ChatMessage>(`${V1}/chat/sessions/${sessionId}/messages`, { method: "POST", body: input }),
    ),
  sendVoiceChatQuery: async (input) => {
    const form = new FormData();
    form.append("sessionId", input.sessionId);
    if (input.languageCode) form.append("languageCode", input.languageCode);
    form.append("speakReply", String(input.speakReply ?? true));
    form.append("audio", input.audio, "ask-query.webm");
    return hydrateChatMessageUrls(await apiUpload<ChatMessage>(`${V1}/chat/voice-query`, form));
  },
  confirmChatAction: (input) => apiRequest(`${V1}/chat/actions/confirm`, { method: "POST", body: input }),
  dismissChatAction: async (input) => {
    await apiRequest(`${V1}/chat/actions/dismiss`, { method: "POST", body: input });
  },

  getCallCapabilities: () => apiRequest(`${V1}/calls/capabilities`),
  listCallRooms: (circleId) => apiRequest(`${V1}/calls/rooms?circleId=${encodeURIComponent(circleId)}`),
  createCallRoom: (input) => apiRequest(`${V1}/calls/rooms`, { method: "POST", body: input }),
  getCallRoom: (roomId) => apiRequest(`${V1}/calls/rooms/${roomId}`),
  getCallRoomToken: (roomId) => apiRequest(`${V1}/calls/rooms/${roomId}/token`, { method: "POST" }),
  respondToCallRoom: (roomId, action, recordingConsent) =>
    apiRequest(`${V1}/calls/rooms/${roomId}/respond`, {
      method: "POST",
      body: { action, ...(recordingConsent !== undefined ? { recordingConsent } : {}) },
    }),
  getCallCompanion: (roomId, phase, topicHint) =>
    apiRequest(`${V1}/calls/rooms/${roomId}/companion`, {
      method: "POST",
      body: { phase, ...(topicHint ? { topicHint } : {}) },
    }),
  savePostCallNote: (roomId, input) =>
    apiRequest(`${V1}/calls/rooms/${roomId}/post-call-note`, { method: "POST", body: input }),

  listNudges: (circleId) => apiRequest(`${V1}/nudges?circleId=${encodeURIComponent(circleId)}`),
  generateNudge: (circleId) => apiRequest(`${V1}/nudges/generate`, { method: "POST", body: { circleId } }),
  updateNudge: (nudgeId, status, snoozeHours) =>
    apiRequest(`${V1}/nudges/${nudgeId}`, {
      method: "PATCH",
      body: { status, ...(snoozeHours !== undefined ? { snoozeHours } : {}) },
    }),

  listLearningActivities: async (circleId) => {
    const rows = await apiRequest<WeeklyLearningActivity[]>(`${V1}/learning?circleId=${encodeURIComponent(circleId)}`);
    return rows.map(hydrateLearningUrls);
  },
  generateLearningActivity: async (input) =>
    hydrateLearningUrls(await apiRequest<WeeklyLearningActivity>(`${V1}/learning/generate`, { method: "POST", body: input })),
  completeLearningActivity: async (activityId, input) => {
    const form = new FormData();
    if (input.answerText) form.append("answerText", input.answerText);
    form.append("saveAsMemory", String(Boolean(input.saveAsMemory)));
    if (input.audio) form.append("audio", input.audio, "learning-answer.webm");
    return hydrateLearningUrls(await apiUpload<WeeklyLearningActivity>(`${V1}/learning/${activityId}/complete`, form));
  },
  skipLearningActivity: async (activityId) =>
    hydrateLearningUrls(await apiRequest<WeeklyLearningActivity>(`${V1}/learning/${activityId}/skip`, { method: "POST" })),

  getVoiceChain: async (conversationId) =>
    hydrateVoiceChainUrls(await apiRequest<VoiceChain>(`${V1}/chains/${conversationId}`)),
  forwardMessageInChain: (messageId, input) =>
    apiRequest(`${V1}/chains/messages/${messageId}/forward`, { method: "POST", body: input }),
  summarizeVoiceChain: (conversationId) =>
    apiRequest(`${V1}/chains/${conversationId}/summary`, { method: "POST" }),

  listChallengePresets: (circleId) => apiRequest(`${V1}/circles/${circleId}/challenge-presets`),
  getConnectionScore: (circleId) => apiRequest(`${V1}/connection/score?circleId=${encodeURIComponent(circleId)}`),
};
