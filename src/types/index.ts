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

export type GenerationLabel = "grandparent" | "parent" | "young_adult" | "child" | "other";

export interface FamilyMember {
  id: string;
  memberRecordId?: string | null;
  displayName: string;
  avatarUrl?: string | null;
  relationship?: string | null;
  generationLabel?: GenerationLabel | null;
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
  style?: string;
  status: "queued" | "ready" | "failed";
  audioUrl?: string | null;
  audioDurationSec?: number | null;
}

export type FailedStep = "transcript" | "translation" | "audio";

export interface MessageReaction {
  emoji: string;
  count: number;
  reactedByMe: boolean;
}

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
  reactions?: MessageReaction[];
  processingStatus: MessageProcessingStatus;
  failedSteps?: FailedStep[];
  replyToMessageId?: string | null;
  forwardedFromMessageId?: string | null;
  chainNote?: string | null;
  createdAt: string;
}

export interface Conversation {
  id: string;
  circleId: string;
  title: string;
  conversationType?: string;
  status?: string;
  linkedQuestId?: string | null;
  linkedActivityId?: string | null;
  memberIds: string[];
  languages?: LanguageCode[];
  lastMessage: {
    senderName: string;
    snippet: string;
    type: "voice" | "text";
    createdAt: string;
  } | null;
  unreadCount: number;
  unanswered?: boolean;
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
  visibility?: MemoryVisibility;
  extractionStatus?: string;
  pageCount?: number | null;
  summary?: string | null;
  downloadUrl?: string | null;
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
  trackConnectionActivity?: boolean;
  nudgeFrequency?: "daily" | "weekly" | "off";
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

// ---------------------------------------------------------------------------
// BaatLoop v3.0: Relay Follow-ups, Family Quests, Three Generations
// ---------------------------------------------------------------------------
export interface FollowUpSuggestion {
  suggestions: string[];
  bestPick: string;
  modelId: string;
  rankedBy: string;
}

export interface PassSuggestion {
  suggestedMemberId?: string | null;
  suggestedMemberName?: string | null;
  relationship?: string | null;
  reason: string;
  suggestedMessage?: string | null;
  modelId: string;
}

export type QuestCategory =
  | "childhood_stories"
  | "family_traditions"
  | "daily_connection"
  | "generational_learning"
  | "family_trivia"
  | "creativity_activities";
export type QuestType = "daily" | "weekly" | "group" | "individual";
export type QuestDifficulty = "easy" | "medium" | "deep";

export interface QuestParticipant {
  userId: string;
  displayName: string;
  participationStatus: string;
  completionStatus: string;
  pointsEarned: number;
  completedAt?: string | null;
}

export interface QuestResponse {
  id: string;
  userId: string;
  senderName: string;
  textResponse?: string | null;
  audioUrl?: string | null;
  durationSec?: number | null;
  transcript?: string | null;
  languageCode: LanguageCode;
  linkedConversationId?: string | null;
  createdAt: string;
}

export interface FamilyQuest {
  id: string;
  circleId: string;
  title: string;
  description: string;
  category: QuestCategory;
  instructions: string[];
  difficulty: QuestDifficulty;
  questType: QuestType;
  status: string;
  dueDate?: string | null;
  pointsReward: number;
  aiGenerated: boolean;
  createdByModel?: string | null;
  sourceConversationId?: string | null;
  sourceActivityId?: string | null;
  sourceMemoryIds?: string[];
  challengeKind?: string;
  verificationSource?: string;
  objectiveType?: string | null;
  linkedRoomId?: string | null;
  participants: QuestParticipant[];
  responses: QuestResponse[];
  myStatus: string;
  createdAt: string;
}

export interface QuestsDashboard {
  quests: FamilyQuest[];
  collectivePoints: number;
  completedCount: number;
  weeklyStreak: number;
  badges: string[];
}

export type ThreeGenCategory =
  | "childhood_memories"
  | "love_relationships"
  | "career_ambitions"
  | "happiness_and_life"
  | "family_traditions"
  | "technology_society"
  | "parenting_education"
  | "festivals_celebrations"
  | "life_lessons"
  | "dreams_aspirations"
  | "custom";

export interface GenerationParticipant {
  userId: string;
  displayName: string;
  relationship?: string | null;
  generationLabel?: GenerationLabel | null;
  preferredLanguage: LanguageCode;
  responseStatus: string;
}

export interface GenerationResponse {
  id: string;
  userId: string;
  displayName: string;
  relationship?: string | null;
  generationLabel?: GenerationLabel | null;
  responseText?: string | null;
  originalAudioUrl?: string | null;
  durationSec?: number | null;
  transcript?: string | null;
  originalLanguage: LanguageCode;
  translatedText?: string | null;
  createdAt: string;
}

export interface PerspectiveComparison {
  sharedThemes: string[];
  differences: string[];
  highlights: string[];
  summary: string;
  suggestedFollowupQuestion?: string | null;
  modelId: string;
  generatedAt: string;
}

export interface FamilyRoundtable {
  id: string;
  title: string;
  script: string;
  narrationAudioUrl?: string | null;
  narrationLanguage: LanguageCode;
  narrationDurationSec?: number | null;
  ttsModel?: string | null;
  status: string;
  nextQuestSuggestion?: string | null;
  createdAt: string;
}

export interface ThreeGenActivity {
  id: string;
  circleId: string;
  question: string;
  category: ThreeGenCategory;
  status: string;
  allowPartialComparison: boolean;
  sourceConversationId?: string | null;
  participants: GenerationParticipant[];
  responses: GenerationResponse[];
  comparison?: PerspectiveComparison | null;
  roundtable?: FamilyRoundtable | null;
  createdAt: string;
  completedAt?: string | null;
}

// ---------------------------------------------------------------------------
// BaatLoop v4.0: Family Memory Engine, Hybrid RAG & Ask BaatLoop Chatbot
// ---------------------------------------------------------------------------
export type MemoryType = "episodic" | "semantic" | "procedural";
export type MemoryCategory = "recipe" | "tradition" | "story" | "event" | "person" | "fact" | "document" | "other";
export type MemoryVisibility = "private" | "selected" | "circle";
export type MemoryApprovalStatus = "pending" | "approved" | "rejected";

export interface MemoryFact {
  field: string;
  value: string;
  sourceQuote: string;
}

export interface MemoryRevision {
  id: string;
  revisionNumber: number;
  previousTitle: string;
  newTitle: string;
  previousContent: string;
  newContent: string;
  modifiedBy?: string | null;
  changedAt: string;
}

export interface FamilyMemory {
  id: string;
  circleId: string;
  sourceId?: string | null;
  sourceType: string;
  sourceTitle?: string | null;
  sourceAudioUrl?: string | null;
  title: string;
  content: string;
  facts: MemoryFact[];
  memoryType: MemoryType;
  category: MemoryCategory;
  contributorId: string;
  contributorName: string;
  originalLanguage: string;
  visibility: MemoryVisibility;
  approvalStatus: MemoryApprovalStatus;
  confidence: number;
  isActive: boolean;
  isOutdated: boolean;
  revisionNumber: number;
  permittedUserIds: string[];
  revisions: MemoryRevision[];
  createdAt: string;
  updatedAt: string;
}

export interface MemoryCitation {
  chunkId: string;
  memoryId?: string | null;
  documentId?: string | null;
  sourceId?: string | null;
  title: string;
  snippet: string;
  category: string;
  sourceType: string;
  contributorName: string;
  originalLanguage: string;
  pageNumber?: number | null;
  isOutdated?: boolean;
  score: number;
  createdAt: string;
}

export interface ChatActionPreview {
  actionId: string;
  actionType: "create_family_quest" | "propose_memory" | "create_three_generations_activity";
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  status?: "pending" | "approved" | "dismissed";
  createdId?: string | null;
  redirectTo?: string | null;
}

export interface ChatMessage {
  id: string;
  sessionId: string;
  role: "user" | "assistant";
  content: string;
  audioUrl?: string | null;
  audioDurationSec?: number | null;
  responseLanguage: string;
  evidenceStatus: string;
  sourceMemories: MemoryCitation[];
  supportingDocuments: MemoryCitation[];
  suggestedQuestions: string[];
  suggestedActions: ChatActionPreview[];
  ttsUnavailableReason?: string | null;
  createdAt: string;
}

export interface ChatSession {
  id: string;
  circleId: string;
  title: string;
  selectedLanguage: string;
  documentId?: string | null;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface ChatActionConfirmResult {
  actionType: string;
  createdId: string;
  title: string;
  redirectTo: string;
}

// ---------------------------------------------------------------------------
// BaatLoop v5.0: Nudges, LiveKit WebRTC Calling, Companion, Chains, Ask Grandma, Score
// ---------------------------------------------------------------------------
export type NudgeFrequency = "daily" | "weekly" | "off";
export type NudgeStatus = "active" | "dismissed" | "completed" | "saved" | "snoozed";

export interface ConversationNudge {
  id: string;
  circleId: string;
  targetMemberId?: string | null;
  targetMemberName?: string | null;
  relatedMemoryId?: string | null;
  relatedMemoryTitle?: string | null;
  title: string;
  reason: string;
  suggestedQuestion: string;
  nudgeType: string;
  status: NudgeStatus;
  snoozedUntil?: string | null;
  aiGenerated: boolean;
  createdAt: string;
}

export type CallRoomType = "audio" | "video" | "group";
export type CallRoomStatus = "scheduled" | "ringing" | "active" | "ended" | "missed" | "declined" | "cancelled";
export type CallAction = "accept" | "decline" | "join" | "leave" | "end" | "cancel" | "mark_missed";

export interface LiveKitCapabilities {
  provider: "livekit";
  configured: boolean;
  livekitUrl?: string | null;
  missingEnvVars: string[];
  message: string;
}

export interface CallRoomParticipant {
  userId: string;
  displayName: string;
  inviteStatus: string;
  joinedAt?: string | null;
  leftAt?: string | null;
}

export interface CallRoom {
  id: string;
  circleId: string;
  createdBy: string;
  conversationId?: string | null;
  title: string;
  callType: CallRoomType;
  livekitRoomName: string;
  status: CallRoomStatus;
  scheduledFor?: string | null;
  startedAt?: string | null;
  endedAt?: string | null;
  durationSeconds?: number | null;
  recordingConsentAll: boolean;
  aiCompanionNotes?: string | null;
  participants: CallRoomParticipant[];
  createdAt: string;
}

export interface LiveKitTokenResult {
  token: string;
  url: string;
  roomName: string;
  expiresAt: number;
}

export interface CallCompanionResult {
  phase: "before" | "during" | "after";
  starters: string[];
  followUpIdeas: string[];
  relatedMemories: { id: string; title: string; snippet: string; contributorName: string }[];
  activeQuests: string[];
  audioMonitored: boolean;
}

export interface PostCallNoteResult {
  roomId: string;
  noteSaved: boolean;
  proposedMemoryId?: string | null;
}

export interface VoiceChainItem {
  id: string;
  senderId: string;
  senderName: string;
  type: "voice" | "text";
  textBody?: string | null;
  audioUrl?: string | null;
  durationSec?: number | null;
  sourceLanguage: string;
  transcript?: string | null;
  translatedText?: string | null;
  replyToMessageId?: string | null;
  forwardedFromMessageId?: string | null;
  chainNote?: string | null;
  addressedToUserId?: string | null;
  addressedToName?: string | null;
  processingStatus?: MessageProcessingStatus;
  createdAt: string;
}

export interface VoiceChain {
  conversationId: string;
  circleId: string;
  title: string;
  items: VoiceChainItem[];
}

export interface VoiceChainForwardResult {
  conversationId: string;
  messageId: string;
  recipientsAdded: string[];
  noteQuestion?: string | null;
}

export interface VoiceChainSummary {
  summary: string;
  followUpQuestion: string;
  suggestGroupCall: boolean;
  groupCallReason?: string | null;
}

export interface WeeklyLearningActivity {
  id: string;
  circleId: string;
  weekKey: string;
  targetMemberId?: string | null;
  targetMemberName?: string | null;
  relatedMemoryId?: string | null;
  relatedMemoryTitle?: string | null;
  category: string;
  question: string;
  reason: string;
  status: "active" | "completed" | "skipped";
  answerText?: string | null;
  answerAudioUrl?: string | null;
  answerTranscript?: string | null;
  savedMemoryId?: string | null;
  aiGenerated: boolean;
  createdAt: string;
  completedAt?: string | null;
}

export interface ChallengePreset {
  key: string;
  title: string;
  description: string;
  category: QuestCategory;
  objectiveType: string;
  questType: QuestType;
  difficulty: QuestDifficulty;
}

export interface ConnectionMilestone {
  key: string;
  label: string;
  achieved: boolean;
}

export interface ConnectionScore {
  weekKey: string;
  previousWeekKey: string;
  score: number;
  previousScore: number;
  delta: number;
  totalMembers: number;
  metrics: {
    completedCalls: number;
    voiceMessagesExchanged: number;
    membersParticipated: number;
    activitiesCompleted: number;
    memoriesContributed: number;
    chainsForwarded: number;
  };
  breakdown: {
    membersBreadth: number;
    completedCalls: number;
    voiceMessages: number;
    activitiesCompleted: number;
    memoriesContributed: number;
  };
  explanation: string;
  milestones: ConnectionMilestone[];
}
