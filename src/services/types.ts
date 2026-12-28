import type {
  AppNotification,
  AudioVariantResult,
  CallerPhoneStatus,
  Challenge,
  CircleAdminSettings,
  CircleRole,
  Conversation,
  ConversationMessage,
  DailyPrompt,
  DictateResult,
  ExtractedFields,
  FamilyCircle,
  FamilyDocument,
  FamilyMember,
  FamilyMemberCallSettings,
  FamilyMemberCallSettingsPatch,
  Invite,
  InvitePreview,
  LanguageCode,
  MessageTranslation,
  ModelInfo,
  ModelRunResult,
  Profile,
  UsageSummary,
  UserSettings,
  VoiceCall,
  VoiceCallCapabilities,
  VoiceCallCreateInput,
  WeeklyRecap,
  WhatsAppLinkInput,
  WhatsAppLinkStatus,
} from "@/types";

export interface VoiceUpload {
  blob: Blob;
  durationSec: number;
  caption?: string;
}

/**
 * Everything the UI needs from the backend. The mock (sample data) and HTTP
 * (FastAPI) implementations share this contract, so swapping is a one-line change.
 */
export interface BaatLoopService {
  getProfile(): Promise<Profile>;
  updateProfile(patch: Partial<Omit<Profile, "id">>): Promise<Profile>;

  listCircles(): Promise<FamilyCircle[]>;
  createCircle(name: string): Promise<FamilyCircle>;
  renameCircle(circleId: string, name: string): Promise<FamilyCircle>;
  listMembers(circleId: string): Promise<FamilyMember[]>;
  setMemberRole(circleId: string, memberId: string, role: CircleRole): Promise<void>;
  removeMember(circleId: string, memberId: string): Promise<void>;
  getAdminSettings(circleId: string): Promise<CircleAdminSettings>;
  updateAdminSettings(circleId: string, patch: Partial<CircleAdminSettings>): Promise<CircleAdminSettings>;

  listInvites(circleId: string): Promise<Invite[]>;
  createInvite(circleId: string): Promise<Invite>;
  revokeInvite(circleId: string, inviteId: string): Promise<void>;
  getInvitePreview(token: string): Promise<InvitePreview>;
  acceptInvite(token: string): Promise<FamilyCircle>;

  listConversations(circleId: string): Promise<Conversation[]>;
  createConversation(circleId: string, title: string): Promise<Conversation>;
  getConversation(conversationId: string): Promise<Conversation | null>;
  listMessages(conversationId: string): Promise<ConversationMessage[]>;
  sendTextMessage(conversationId: string, text: string, attachmentName?: string): Promise<ConversationMessage>;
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

  listModels(): Promise<ModelInfo[]>;
  runModelTest(modelId: string, testCaseId: string, input: string): Promise<ModelRunResult>;
  getUsageSummary(): Promise<UsageSummary>;
}
