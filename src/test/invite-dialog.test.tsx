import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { InviteFamilyDialog } from "@/components/family/InviteFamilyDialog";

const listInvites = vi.fn();
const createInvite = vi.fn();
const revokeInvite = vi.fn();

vi.mock("@/services", () => ({
  DEMO_MODE: false,
  service: {
    listInvites: (...args: unknown[]) => listInvites(...args),
    createInvite: (...args: unknown[]) => createInvite(...args),
    revokeInvite: (...args: unknown[]) => revokeInvite(...args),
  },
}));

describe("InviteFamilyDialog", () => {
  it("never renders a masked token_hint as a clickable invite link and preserves raw created tokens across refetch", async () => {
    listInvites
      .mockResolvedValueOnce([
        {
          id: "inv-old",
          token: "…ajHQvJ",
          createdAt: "2026-12-28T10:00:00Z",
          expiresAt: "2027-01-04T10:00:00Z",
          maxUses: 5,
          uses: 0,
          status: "active",
        },
      ])
      .mockResolvedValueOnce([
        {
          id: "inv-new",
          token: "…Z9x8y7",
          createdAt: "2026-12-28T10:05:00Z",
          expiresAt: "2027-01-04T10:05:00Z",
          maxUses: 5,
          uses: 0,
          status: "active",
        },
      ]);
    revokeInvite.mockResolvedValueOnce(undefined);
    createInvite.mockResolvedValueOnce({
      id: "inv-new",
      token: "realRawTokenValue123456Z9x8y7",
      createdAt: "2026-12-28T10:05:00Z",
      expiresAt: "2027-01-04T10:05:00Z",
      maxUses: 5,
      uses: 0,
      status: "active",
    });

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <InviteFamilyDialog circleId="c1" circleName="Tiwary Family" open={true} onOpenChange={() => {}} />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    // Must NOT expose a broken URL built from the masked hint.
    expect(document.body.querySelector("#invite-link")).toBeNull();
    expect(document.body.textContent).toContain("…ajHQvJ");

    const replaceBtn = Array.from(document.body.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Replace with a new invite link"),
    );
    expect(replaceBtn).toBeTruthy();

    await act(async () => {
      replaceBtn!.click();
      await new Promise((r) => setTimeout(r, 30));
    });

    expect(revokeInvite).toHaveBeenCalledWith("c1", "inv-old");
    expect(createInvite).toHaveBeenCalledWith("c1");
    const input = document.body.querySelector("#invite-link") as HTMLInputElement | null;
    expect(input).not.toBeNull();
    expect(input!.value).toContain("/invite/realRawTokenValue123456Z9x8y7");

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
