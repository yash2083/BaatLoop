/**
 * Single typed API client for the future FastAPI backend.
 * The browser never talks to Sarvam directly — only to this REST API.
 */
const RAW_BASE_URL: string = ((import.meta.env["VITE_API_BASE_URL"] as string | undefined) ?? "").trim();
const BASE_URL: string = RAW_BASE_URL.replace(/\/+$/, "").replace(/\/api\/v1$/, "");

/** True while no backend URL is configured: services fall back to local sample data. */
export const DEMO_MODE = BASE_URL.length === 0;

/** Resolve a backend-relative URL (such as a signed media path) against the API origin. */
export function resolveApiUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (/^(https?:|blob:|data:|demo:)/i.test(url)) return url;
  return `${BASE_URL}${url.startsWith("/") ? "" : "/"}${url}`;
}

export type ApiErrorKind = "network" | "unauthorized" | "forbidden" | "not_found" | "provider" | "validation" | "unknown";

export class ApiError extends Error {
  kind: ApiErrorKind;
  status: number | null;
  constructor(kind: ApiErrorKind, message: string, status: number | null = null) {
    super(message);
    this.name = "ApiError";
    this.kind = kind;
    this.status = status;
  }
}

type TokenProvider = () => Promise<string | null>;
let tokenProvider: TokenProvider = async () => null;

/** Call once after Supabase Auth is connected: setAccessTokenProvider(() => session.access_token). */
export function setAccessTokenProvider(provider: TokenProvider) {
  tokenProvider = provider;
}

function kindForStatus(status: number): ApiErrorKind {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 422 || status === 400) return "validation";
  if (status === 502 || status === 503 || status === 504) return "provider";
  return "unknown";
}

const FRIENDLY: Record<ApiErrorKind, string> = {
  network: "We couldn't reach BaatLoop. Check your connection and try again.",
  unauthorized: "Please sign in again to continue.",
  forbidden: "You don't have permission to access this item or join this call.",
  not_found: "We couldn't find that.",
  provider: "Our language service is taking a break. Your original message is safe — try again shortly.",
  validation: "Something in that request wasn't quite right.",
  unknown: "Something went wrong. Please try again.",
};

export function friendlyError(error: unknown): string {
  if (error instanceof ApiError) return FRIENDLY[error.kind];
  return FRIENDLY.unknown;
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const token = await tokenProvider();
  const headers: Record<string, string> = { Accept: "application/json", ...options.headers };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const init: RequestInit = { method: options.method ?? "GET", headers };
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(options.body);
  }
  if (options.signal) init.signal = options.signal;

  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, init);
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === "AbortError") throw cause;
    throw new ApiError("network", FRIENDLY.network);
  }
  if (!response.ok) {
    const kind = kindForStatus(response.status);
    throw new ApiError(kind, FRIENDLY[kind], response.status);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

/** Multipart upload with progress (fetch has no upload progress, so this uses XHR). */
export async function apiUpload<T>(
  path: string,
  form: FormData,
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal,
  extraHeaders?: Record<string, string>,
): Promise<T> {
  const token = await tokenProvider();
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${BASE_URL}${path}`);
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    if (extraHeaders) {
      for (const [k, v] of Object.entries(extraHeaders)) xhr.setRequestHeader(k, v);
    }
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(JSON.parse(xhr.responseText) as T);
      } else {
        const kind = kindForStatus(xhr.status);
        reject(new ApiError(kind, FRIENDLY[kind], xhr.status));
      }
    };
    xhr.onerror = () => reject(new ApiError("network", FRIENDLY.network));
    signal?.addEventListener("abort", () => xhr.abort());
    xhr.send(form);
  });
}
