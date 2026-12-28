import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";
import { routeTree } from "@/routeTree.gen";

describe("BaatLoop v4.0 routes", () => {
  it("resolves Ask BaatLoop, Family Memories, Relay, Quests, Three Generations, Library, and Family routes", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    for (const path of [
      "/app/home",
      "/app/ask",
      "/app/memories",
      "/app/conversations",
      "/app/quests",
      "/app/three-generations",
      "/app/family",
      "/app/library",
    ]) {
      const matched = router.matchRoutes(path);
      expect(matched.at(-1)?.routeId, `Expected route match for ${path}`).not.toBe(rootRouteId);
    }
  });
});
