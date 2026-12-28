import { useSyncExternalStore } from "react";
import { setAccessTokenProvider } from "@/lib/api/client";
import type { LanguageCode } from "@/types";

/**
 * Browser session store supporting demo mode, local FastAPI dev auth, and
 * Supabase Auth access tokens. Access control is always enforced server-side.
 */
export interface DemoSession {
  email: string;
  displayName: string;
  interfaceLanguage: LanguageCode;
  preferredSpokenLanguage: LanguageCode;
  onboarded: boolean;
  circleId: string;
  accessToken?: string;
}

const KEY = "baatloop.demo-session.v1";
const listeners = new Set<() => void>();
let cached: DemoSession | null | undefined;

function read(): DemoSession | null {
  if (typeof window === "undefined") return null;
  if (cached !== undefined) return cached;
  try {
    const raw = window.localStorage.getItem(KEY);
    cached = raw ? (JSON.parse(raw) as DemoSession) : null;
  } catch {
    cached = null;
  }
  return cached;
}

function write(next: DemoSession | null) {
  cached = next;
  try {
    if (next) window.localStorage.setItem(KEY, JSON.stringify(next));
    else window.localStorage.removeItem(KEY);
  } catch {
    // Storage unavailable (private mode): the session lasts for this tab only.
  }
  listeners.forEach((l) => l());
}

// Keep the API client authenticated with the active session token when present.
setAccessTokenProvider(async () => read()?.accessToken ?? null);

export function getSession(): DemoSession | null {
  return read();
}

export function startSession(email: string, onboarded: boolean, options?: { accessToken?: string; circleId?: string }) {
  const name = email.split("@")[0]?.replace(/[._-]+/g, " ").trim() ?? "";
  const session: DemoSession = {
    email,
    displayName: onboarded && name ? name.charAt(0).toUpperCase() + name.slice(1) : "",
    interfaceLanguage: "en-IN",
    preferredSpokenLanguage: "en-IN",
    onboarded,
    circleId: options?.circleId ?? "circle-rao",
  };
  if (options?.accessToken) session.accessToken = options.accessToken;
  write(session);
}

export function updateSession(patch: Partial<DemoSession>) {
  const current = read();
  if (!current) return;
  write({ ...current, ...patch });
}

export function endSession() {
  write(null);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSession(): DemoSession | null {
  return useSyncExternalStore(subscribe, read, () => null);
}
