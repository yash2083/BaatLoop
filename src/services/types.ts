import type {
  AppNotification,
  AudioVariantResult,
  CallAction,
  CallCompanionResult,
  CallRoom,
  CallRoomType,
  CallerPhoneStatus,
  Challenge,
  ChallengePreset,
  ChatActionConfirmResult,
  ChatMessage,
  ChatSession,
  CircleAdminSettings,
  CircleRole,
  ConnectionScore,
  Conversation,
  ConversationMessage,
  ConversationNudge,
  DailyPrompt,
  DictateResult,
  ExtractedFields,
  FamilyCircle,
  FamilyDocument,
  FamilyMember,
  FamilyMemberCallSettings,
  FamilyMemberCallSettingsPatch,
  FamilyMemory,
  FamilyQuest,
  FollowUpSuggestion,
  GenerationLabel,
  Invite,
  InvitePreview,
  LanguageCode,
  LiveKitCapabilities,
  LiveKitTokenResult,
  MemoryApprovalStatus,
  MemoryCategory,
  MemoryCitation,
  MemoryFact,
  MemoryType,
  MemoryVisibility,
  MessageReaction,
  MessageTranslation,
  ModelInfo,
  ModelRunResult,
  NudgeStatus,
  PassSuggestion,
  PostCallNoteResult,
  Profile,
  QuestCategory,
  QuestDifficulty,
  QuestType,
  QuestsDashboard,
  ThreeGenActivity,
  ThreeGenCategory,
  UsageSummary,
  UserSettings,
  VoiceCall,
  VoiceCallCapabilities,
  VoiceCallCreateInput,
  VoiceChain,
  VoiceChainForwardResult,
  VoiceChainSummary,
  WeeklyLearningActivity,
  WeeklyRecap,
  WhatsAppLinkInput,
  WhatsAppLinkStatus,
} from "@/types";

export interface VoiceUpload {
  blob: Blob;
  durationSec: number;
  caption?: string;
  idempotencyKey?: string;
}

/**
 * Everything the UI needs from the backend. The mock (sample data) and HTTP
 * (FastAPI) implementations share this contract, so swapping is a one-line change.
 */
export interface BaatLoopService {
  signUpInstant(email: string, password: string): Promise<{ created: boolean; email: string }>;
  signInDemo(email: string): Promise<{ accessToken: string; refreshToken?: string; expiresIn?: number; email: string }>;
  getProfile(): Promise<Profile>;
  updateProfile(patch: Partial<Omit<Profile, "id">>): Promise<Profile>;

  listCircles(): Promise<FamilyCircle[]>;
  createCircle(name: string): Promise<FamilyCircle>;
  renameCircle(circleId: string, name: string): Promise<FamilyCircle>;
  listMembers(circleId: string): Promise<FamilyMember[]>;
  setMemberRole(circleId: string, memberId: string, role: CircleRole): Promise<void>;
  updateMemberProfileMeta(
    circleId: string,
    memberId: string,
    patch: { relationship?: string | null; generationLabel?: GenerationLabel | null },
  ): Promise<void>;
  removeMember(circleId: string, memberId: string): Promise<void>;
  getAdminSettings(circleId: string): Promise<CircleAdminSettings>;
  updateAdminSettings(circleId: string, patch: Partial<CircleAdminSettings>): Promise<CircleAdminSettings>;

  listInvites(circleId: string): Promise<Invite[]>;
  createInvite(circleId: string): Promise<Invite>;
  revokeInvite(circleId: string, inviteId: string): Promise<void>;
  getInvitePreview(token: string): Promise<InvitePreview>;
  acceptInvite(token: string): Promise<FamilyCircle>;

  listConversations(circleId: string, filter?: string): Promise<Conversation[]>;
  createConversation(
    circleId: string,
    title: string,
    opts?: { conversationType?: string; initialPrompt?: string },
  ): Promise<Conversation>;
  getConversation(conversationId: string): Promise<Conversation | null>;
  suggestFollowUps(conversationId: string): Promise<FollowUpSuggestion>;
  suggestPassMember(conversationId: string): Promise<PassSuggestion>;
  addConversationParticipant(conversationId: string, userId: string, note?: string): Promise<Conversation>;
  listMessages(conversationId: string, opts?: { before?: string }): Promise<ConversationMessage[]>;
  deleteMessage(messageId: string): Promise<void>;
  toggleReaction(messageId: string, reaction: string): Promise<MessageReaction[]>;
  sendTextMessage(
    conversationId: string,
    text: string,
    attachmentName?: string,
    replyToMessageId?: string,
  ): Promise<ConversationMessage>;
  sendVoiceMessage(
    conversationId: string,
    upload: VoiceUpload,
    onProgress?: (fraction: number) => void,
  ): Promise<ConversationMessage>;
  retryMessage(messageId: string): Promise<ConversationMessage>;
  suggestReplies(messageId: string): Promise<string[]>;
  translateMessage(
    messageId: string,
    targetLanguage: LanguageCode,
    style?: "natural" | "literal" | "codemix",
  ): Promise<MessageTranslation>;
  generateAudioVariant(messageId: string, targetLanguage: LanguageCode): Promise<AudioVariantResult>;
  dictateAudio(blob: Blob, languageCode: string): Promise<DictateResult>;
  flagTranslation(messageId: string, languageCode: string): Promise<void>;

