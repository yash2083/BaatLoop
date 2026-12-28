import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { CallConfigDialog } from "@/components/calling/CallConfigDialog";
import { STATUS_META, TRANSFER_META, formatCallDuration } from "@/components/calling/call-labels";
import { routeTree } from "@/routeTree.gen";
import type { FamilyMember } from "@/types";

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-router")>("@tanstack/react-router");
  return { ...actual, useNavigate: () => vi.fn() };
});

vi.mock("@/services", () => ({
  DEMO_MODE: false,
  service: {
    getVoiceCallCapabilities: vi.fn().mockResolvedValue({
      configured: true,
      liveCallsEnabled: true,
      telephonyProvider: "vobiz",
      transferSupported: true,
      transferBlockReason: null,
      missingConfig: [],
      maxDurationSeconds: 300,
      callsPerHourLimit: 5,
      webhookConfigured: true,
      pricingNote: "Sarvam Voice Agents: ₹3.50/min",
    }),
    getCallerPhone: vi.fn().mockResolvedValue({
      linked: true,
      phoneMasked: "+********0099",
      verified: true,
      verificationSource: "otp",
      whatsappVerifiedAvailable: false,
    }),
    listConversations: vi
      .fn()
      .mockResolvedValue([{ id: "c1", circleId: "cir1", title: "Home", memberIds: [], lastMessage: null, unreadCount: 0 }]),
    initiateVoiceCall: vi.fn().mockResolvedValue({
      id: "call-1",
      circleId: "cir1",
      recipientName: "Grandma",
      callMode: "connect_me",
      preferredLanguage: "kn-IN",
      callPurpose: "General conversation",
      status: "submitted",
      transferStatus: "not_attempted",
      transcriptAvailable: false,
      retentionConsent: false,
      initiatedAt: "2026-12-28T10:00:00Z",
      createdAt: "2026-12-28T10:00:00Z",
    }),
  },
}));

const GRANDMA: FamilyMember = {
  id: "u-grandma",
  memberRecordId: "fm-grandma",
  displayName: "Grandma",
  preferredLanguage: "kn-IN",
  role: "member",
  lastActiveAt: "2026-12-28T09:00:00Z",
  isYou: false,
  callSettings: {
    hasPhone: true,
    phoneMasked: "+********0001",
    phoneVerified: false,
    timezone: "Asia/Kolkata",
    callingHoursStart: "09:00",
    callingHoursEnd: "20:00",
    doNotCall: false,
    allowTranscriptRetention: false,
    allowRecording: false,
  },
};

describe("AI Family Connect", () => {
  it("matches the /app/calls/$callId route", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    const matches = router.matchRoutes("/app/calls/call-123");
    expect(matches.at(-1)?.routeId).toBe("/app/calls/$callId");
  });

  it("keeps transfer labels honest and formats durations cleanly", () => {
    expect(TRANSFER_META.unverified.label).toMatch(/unverified/i);
    expect(TRANSFER_META.declined.label).toMatch(/declined/i);
    expect(STATUS_META.transfer_unsuccessful.label).toMatch(/unsuccessful/i);
    expect(formatCallDuration(125)).toBe("2m 5s");
    expect(formatCallDuration(null)).toBe("—");
  });

  it("gates Start Call behind consent confirmations and submits Connect Me", async () => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <CallConfigDialog circleId="cir1" member={GRANDMA} open onOpenChange={() => {}} />
        </QueryClientProvider>,
      );
    });

    await vi.waitFor(() => {
      expect(document.body.textContent).toMatch(/actual phone call from BaatLoop's AI assistant/i);
    });
    expect(document.body.textContent).toMatch(/\+\*{8}0001/);

    const buttons = () => Array.from(document.body.querySelectorAll("button"));
    const findButton = (re: RegExp) => buttons().find((b) => re.test(b.textContent ?? ""));
    const findCheckbox = (id: string) => document.getElementById(id) as HTMLButtonElement | null;

    expect(findButton(/start call/i)?.disabled).toBe(true);

    await act(async () => {
      findCheckbox("call-confirm-auth")?.click();
    });
    expect(findButton(/start call/i)?.disabled).toBe(true);

    await vi.waitFor(() => expect(findCheckbox("call-confirm-transfer")?.disabled).toBe(false));
    await act(async () => {
      findCheckbox("call-confirm-transfer")?.click();
    });
    expect(findButton(/start call/i)?.disabled).toBe(false);

    // Switch mode to AI Family Check-in and back to Connect Me.
    await act(async () => {
      findButton(/AI Family Check-in/i)?.click();
      findButton(/Connect Me/i)?.click();
    });
    expect(findButton(/start call/i)?.disabled).toBe(false);

    await act(async () => {
      findButton(/start call/i)?.click();
    });
    const { service } = await import("@/services");
    await vi.waitFor(() =>
      expect(service.initiateVoiceCall).toHaveBeenCalledWith(
        expect.objectContaining({
          familyMemberId: "fm-grandma",
          callMode: "connect_me",
          preferredLanguage: "kn-IN",
          confirmAuthorized: true,
          confirmTransferPhone: true,
        }),
      ),
    );

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
