/**
 * Synthetic sample data for demo mode. Everything here is fictional.
 * The store is created lazily in the browser and resets on reload.
 */
import type {
  AppNotification,
  Challenge,
  CircleAdminSettings,
  Conversation,
  ConversationMessage,
  FamilyCircle,
  FamilyDocument,
  FamilyMember,
  Invite,
  ModelInfo,
  UserSettings,
} from "@/types";

/** Marks audio that exists only as a silent sample in demo mode. */
export const DEMO_AUDIO = "demo:sample";
export const YOU_ID = "u-arjun";

export const CHALLENGE_PROMPTS: { title: string; example: string }[] = [
  {
    title: "Send a voice message to someone in your family.",
    example: "A quick “thinking of you” in your own language is plenty.",
  },
  {
    title: "Ask a parent about a favourite childhood memory.",
    example: "“What game did you play most when you were ten?”",
  },
  {
    title: "Learn something new from a grandparent.",
    example: "A saying, a song, or how they met their best friend.",
  },
  {
    title: "Share one small moment from today.",
    example: "The chai that turned out perfect, or the view from your window.",
  },
  {
    title: "Reconnect with a relative you have not spoken to recently.",
    example: "A short hello is enough to open the door again.",
  },
  {
    title: "Ask a family member to teach you a recipe, phrase or skill.",
    example: "“How do you get the rasam to taste like that?”",
  },
  {
    title: "Plan a family call together.",
    example: "Suggest a time this weekend that suits everyone.",
  },
];

export const DAILY_PROMPTS = [
  "What is one small thing that made you smile today?",
  "Which family meal do you miss the most right now?",
  "What is a song that reminds you of home?",
  "What did you learn this week that surprised you?",
  "Who in the family would you like to hear a story from?",
];

export interface MockDb {
  circles: FamilyCircle[];
  members: Record<string, FamilyMember[]>;
  conversations: Conversation[];
  messages: Record<string, ConversationMessage[]>;
  invites: Record<string, Invite[]>;
  challenges: Record<string, Challenge>;
  documents: FamilyDocument[];
  settings: UserSettings;
  adminSettings: Record<string, CircleAdminSettings>;
  notifications: AppNotification[];
  models: ModelInfo[];
  nextId: number;
}

