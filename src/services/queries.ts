import { queryOptions } from "@tanstack/react-query";
import type { ConversationMessage } from "@/types";
import { service } from "./index";

const PENDING = new Set(["queued", "transcribing", "translating", "generating_audio"]);

export function isProcessing(m: ConversationMessage): boolean {
  return PENDING.has(m.processingStatus);
}

export const profileQuery = () => queryOptions({ queryKey: ["profile"], queryFn: () => service.getProfile() });

export const circlesQuery = () => queryOptions({ queryKey: ["circles"], queryFn: () => service.listCircles() });

export const membersQuery = (circleId: string) =>
  queryOptions({ queryKey: ["members", circleId], queryFn: () => service.listMembers(circleId) });

export const invitesQuery = (circleId: string) =>
  queryOptions({ queryKey: ["invites", circleId], queryFn: () => service.listInvites(circleId) });

export const adminSettingsQuery = (circleId: string) =>
  queryOptions({ queryKey: ["admin-settings", circleId], queryFn: () => service.getAdminSettings(circleId) });

export const conversationsQuery = (circleId: string, filter?: string) =>
  queryOptions({
    queryKey: ["conversations", circleId, filter ?? "all"],
    queryFn: () => service.listConversations(circleId, filter),
  });

export const conversationQuery = (conversationId: string) =>
  queryOptions({ queryKey: ["conversation", conversationId], queryFn: () => service.getConversation(conversationId) });

export const messagesQuery = (conversationId: string) =>
  queryOptions({
    queryKey: ["messages", conversationId],
    queryFn: () => service.listMessages(conversationId),
    // Poll faster while processing; keep threads fresh every 5s when tab is visible.
    refetchInterval: (query) => (query.state.data?.some(isProcessing) ? 1200 : 5000),
    refetchIntervalInBackground: false,
  });

export const promptQuery = (circleId: string, index: number) =>
  queryOptions({ queryKey: ["prompt", circleId, index], queryFn: () => service.getDailyPrompt(circleId, index) });

export const challengeQuery = (circleId: string) =>
  queryOptions({ queryKey: ["challenge", circleId], queryFn: () => service.getChallenge(circleId) });

export const documentsQuery = (circleId: string) =>
  queryOptions({
    queryKey: ["documents", circleId],
    queryFn: () => service.listDocuments(circleId),
    refetchInterval: (query) => (query.state.data?.some((d) => d.status === "processing") ? 1500 : false),
  });

export const settingsQuery = () => queryOptions({ queryKey: ["settings"], queryFn: () => service.getSettings() });

export const notificationsQuery = () =>
  queryOptions({ queryKey: ["notifications"], queryFn: () => service.listNotifications() });

export const modelsQuery = () => queryOptions({ queryKey: ["models"], queryFn: () => service.listModels() });

export const usageQuery = () => queryOptions({ queryKey: ["usage"], queryFn: () => service.getUsageSummary() });

export const whatsappLinkQuery = () =>
  queryOptions({ queryKey: ["whatsapp-link"], queryFn: () => service.getWhatsAppLink() });

const ACTIVE_CALL_STATUSES = new Set(["preparing", "submitted", "calling", "connected", "transferring"]);

export const voiceCallCapabilitiesQuery = () =>
  queryOptions({ queryKey: ["voice-call-capabilities"], queryFn: () => service.getVoiceCallCapabilities() });

export const callerPhoneQuery = () =>
  queryOptions({ queryKey: ["caller-phone"], queryFn: () => service.getCallerPhone() });

export const voiceCallsQuery = (circleId: string) =>
  queryOptions({ queryKey: ["voice-calls", circleId], queryFn: () => service.listVoiceCalls(circleId) });

export const voiceCallQuery = (callId: string) =>
  queryOptions({
    queryKey: ["voice-call", callId],
    queryFn: () => service.getVoiceCall(callId),
    refetchInterval: (query) =>
      query.state.data && ACTIVE_CALL_STATUSES.has(query.state.data.status) ? 2500 : false,
  });

export const questsDashboardQuery = (circleId: string, questType?: string, category?: string) =>
  queryOptions({
    queryKey: ["quests", circleId, questType ?? "all", category ?? "all"],
    queryFn: () =>
      service.getQuestsDashboard(circleId, {
        ...(questType ? { questType } : {}),
        ...(category ? { category } : {}),
      }),
  });

export const threeGenActivitiesQuery = (circleId: string) =>
  queryOptions({
    queryKey: ["three-generations", circleId],
    queryFn: () => service.listThreeGenActivities(circleId),
  });

export const threeGenActivityQuery = (activityId: string) =>
  queryOptions({
    queryKey: ["three-generation", activityId],
    queryFn: () => service.getThreeGenActivity(activityId),
  });

export const memoriesQuery = (
  circleId: string,
  opts?: { category?: string; approvalStatus?: string; visibility?: string },
) =>
  queryOptions({
    queryKey: ["memories", circleId, opts?.category ?? "all", opts?.approvalStatus ?? "all", opts?.visibility ?? "all"],
    queryFn: () =>
      service.listMemories(circleId, {
        ...(opts?.category ? { category: opts.category as never } : {}),
        ...(opts?.approvalStatus ? { approvalStatus: opts.approvalStatus as never } : {}),
        ...(opts?.visibility ? { visibility: opts.visibility as never } : {}),
      }),
  });

export const chatSessionsQuery = (circleId: string) =>
  queryOptions({
    queryKey: ["chat-sessions", circleId],
    queryFn: () => service.listChatSessions(circleId),
  });

export const chatSessionQuery = (sessionId: string) =>
  queryOptions({
    queryKey: ["chat-session", sessionId],
    queryFn: () => service.getChatSession(sessionId),
  });

// BaatLoop v5.0 queries
export const callCapabilitiesQuery = () =>
  queryOptions({ queryKey: ["call-capabilities"], queryFn: () => service.getCallCapabilities() });

export const callRoomsQuery = (circleId: string) =>
  queryOptions({
    queryKey: ["call-rooms", circleId],
    queryFn: () => service.listCallRooms(circleId),
    refetchInterval: (q) =>
      q.state.data?.some((r) => r.status === "ringing" || r.status === "active") ? 4000 : 6000,
  });

export const nudgesQuery = (circleId: string) =>
  queryOptions({ queryKey: ["nudges", circleId], queryFn: () => service.listNudges(circleId) });

export const learningActivitiesQuery = (circleId: string) =>
  queryOptions({ queryKey: ["learning", circleId], queryFn: () => service.listLearningActivities(circleId) });

export const voiceChainQuery = (conversationId: string) =>
  queryOptions({
    queryKey: ["voice-chain", conversationId],
    queryFn: () => service.getVoiceChain(conversationId),
    refetchInterval: (query) =>
      query.state.data?.items?.some((item) => item.processingStatus && PENDING.has(item.processingStatus)) ? 2000 : false,
    refetchIntervalInBackground: false,
  });

export const challengePresetsQuery = (circleId: string) =>
  queryOptions({ queryKey: ["challenge-presets", circleId], queryFn: () => service.listChallengePresets(circleId) });

export const connectionScoreQuery = (circleId: string) =>
  queryOptions({ queryKey: ["connection-score", circleId], queryFn: () => service.getConnectionScore(circleId) });
