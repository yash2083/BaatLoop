import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";
import { MAIN_NAV, titleForPath } from "@/components/layout/nav";
import { routeTree } from "@/routeTree.gen";
import { mockService } from "@/services/mock";

describe("BaatLoop v5.0 routes and navigation", () => {
  it("resolves Connect, Voice Chains, and all existing core routes", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    for (const path of [
      "/app/home",
      "/app/connect",
      "/app/chains",
      "/app/ask",
      "/app/memories",
      "/app/conversations",
      "/app/quests",
      "/app/three-generations",
      "/app/family",
      "/app/library",
      "/app/settings",
    ]) {
      const matched = router.matchRoutes(path);
      expect(matched.at(-1)?.routeId, `Expected route match for ${path}`).not.toBe(rootRouteId);
    }
  });

  it("includes Connect and Voice Chains in desktop nav and titles", () => {
    expect(MAIN_NAV.some((item) => item.to === "/app/connect")).toBe(true);
    expect(MAIN_NAV.some((item) => item.to === "/app/chains")).toBe(true);
    expect(titleForPath("/app/connect")).toBe("Connect");
    expect(titleForPath("/app/chains")).toBe("Voice Chains");
  });

  it("honestly reports LiveKit unconfigured and provides 6 call challenge presets in demo mode", async () => {
    const caps = await mockService.getCallCapabilities();
    expect(caps.provider).toBe("livekit");
    expect(caps.configured).toBe(false);
    expect(caps.missingEnvVars).toEqual(["LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"]);

    const presets = await mockService.listChallengePresets("circle-1");
    expect(presets).toHaveLength(6);
    expect(presets.map((p) => p.title)).toContain("5-Minute Connect");
  });
});
