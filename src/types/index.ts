/** Shared, backend-agnostic types. The FastAPI backend maps provider payloads into these shapes. */
export type LanguageCode = string;

export type MessageProcessingStatus =
  | "queued"
  | "transcribing"
  | "translating"
  | "generating_audio"
  | "ready"
  | "partial"
  | "failed";

export type CircleRole = "owner" | "admin" | "member";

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
  role: CircleRole;
}

export interface FamilyMemberCallSettings {
  hasPhone: boolean;
  phoneMasked?: string | null;
  phoneVerified?: boolean;
  timezone: string;
  callingHoursStart: string;
  callingHoursEnd: string;
  doNotCall: boolean;
  allowTranscriptRetention: boolean;
  allowRecording: boolean;
}

export interface FamilyMemberCallSettingsPatch {
  phone?: string;
  timezone?: string;
  callingHoursStart?: string;
  callingHoursEnd?: string;
  doNotCall?: boolean;
  allowTranscriptRetention?: boolean;
  allowRecording?: boolean;
}

export interface FamilyMember {
  id: string;
  memberRecordId?: string | null;
  displayName: string;
  avatarUrl?: string | null;
  relationship?: string | null;
  preferredLanguage: LanguageCode;
  role: CircleRole;
  lastActiveAt: string;
  isYou: boolean;
  callSettings?: FamilyMemberCallSettings | null;
}

export interface Invite {
  id: string;
  token: string;
  createdAt: string;
  expiresAt: string;
  maxUses: number;
  uses: number;
  status: "active" | "revoked" | "expired";
}

export interface InvitePreview {
  circleName: string;
  invitedBy: string;
  memberNames: string[];
  valid: boolean;
}

export interface MessageTranslation {
  id: string;
  languageCode: LanguageCode;
  languageLabel: string;
  translatedText: string;
  status: "queued" | "ready" | "failed";
  audioUrl?: string | null;
  audioDurationSec?: number | null;
}

export type FailedStep = "transcript" | "translation" | "audio";

export interface ConversationMessage {
  id: string;
  conversationId: string;
  sender: { id: string; displayName: string; avatarUrl?: string | null };
  type: "voice" | "text" | "system";
  textBody?: string | null;
  attachmentName?: string | null;
  originalAudioUrl?: string | null;
  durationSec?: number | null;
  originalTranscript?: string | null;
  sourceLanguage?: LanguageCode | null;
  translations: MessageTranslation[];
  processingStatus: MessageProcessingStatus;
  failedSteps?: FailedStep[];
  createdAt: string;
}

export interface Conversation {
  id: string;
  circleId: string;
  title: string;
  memberIds: string[];
  lastMessage: {
    senderName: string;
    snippet: string;
    type: "voice" | "text";
    createdAt: string;
  } | null;
  unreadCount: number;
}

export interface DailyPrompt {
  id: string;
  question: string;
  selectedBy?: string;
  candidatesConsidered?: number;
  aiGenerated?: boolean;
}

export interface AudioVariantResult {
  languageCode: LanguageCode;
  audioUrl: string;
  audioDurationSec?: number | null;
  status: string;
}

export type ChallengeDayStatus = "completed" | "skipped" | "today" | "upcoming";

export interface ChallengeDay {
  day: number;
  title: string;
  example: string;
  status: ChallengeDayStatus;
  linkedConversationId?: string | null;
}

export interface Challenge {
  enrolmentId: string;
  circleId: string;
  status: "active" | "paused" | "completed";
  days: ChallengeDay[];
  /** Collective, non-competitive count of moments the whole circle has shared. */
  circleMoments: number;
  participantNames: string[];
}

export interface ExtractedFields {
  eventName: string;
  date: string;
  time: string;
  location: string;
}

export interface FamilyDocument {
  id: string;
  circleId: string;
  name: string;
  category: "document" | "media" | "moment";
  fileType: "pdf" | "image" | "audio" | "video" | "text";
  uploadedBy: string;
  createdAt: string;
  status: "processing" | "ready" | "failed";
  parsedText?: string | null;
  extracted?: ExtractedFields | null;
  reviewed: boolean;
}

export interface UserSettings {
  defaultOutgoingLanguage: LanguageCode;
  translationStyle: "natural" | "literal";
  autoTranslatedAudio: boolean;
  defaultVoice: string;
  playbackSpeed: number;
  profileVisibility: "circle" | "admins";
  notifyNewMessages: boolean;
  notifyChallenge: boolean;
  quietHoursEnabled: boolean;
  quietFrom: string;
  quietTo: string;
}

