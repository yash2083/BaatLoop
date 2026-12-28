/**
 * FastAPI implementation of BaatLoopService (design.md §10 / prd.md §11).
 * Used automatically once VITE_API_BASE_URL is set.
 */
import { apiRequest, apiUpload, resolveApiUrl } from "@/lib/api/client";
import type { AudioVariantResult, ConversationMessage } from "@/types";
import type { BaatLoopService } from "./types";

const V1 = "/api/v1";

function newIdempotencyKey(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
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

export const httpService: BaatLoopService = {
  getProfile: () => apiRequest(`${V1}/profile`),
  updateProfile: (patch) => apiRequest(`${V1}/profile`, { method: "PATCH", body: patch }),

  listCircles: () => apiRequest(`${V1}/circles`),
  createCircle: (name) => apiRequest(`${V1}/circles`, { method: "POST", body: { name } }),
  renameCircle: (circleId, name) => apiRequest(`${V1}/circles/${circleId}`, { method: "PATCH", body: { name } }),
  listMembers: (circleId) => apiRequest(`${V1}/circles/${circleId}/members`),
  setMemberRole: (circleId, memberId, role) =>
    apiRequest(`${V1}/circles/${circleId}/members/${memberId}`, { method: "PATCH", body: { role } }),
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

  listConversations: (circleId) => apiRequest(`${V1}/circles/${circleId}/conversations`),
  createConversation: (circleId, title) =>
    apiRequest(`${V1}/circles/${circleId}/conversations`, { method: "POST", body: { title } }),
  getConversation: (conversationId) => apiRequest(`${V1}/conversations/${conversationId}`),
  listMessages: async (conversationId) => {
    const rows = await apiRequest<ConversationMessage[]>(`${V1}/conversations/${conversationId}/messages`);
    return rows.map(hydrateMessageUrls);
  },
  sendTextMessage: async (conversationId, text, attachmentName) => {
    const msg = await apiRequest<ConversationMessage>(`${V1}/conversations/${conversationId}/messages/text`, {
      method: "POST",
      headers: { "Idempotency-Key": newIdempotencyKey() },
      body: { text, attachmentName: attachmentName ?? null },
    });
    return hydrateMessageUrls(msg);
  },
  sendVoiceMessage: async (conversationId, upload, onProgress) => {
    const form = new FormData();
    form.append("audio", upload.blob, "voice-message.webm");
    form.append("durationSec", String(Math.round(upload.durationSec)));
    if (upload.caption) form.append("caption", upload.caption);
    const msg = await apiUpload<ConversationMessage>(
      `${V1}/conversations/${conversationId}/messages/voice`,
      form,
      onProgress,
      undefined,
      { "Idempotency-Key": newIdempotencyKey() },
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

  listModels: () => apiRequest(`${V1}/dev/models`),
  runModelTest: (modelId, testCaseId, input) =>
    apiRequest(`${V1}/dev/model-evaluations`, {
      method: "POST",
      body: { modelId, testCaseId, input },
    }),
  getUsageSummary: () => apiRequest(`${V1}/dev/usage`),
};
