import type { LanguageCode } from "@/types";

export interface LanguageOption {
  code: LanguageCode;
  english: string;
  native: string;
}

export const LANGUAGES: LanguageOption[] = [
  { code: "en-IN", english: "English", native: "English" },
  { code: "hi-IN", english: "Hindi", native: "हिन्दी" },
  { code: "kn-IN", english: "Kannada", native: "ಕನ್ನಡ" },
  { code: "te-IN", english: "Telugu", native: "తెలుగు" },
  { code: "ta-IN", english: "Tamil", native: "தமிழ்" },
  { code: "ml-IN", english: "Malayalam", native: "മലയാളം" },
  { code: "mr-IN", english: "Marathi", native: "मराठी" },
  { code: "bn-IN", english: "Bengali", native: "বাংলা" },
  { code: "gu-IN", english: "Gujarati", native: "ગુજરાતી" },
  { code: "pa-IN", english: "Punjabi", native: "ਪੰਜਾਬੀ" },
  { code: "od-IN", english: "Odia", native: "ଓଡ଼ିଆ" },
  { code: "as-IN", english: "Assamese", native: "অসমীয়া" },
  { code: "ur-IN", english: "Urdu", native: "اردو" },
];

export function languageName(code: LanguageCode | null | undefined): string {
  if (!code) return "Unknown language";
  return LANGUAGES.find((l) => l.code === code)?.english ?? code;
}

export function languageLabel(code: LanguageCode): string {
  const lang = LANGUAGES.find((l) => l.code === code);
  if (!lang) return code;
  return lang.native === lang.english ? lang.english : `${lang.english} — ${lang.native}`;
}