  getDailyPrompt(circleId: string, index: number): Promise<DailyPrompt>;
  generateDailyPrompt(circleId: string): Promise<DailyPrompt>;
  getWeeklyRecap(circleId: string): Promise<WeeklyRecap>;
  getChallenge(circleId: string): Promise<Challenge>;
  completeChallengeDay(enrolmentId: string, day: number, conversationId?: string): Promise<Challenge>;
  skipChallengeDay(enrolmentId: string, day: number): Promise<Challenge>;
  setChallengePaused(enrolmentId: string, paused: boolean): Promise<Challenge>;
  restartChallenge(enrolmentId: string): Promise<Challenge>;

  listDocuments(circleId: string): Promise<FamilyDocument[]>;
  uploadDocument(circleId: string, file: File): Promise<FamilyDocument>;
  saveDocumentFields(documentId: string, fields: ExtractedFields): Promise<FamilyDocument>;
  deleteDocument(documentId: string): Promise<void>;

  getSettings(): Promise<UserSettings>;
  updateSettings(patch: Partial<UserSettings>): Promise<UserSettings>;
  listNotifications(): Promise<AppNotification[]>;

  getWhatsAppLink(): Promise<WhatsAppLinkStatus>;
  saveWhatsAppLink(input: WhatsAppLinkInput): Promise<WhatsAppLinkStatus>;
  updateWhatsAppLink(patch: Partial<Omit<WhatsAppLinkInput, "phone">>): Promise<WhatsAppLinkStatus>;
  unlinkWhatsApp(): Promise<void>;
  sendWhatsAppTest(): Promise<void>;

  getVoiceCallCapabilities(): Promise<VoiceCallCapabilities>;
  getCallerPhone(): Promise<CallerPhoneStatus>;
  registerCallerPhone(phone: string): Promise<CallerPhoneStatus>;
  verifyCallerPhone(input: { code?: string; useWhatsapp?: boolean }): Promise<CallerPhoneStatus>;
  updateMemberCallSettings(
    memberId: string,
    patch: FamilyMemberCallSettingsPatch,
  ): Promise<FamilyMemberCallSettings>;
  initiateVoiceCall(input: VoiceCallCreateInput): Promise<VoiceCall>;
  listVoiceCalls(circleId?: string): Promise<VoiceCall[]>;
  getVoiceCall(callId: string): Promise<VoiceCall>;
  cancelVoiceCall(callId: string): Promise<VoiceCall>;
  deleteVoiceCallContent(callId: string): Promise<VoiceCall>;

  getQuestsDashboard(circleId: string, opts?: { questType?: string; category?: string }): Promise<QuestsDashboard>;
  createQuest(
    circleId: string,
    input: {
      title: string;
      description?: string;
      category: QuestCategory;
      instructions?: string[];
      difficulty: QuestDifficulty;
      questType: QuestType;
      pointsReward?: number;
      challengeKind?: string;
      objectiveType?: string;
    },
  ): Promise<FamilyQuest>;
  generateQuest(
    circleId: string,
    input: {
      questType: QuestType;
      category?: QuestCategory;
      difficulty: QuestDifficulty;
      sourceConversationId?: string;
      sourceActivityId?: string;
      contextNote?: string;
    },
  ): Promise<FamilyQuest>;
  joinQuest(questId: string): Promise<FamilyQuest>;
  submitQuestResponse(
    questId: string,
    input: { textResponse?: string; audio?: Blob; durationSec?: number },
  ): Promise<FamilyQuest>;
  startConversationFromQuest(questId: string): Promise<Conversation>;

  listThreeGenActivities(circleId: string): Promise<ThreeGenActivity[]>;
  createThreeGenActivity(
    circleId: string,
    input: {
      question: string;
      category: ThreeGenCategory;
      participantUserIds?: string[];
      allowPartialComparison?: boolean;
      sourceConversationId?: string;
    },
  ): Promise<ThreeGenActivity>;
  getThreeGenActivity(activityId: string): Promise<ThreeGenActivity>;
  submitThreeGenResponse(
    activityId: string,
    input: { responseText?: string; audio?: Blob; durationSec?: number; languageCode?: string },
  ): Promise<ThreeGenActivity>;
  compareThreeGenActivity(activityId: string): Promise<ThreeGenActivity>;
  createFamilyRoundtable(activityId: string): Promise<ThreeGenActivity>;
  createQuestFromActivity(activityId: string): Promise<FamilyQuest>;
  continueActivityInConversation(activityId: string): Promise<Conversation>;

  listModels(): Promise<ModelInfo[]>;
  runModelTest(modelId: string, testCaseId: string, input: string): Promise<ModelRunResult>;
  getUsageSummary(): Promise<UsageSummary>;

