import { useSyncExternalStore } from "react";
import { setAccessTokenProvider } from "@/lib/api/client";
import type { LanguageCode } from "@/types";

/**
 * Browser session store supporting demo mode, local FastAPI dev auth, and
 * Supabase Auth access tokens (with refresh-token renewal).
 * Access control is always enforced server-side.
 */
export interface DemoSession {
  email: string;
  displayName: string;
  interfaceLanguage: LanguageCode;
  preferredSpokenLanguage: LanguageCode;
  onboarded: boolean;
  circleId: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
}

const KEY = "baatloop.demo-session.v1";
const listeners = new Set<() => void>();
let cached: DemoSession | null | undefined;
let refreshInFlight: Promise<string | null> | null = null;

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

async function refreshSupabaseToken(session: DemoSession): Promise<string | null> {
  const supabaseUrl = ((import.meta.env["VITE_SUPABASE_URL"] as string | undefined) ?? "").trim().replace(/\/+$/, "");
  const supabaseAnon = ((import.meta.env["VITE_SUPABASE_ANON_KEY"] as string | undefined) ?? "").trim();
  if (!supabaseUrl || !supabaseAnon || !session.refreshToken) return session.accessToken ?? null;

  try {
    const resp = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: supabaseAnon,
      },
      body: JSON.stringify({ refresh_token: session.refreshToken }),
    });
    if (!resp.ok) {
      write(null);
      if (typeof window !== "undefined" && /^\/(app|onboarding)(\/|$)/.test(window.location.pathname)) {
        window.location.assign("/auth?mode=login");
      }
      return null;
    }
    const data = (await resp.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (!data.access_token) {
      write(null);
      if (typeof window !== "undefined" && /^\/(app|onboarding)(\/|$)/.test(window.location.pathname)) {
        window.location.assign("/auth?mode=login");
      }
      return null;
    }
    const updated: DemoSession = {
      ...session,
      accessToken: data.access_token,
      expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
    };
    if (data.refresh_token) updated.refreshToken = data.refresh_token;
    write(updated);
    return data.access_token;
  } catch {
    return session.accessToken ?? null;
  }
}

async function resolveAccessToken(): Promise<string | null> {
  const session = read();
  if (!session?.accessToken) return null;
  // Refresh 60s before expiry when a Supabase refresh token is stored.
  if (session.refreshToken && session.expiresAt && Date.now() >= session.expiresAt - 60_000) {
    if (!refreshInFlight) {
      refreshInFlight = refreshSupabaseToken(session).finally(() => {
        refreshInFlight = null;
      });
    }
    return refreshInFlight;
  }
  return session.accessToken;
}

// Keep the API client authenticated with the active session token when present.
setAccessTokenProvider(resolveAccessToken);

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== KEY && event.key !== null) return;
    try {
      cached = event.newValue ? (JSON.parse(event.newValue) as DemoSession) : null;
    } catch {
      cached = null;
    }
    listeners.forEach((l) => l());
    if (!cached && /^\/(app|onboarding)(\/|$)/.test(window.location.pathname)) {
      window.location.assign("/auth?mode=login");
    }
  });
}

export function getSession(): DemoSession | null {
  return read();
}

export function startSession(
  email: string,
  onboarded: boolean,
  options?: { accessToken?: string; refreshToken?: string; expiresIn?: number; circleId?: string },
) {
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
  if (options?.refreshToken) session.refreshToken = options.refreshToken;
  if (options?.expiresIn) session.expiresAt = Date.now() + options.expiresIn * 1000;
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
