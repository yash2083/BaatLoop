/**
 * FastAPI implementation of BaatLoopService (design.md §10). Used automatically
 * once VITE_API_BASE_URL is set. Endpoints not yet in the contract throw a clear error.
 */
import { ApiError, apiRequest, apiUpload } from "@/lib/api/client";
import type { BaatLoopService } from "./types";

const V1 = "/api/v1";

function notInContract(name: string): never {
  throw new ApiError("unknown", `${name} is not part of the backend contract yet.`);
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
  listMessages: (conversationId) => apiRequest(`${V1}/conversations/${conversationId}/messages`),
  sendTextMessage: (conversationId, text, attachmentName) =>
    apiRequest(`${V1}/conversations/${conversationId}/messages/text`, {
      method: "POST",
      body: { text, attachmentName: attachmentName ?? null },
    }),
  sendVoiceMessage: (conversationId, upload, onProgress) => {
    const form = new FormData();
    form.append("audio", upload.blob, "voice-message.webm");
    form.append("durationSec", String(upload.durationSec));
    if (upload.caption) form.append("caption", upload.caption);
    return apiUpload(`${V1}/conversations/${conversationId}/messages/voice`, form, onProgress);
  },
  retryMessage: (messageId) => apiRequest(`${V1}/messages/${messageId}/retry`, { method: "POST" }),
  suggestReplies: (messageId) => apiRequest(`${V1}/messages/${messageId}/suggestions`, { method: "POST" }),

  getDailyPrompt: (circleId, index) => apiRequest(`${V1}/circles/${circleId}/prompt?index=${index}`),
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
  listNotifications: async () => [],

  listModels: async () => notInContract("Model Lab"),
  runModelTest: async () => notInContract("Model Lab"),
};