  // BaatLoop v4.0: Family Memory Engine, RAG Search, Document Q&A & Ask BaatLoop
  listMemories(
    circleId: string,
    opts?: { category?: MemoryCategory; memoryType?: MemoryType; approvalStatus?: MemoryApprovalStatus; visibility?: MemoryVisibility },
  ): Promise<FamilyMemory[]>;
  getMemory(memoryId: string): Promise<FamilyMemory>;
  createMemory(input: {
    circleId: string;
    title: string;
    content: string;
    memoryType?: MemoryType;
    category?: MemoryCategory;
    originalLanguage?: string;
    visibility?: MemoryVisibility;
    permittedUserIds?: string[];
    facts?: MemoryFact[];
    approveImmediately?: boolean;
  }): Promise<FamilyMemory>;
  extractMemory(input: {
    circleId: string;
    sourceType: string;
    sourceRefId?: string;
    text: string;
    title?: string;
    originalLanguage?: string;
    visibility?: MemoryVisibility;
  }): Promise<FamilyMemory>;
  updateMemory(
    memoryId: string,
    patch: {
      title?: string;
      content?: string;
      memoryType?: MemoryType;
      category?: MemoryCategory;
      visibility?: MemoryVisibility;
      permittedUserIds?: string[];
      isOutdated?: boolean;
    },
  ): Promise<FamilyMemory>;
  approveMemory(
    memoryId: string,
    decision: "approve" | "reject",
    opts?: { visibility?: MemoryVisibility; permittedUserIds?: string[] },
  ): Promise<FamilyMemory>;
  deleteMemory(memoryId: string): Promise<void>;
  searchMemories(input: { circleId: string; query: string; topK?: number; category?: MemoryCategory; documentId?: string }): Promise<MemoryCitation[]>;
  proposeMemoryFromMessage(messageId: string): Promise<FamilyMemory>;
  proposeMemoryFromDocument(documentId: string): Promise<FamilyMemory>;

  listChatSessions(circleId: string): Promise<ChatSession[]>;
  createChatSession(input: { circleId: string; title?: string; selectedLanguage?: string; documentId?: string }): Promise<ChatSession>;
  getChatSession(sessionId: string): Promise<ChatSession>;
  deleteChatSession(sessionId: string): Promise<void>;
  sendChatMessage(
    sessionId: string,
    input: { text: string; languageCode?: string; speakReply?: boolean; allowGeneralFallback?: boolean },
  ): Promise<ChatMessage>;
  sendVoiceChatQuery(input: { sessionId: string; audio: Blob; languageCode?: string; speakReply?: boolean }): Promise<ChatMessage>;
  confirmChatAction(input: {
    circleId: string;
    actionType: "create_family_quest" | "propose_memory" | "create_three_generations_activity";
    payload: Record<string, unknown>;
    messageId?: string;
    actionId?: string;
  }): Promise<ChatActionConfirmResult>;
  dismissChatAction(input: { messageId: string; actionId: string }): Promise<void>;

  // BaatLoop v5.0: Nudges, WebRTC LiveKit Calling, Call Companion, Voice Chains, Ask Grandma, Score
  getCallCapabilities(): Promise<LiveKitCapabilities>;
  listCallRooms(circleId: string): Promise<CallRoom[]>;
  createCallRoom(input: {
    circleId: string;
    title?: string;
    callType: CallRoomType;
    participantUserIds: string[];
    conversationId?: string;
    scheduledFor?: string;
  }): Promise<CallRoom>;
  getCallRoom(roomId: string): Promise<CallRoom>;
  getCallRoomToken(roomId: string): Promise<LiveKitTokenResult>;
  respondToCallRoom(roomId: string, action: CallAction, recordingConsent?: boolean): Promise<CallRoom>;
  getCallCompanion(roomId: string, phase: "before" | "during" | "after", topicHint?: string): Promise<CallCompanionResult>;
  savePostCallNote(
    roomId: string,
    input: { note: string; proposeMemory: boolean; memoryTitle?: string },
  ): Promise<PostCallNoteResult>;

  listNudges(circleId: string): Promise<ConversationNudge[]>;
  generateNudge(circleId: string): Promise<ConversationNudge>;
  updateNudge(nudgeId: string, status: NudgeStatus, snoozeHours?: number): Promise<ConversationNudge>;

  listLearningActivities(circleId: string): Promise<WeeklyLearningActivity[]>;
  generateLearningActivity(input: {
    circleId: string;
    targetMemberId?: string;
    category?: string;
  }): Promise<WeeklyLearningActivity>;
  completeLearningActivity(
    activityId: string,
    input: { answerText?: string; saveAsMemory?: boolean; audio?: Blob },
  ): Promise<WeeklyLearningActivity>;
  skipLearningActivity(activityId: string): Promise<WeeklyLearningActivity>;

  getVoiceChain(conversationId: string): Promise<VoiceChain>;
  forwardMessageInChain(
    messageId: string,
    input: { targetUserIds: string[]; noteQuestion: string; targetConversationId?: string; title?: string },
  ): Promise<VoiceChainForwardResult>;
  summarizeVoiceChain(conversationId: string): Promise<VoiceChainSummary>;

  listChallengePresets(circleId: string): Promise<ChallengePreset[]>;
  getConnectionScore(circleId: string): Promise<ConnectionScore>;
}
