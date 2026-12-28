import { describe, expect, it } from "vitest";
import { formatDuration } from "@/lib/format";
import { mockService } from "@/services/mock";

describe("7-Day Reconnect Challenge", () => {
  it("skipping today still opens the next day's task", async () => {
    const before = await mockService.getChallenge("circle-cousins");
    const today = before.days.find((d) => d.status === "today");
    expect(today?.day).toBe(1);

    const after = await mockService.skipChallengeDay(before.enrolmentId, 1);

    expect(after.days[0]?.status).toBe("skipped");
    expect(after.days[1]?.status).toBe("today");
    expect(after.status).toBe("active");
  });

  it("marking today complete moves on to the next day", async () => {
    const before = await mockService.getChallenge("circle-rao");
    const today = before.days.find((d) => d.status === "today");
    expect(today?.day).toBe(3);

    const after = await mockService.completeChallengeDay(before.enrolmentId, 3);

    expect(after.days.filter((d) => d.status === "completed")).toHaveLength(3);
    expect(after.days[3]?.status).toBe("today");
  });
});

describe("message translations", () => {
  it("keeps the original transcript separate from the translation", async () => {
    const messages = await mockService.listMessages("conv-home");
    const first = messages[0];
    expect(first?.originalTranscript).toContain("ನಮಸ್ಕಾರ");
    expect(first?.translations[0]?.languageLabel).toBe("English");
    expect(first?.translations[0]?.translatedText).not.toBe(first?.originalTranscript);
  });
});

describe("formatDuration", () => {
  it("shows minutes and two-digit seconds", () => {
    expect(formatDuration(14)).toBe("0:14");
    expect(formatDuration(125)).toBe("2:05");
  });
});
