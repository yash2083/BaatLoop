import { afterEach, describe, expect, it, vi } from "vitest";
import { apiRequest, resolveApiUrl, setAccessTokenProvider } from "@/lib/api/client";

describe("api client", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    setAccessTokenProvider(async () => null);
  });

  it("attaches bearer token from provider", async () => {
    setAccessTokenProvider(async () => "dev:alice:alice@test.local");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const data = await apiRequest<{ ok: boolean }>("/api/v1/health");
    expect(data.ok).toBe(true);
    const [, init] = fetchSpy.mock.calls[0]!;
    expect((init?.headers as Record<string, string>)["Authorization"]).toBe("Bearer dev:alice:alice@test.local");
  });

  it("preserves absolute and demo URLs in resolveApiUrl", () => {
    expect(resolveApiUrl("demo:sample")).toBe("demo:sample");
    expect(resolveApiUrl("https://cdn.example.com/a.wav")).toBe("https://cdn.example.com/a.wav");
    expect(resolveApiUrl(null)).toBeNull();
  });
});