export interface CircleAdminSettings {
  challengeEnabled: boolean;
  challengeReminders: boolean;
  inviteExpiryDays: number;
}

export type ModelType = "chat" | "decision" | "embedding";

export interface ModelInfo {
  id: string;
  name: string;
  family: string;
  type: ModelType;
  access: "enabled" | "not_enabled";
  providerStatus: "operational" | "degraded";
}

export interface ModelRunResult {
  modelId: string;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  output: string;
}

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  conversationId?: string | null;
}

export interface DictateResult {
  rawTranscript: string;
  polishedText: string;
  languageCode: LanguageCode;
  modelId: string;
}

export interface WeeklyRecap {
  circleId: string;
  messageCount: number;
  summary: string;
  aiGenerated: boolean;
  modelId: string | null;
}

export interface UsageSummary {
  totalRuns: number;
  estimatedCreditsSpent: number;
  creditBudget: number;
  creditRemainingEstimate: number;
  warningThreshold: number;
  reserveThreshold: number;
  byModel: { modelId: string; runs: number; estimatedCredits: number }[];
}

export interface WhatsAppLinkStatus {
  configured: boolean;
  botDisplayNumber?: string | null;
  linked: boolean;
  phoneMasked?: string;
  defaultCircleId?: string | null;
  defaultConversationId?: string | null;
  preferredLanguage?: LanguageCode;
  verified?: boolean;
  notificationsEnabled?: boolean;
  sendVoiceReplies?: boolean;
  optedOut?: boolean;
  verificationCode?: string;
}

export interface WhatsAppLinkInput {
  phone: string;
  defaultCircleId?: string | null;
  defaultConversationId?: string | null;
  preferredLanguage?: LanguageCode;
  notificationsEnabled?: boolean;
  sendVoiceReplies?: boolean;
}

export type CallMode = "connect_me" | "ai_checkin";

export type VoiceCallStatus =
  | "preparing"
  | "submitted"
  | "calling"
  | "connected"
  | "transferring"
  | "transferred"
  | "completed"
  | "no_answer"
  | "busy"
  | "failed"
  | "cancelled"
  | "transfer_unsuccessful";

export type TransferStatus =
  | "not_applicable"
  | "not_attempted"
  | "pending_verification"
  | "succeeded"
  | "declined"
  | "failed"
  | "unverified";

export interface VoiceCallCapabilities {
  configured: boolean;
  liveCallsEnabled: boolean;
  telephonyProvider: string;
  transferSupported: boolean;
  transferBlockReason?: string | null;
  missingConfig: string[];
  maxDurationSeconds: number;
  callsPerHourLimit: number;
  webhookConfigured: boolean;
  pricingNote: string;
}

export interface CallerPhoneStatus {
  linked: boolean;
  phoneMasked?: string | null;
  verified: boolean;
  verificationSource?: string | null;
  whatsappVerifiedAvailable: boolean;
  whatsappPhoneMasked?: string | null;
  devVerificationCode?: string | null;
}

export interface VoiceCallCreateInput {
  familyMemberId: string;
  callMode: CallMode;
  preferredLanguage: LanguageCode;
  callPurpose: string;
  initialContext?: string;
  conversationId?: string | null;
  confirmAuthorized: boolean;
  confirmTransferPhone: boolean;
  allowTranscriptRetention: boolean;
}

export interface TranscriptTurn {
  role: string;
  text: string;
}

export interface VoiceCall {
  id: string;
  circleId: string;
  conversationId?: string | null;
  familyMemberId?: string | null;
  recipientName: string;
  recipientPhoneMasked?: string | null;
  callerPhoneMasked?: string | null;
  callMode: CallMode;
  sarvamAttemptId?: string | null;
  sarvamInteractionId?: string | null;
  agentId?: string | null;
  agentVersion?: number | null;
  preferredLanguage: LanguageCode;
  callPurpose: string;
  initialContext?: string | null;
  status: VoiceCallStatus;
  transferStatus: TransferStatus;
  durationSeconds?: number | null;
  transcriptAvailable: boolean;
  transcript?: TranscriptTurn[] | null;
  summary?: string | null;
  failureReason?: string | null;
  retentionConsent: boolean;
  initiatedAt: string;
  completedAt?: string | null;
  createdAt: string;
}