function ago(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

function freshChallenge(circleId: string, completed: number, names: string[]): Challenge {
  return {
    enrolmentId: `enrol-${circleId}`,
    circleId,
    status: "active",
    circleMoments: completed === 0 ? 0 : 9,
    participantNames: names,
    days: CHALLENGE_PROMPTS.map((p, i) => ({
      day: i + 1,
      title: p.title,
      example: p.example,
      status: i < completed ? "completed" : i === completed ? "today" : "upcoming",
    })),
  };
}

export function buildChallenge(circleId: string, names: string[]): Challenge {
  return freshChallenge(circleId, 0, names);
}

function seed(): MockDb {
  const meera = { id: "u-meera", displayName: "Meera" };
  const arjun = { id: YOU_ID, displayName: "Arjun" };
  const asha = { id: "u-asha", displayName: "Asha" };
  const ravi = { id: "u-ravi", displayName: "Ravi" };

  const messages: Record<string, ConversationMessage[]> = {
    "conv-home": [
      {
        id: "m1",
        conversationId: "conv-home",
        sender: meera,
        type: "voice",
        originalAudioUrl: DEMO_AUDIO,
        durationSec: 14,
        originalTranscript: "ನಮಸ್ಕಾರ, ಹೇಗಿದ್ದೀಯ? ಇವತ್ತು ಊಟ ಮಾಡಿದ್ಯಾ? ಮನೆಗೆ ಯಾವಾಗ ಬರ್ತೀಯ?",
        sourceLanguage: "kn-IN",
        translations: [
          {
            id: "m1-en",
            languageCode: "en-IN",
            languageLabel: "English",
            translatedText: "Hello, how are you? Did you eat today? When are you coming home?",
            status: "ready",
            audioUrl: DEMO_AUDIO,
            audioDurationSec: 11,
          },
        ],
        processingStatus: "ready",
        createdAt: ago(60 * 26),
      },
      {
        id: "m2",
        conversationId: "conv-home",
        sender: arjun,
        type: "text",
        textBody: "Hello Amma! I'm well, and yes, I ate — dal and rice. I'm hoping to come home for Sankranti.",
        sourceLanguage: "en-IN",
        translations: [
          {
            id: "m2-kn",
            languageCode: "kn-IN",
            languageLabel: "Kannada",
            translatedText: "ನಮಸ್ಕಾರ ಅಮ್ಮ! ನಾನು ಚೆನ್ನಾಗಿದ್ದೀನಿ, ಊಟ ಮಾಡಿದೆ — ಬೇಳೆ ಮತ್ತು ಅನ್ನ. ಸಂಕ್ರಾಂತಿಗೆ ಮನೆಗೆ ಬರಬೇಕು ಅಂತ ಇದ್ದೀನಿ.",
            status: "ready",
          },
        ],
        processingStatus: "ready",
        createdAt: ago(60 * 25),
      },
      {
        id: "m3",
        conversationId: "conv-home",
        sender: asha,
        type: "voice",
        originalAudioUrl: DEMO_AUDIO,
        durationSec: 9,
        originalTranscript: "अर्जुन बेटा, संक्रांति पर ज़रूर आना। मैं तिल के लड्डू बनाऊँगी।",
        sourceLanguage: "hi-IN",
        translations: [
          {
            id: "m3-en",
            languageCode: "en-IN",
            languageLabel: "English",
            translatedText: "Arjun dear, do come for Sankranti. I will make sesame laddoos.",
            status: "ready",
            audioUrl: null,
          },
        ],
        processingStatus: "partial",
        failedSteps: ["audio"],
        createdAt: ago(60 * 5),
      },
      {
        id: "m4",
        conversationId: "conv-home",
        sender: ravi,
        type: "voice",
        originalAudioUrl: DEMO_AUDIO,
        durationSec: 21,
        originalTranscript: null,
        sourceLanguage: "te-IN",
        translations: [],
        processingStatus: "failed",
        failedSteps: ["transcript", "translation", "audio"],
        createdAt: ago(60 * 3),
      },
      {
        id: "m5",
        conversationId: "conv-home",
        sender: meera,
        type: "voice",
        originalAudioUrl: DEMO_AUDIO,
        durationSec: 17,
        originalTranscript: "ಸಂಕ್ರಾಂತಿಗೆ ಎಳ್ಳು ಬೆಲ್ಲ ಮಾಡ್ತೀನಿ. ನಿನಗೆ ಏನು ಬೇಕು ಹೇಳು.",
        sourceLanguage: "kn-IN",
        translations: [],
        processingStatus: "translating",
        createdAt: ago(4),
      },
    ],
    "conv-recipes": [
      {
        id: "m10",
        conversationId: "conv-recipes",
        sender: asha,
        type: "text",
        textBody: "आज मैंने दादी वाली कढ़ी बनाई। सबको बहुत पसंद आई!",
        sourceLanguage: "hi-IN",
        translations: [
          {
            id: "m10-en",
            languageCode: "en-IN",
            languageLabel: "English",
            translatedText: "Today I made Grandma's kadhi. Everyone loved it!",
            status: "ready",
          },
        ],
        processingStatus: "ready",
        createdAt: ago(60 * 30),
      },
    ],
    "conv-ravi": [
      {
        id: "m20",
        conversationId: "conv-ravi",
        sender: ravi,
        type: "voice",
        originalAudioUrl: DEMO_AUDIO,
        durationSec: 12,
        originalTranscript: "అర్జున్, కొత్త ఉద్యోగం ఎలా ఉంది? ఒకసారి ఫోన్ చెయ్యి.",
        sourceLanguage: "te-IN",
        translations: [
          {
            id: "m20-en",
            languageCode: "en-IN",
            languageLabel: "English",
            translatedText: "Arjun, how is the new job? Give me a call sometime.",
            status: "ready",
            audioUrl: DEMO_AUDIO,
            audioDurationSec: 8,
          },
        ],
        processingStatus: "ready",
        createdAt: ago(60 * 50),
      },
    ],
  };

  return {
    nextId: 100,
    circles: [
      { id: "circle-rao", name: "The Rao Family", memberCount: 4, role: "owner" },
      { id: "circle-cousins", name: "Cousins Corner", memberCount: 3, role: "member" },
    ],
    members: {
      "circle-rao": [
        { ...arjun, relationship: null, preferredLanguage: "en-IN", role: "owner", lastActiveAt: ago(1), isYou: true },
        { ...meera, relationship: "Mother", preferredLanguage: "kn-IN", role: "admin", lastActiveAt: ago(4), isYou: false },
        { ...asha, relationship: "Aunt", preferredLanguage: "hi-IN", role: "member", lastActiveAt: ago(60 * 5), isYou: false },
        { ...ravi, relationship: "Uncle", preferredLanguage: "te-IN", role: "member", lastActiveAt: ago(60 * 3), isYou: false },
      ],
      "circle-cousins": [
        { ...arjun, relationship: null, preferredLanguage: "en-IN", role: "member", lastActiveAt: ago(1), isYou: true },
        { id: "u-kavya", displayName: "Kavya", relationship: "Cousin", preferredLanguage: "ta-IN", role: "owner", lastActiveAt: ago(60 * 80), isYou: false },
        { id: "u-nikhil", displayName: "Nikhil", relationship: "Cousin", preferredLanguage: "mr-IN", role: "member", lastActiveAt: ago(60 * 200), isYou: false },
      ],
    },
    conversations: [
      {
        id: "conv-home",
        circleId: "circle-rao",
        title: "Home",
        memberIds: [YOU_ID, "u-meera", "u-asha", "u-ravi"],
        lastMessage: { senderName: "Meera", snippet: "Voice message · 0:17", type: "voice", createdAt: ago(4) },
        unreadCount: 2,
      },
      {
        id: "conv-ravi",
        circleId: "circle-rao",
        title: "Ravi mama",
        memberIds: [YOU_ID, "u-ravi"],
        lastMessage: {
          senderName: "Ravi",
          snippet: "Arjun, how is the new job? Give me a call sometime.",
          type: "voice",
          createdAt: ago(60 * 50),
        },
        unreadCount: 0,
      },
      {
        id: "conv-recipes",
        circleId: "circle-rao",
        title: "Family recipes",
        memberIds: [YOU_ID, "u-meera", "u-asha"],
        lastMessage: {
          senderName: "Asha",
          snippet: "Today I made Grandma's kadhi. Everyone loved it!",
          type: "text",
          createdAt: ago(60 * 30),
        },
        unreadCount: 1,
      },
    ],
    messages,
    invites: {
      "circle-rao": [
        {
          id: "inv-1",
          token: "demo-rao-7hq2",
          createdAt: ago(60 * 20),
          expiresAt: new Date(Date.now() + 6 * 86_400_000).toISOString(),
          maxUses: 5,
          uses: 1,
          status: "active",
        },
      ],
    },
    challenges: {
      "circle-rao": freshChallenge("circle-rao", 2, ["Arjun", "Meera", "Asha"]),
      "circle-cousins": freshChallenge("circle-cousins", 0, ["Kavya"]),
    },
    documents: [
      {
        id: "doc-1",
        circleId: "circle-rao",
        name: "Sankranti lunch invitation.pdf",
        category: "document",
        fileType: "pdf",
        uploadedBy: "Meera",
        createdAt: ago(60 * 48),
        status: "ready",
        parsedText:
          "You are warmly invited to our Sankranti lunch.\nThursday, 14 January 2027, 12:30 pm\nRao residence, Jayanagar 4th Block, Bengaluru\nPlease bring your appetite!",
        extracted: {
          eventName: "Sankranti lunch",
          date: "2027-01-14",
          time: "12:30",
          location: "Rao residence, Jayanagar 4th Block, Bengaluru",
        },
        reviewed: false,
      },
      {
        id: "doc-2",
        circleId: "circle-rao",
        name: "Ajji's bisi bele bath recipe.jpg",
        category: "document",
        fileType: "image",
        uploadedBy: "Asha",
        createdAt: ago(60 * 90),
        status: "ready",
        parsedText: "Bisi bele bath — rice, toor dal, tamarind, vegetables, and Ajji's own spice mix.",
        extracted: null,
        reviewed: true,
      },
      {
        id: "doc-3",
        circleId: "circle-rao",
        name: "Letter from Tata, 1998.jpg",
        category: "document",
        fileType: "image",
        uploadedBy: "Ravi",
        createdAt: ago(60 * 3),
        status: "failed",
        parsedText: null,
        extracted: null,
        reviewed: false,
      },
      {
        id: "doc-4",
        circleId: "circle-rao",
        name: "Meera's hello from the garden",
        category: "moment",
        fileType: "audio",
        uploadedBy: "Arjun",
        createdAt: ago(60 * 120),
        status: "ready",
        parsedText: null,
        extracted: null,
        reviewed: true,
      },
    ],
    settings: {
      defaultOutgoingLanguage: "en-IN",
      translationStyle: "natural",
      autoTranslatedAudio: true,
      defaultVoice: "warm-1",
      playbackSpeed: 1,
      profileVisibility: "circle",
      notifyNewMessages: true,
      notifyChallenge: true,
      quietHoursEnabled: false,
      quietFrom: "22:00",
      quietTo: "07:00",
    },
    adminSettings: {
      "circle-rao": { challengeEnabled: true, challengeReminders: true, inviteExpiryDays: 7 },
    },
    notifications: [
      {
        id: "n1",
        title: "Meera sent a voice message",
        body: "In “Home” — the translation is being prepared.",
        createdAt: ago(4),
        conversationId: "conv-home",
      },
      {
        id: "n2",
        title: "Asha shared a recipe",
        body: "In “Family recipes”.",
        createdAt: ago(60 * 30),
        conversationId: "conv-recipes",
      },
    ],
    models: [
      { id: "sarvam-105b", name: "Sarvam 105B", family: "Sarvam", type: "chat", access: "enabled", providerStatus: "operational" },
      { id: "sarvam-105b-conversations", name: "Sarvam 105B Conversations", family: "Sarvam", type: "chat", access: "enabled", providerStatus: "operational" },
      { id: "glm", name: "GLM", family: "Token Factory", type: "chat", access: "enabled", providerStatus: "operational" },
      { id: "gemma", name: "Gemma", family: "Token Factory", type: "chat", access: "enabled", providerStatus: "degraded" },
      { id: "deepseek", name: "DeepSeek", family: "Token Factory", type: "chat", access: "not_enabled", providerStatus: "operational" },
      { id: "kimi", name: "Kimi", family: "Token Factory", type: "chat", access: "not_enabled", providerStatus: "operational" },
      { id: "qwen", name: "Qwen", family: "Token Factory", type: "chat", access: "enabled", providerStatus: "operational" },
      { id: "prism", name: "Prism", family: "Sarvam", type: "decision", access: "enabled", providerStatus: "operational" },
      { id: "clef", name: "Clef", family: "Sarvam", type: "decision", access: "not_enabled", providerStatus: "operational" },
      { id: "embeddinggemma-2", name: "EmbeddingGemma 2", family: "Token Factory", type: "embedding", access: "enabled", providerStatus: "operational" },
    ],
  };
}

let db: MockDb | null = null;

export function getDb(): MockDb {
  if (!db) db = seed();
  return db;
}
