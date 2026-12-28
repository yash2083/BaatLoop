import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Check, Copy, Link2, Loader2, RefreshCw } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/feedback/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { friendlyError } from "@/lib/api/client";
import { formatDate } from "@/lib/format";
import { DEMO_MODE, service } from "@/services";
import { invitesQuery } from "@/services/queries";
import type { Invite } from "@/types";

function isMaskedToken(token: string): boolean {
  return token.startsWith("…") || token.startsWith("...");
}

export function InviteFamilyDialog({
  circleId,
  circleName,
  open,
  onOpenChange,
}: {
  circleId: string;
  circleName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const invites = useQuery({ ...invitesQuery(circleId), enabled: open && circleId.length > 0 });
  const [copied, setCopied] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [justRevoked, setJustRevoked] = useState(false);
  // Raw invite token is returned ONLY by createInvite() (DB stores SHA-256 hash only).
  const [createdInvite, setCreatedInvite] = useState<Invite | null>(null);

  const active =
    (createdInvite ? invites.data?.find((i) => i.id === createdInvite.id && i.status === "active") : null) ??
    invites.data?.find((i) => i.status === "active") ??
    createdInvite ??
    null;

  const rawToken =
    createdInvite && (!active || createdInvite.id === active.id) && !isMaskedToken(createdInvite.token)
      ? createdInvite.token
      : active && !isMaskedToken(active.token)
        ? active.token
        : null;

  const link = rawToken && typeof window !== "undefined" ? `${window.location.origin}/invite/${rawToken}` : "";

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["invites", circleId] });
  const create = useMutation({
    mutationFn: () => service.createInvite(circleId),
    onSuccess: async (invite) => {
      setCreatedInvite(invite);
      setCopied(false);
      setJustRevoked(false);
      await refresh();
    },
    onError: (error) => toast.error("Couldn't create a link", { description: friendlyError(error) }),
  });
  const revoke = useMutation({
    mutationFn: (inviteId: string) => service.revokeInvite(circleId, inviteId),
    onSuccess: async (_r, inviteId) => {
      if (createdInvite?.id === inviteId) setCreatedInvite(null);
      setJustRevoked(true);
      await refresh();
      toast.success("Invite link switched off");
    },
    onError: (error) => toast.error("Couldn't switch off the link", { description: friendlyError(error) }),
  });
  const rotate = useMutation({
    mutationFn: async (oldInviteId: string) => {
      await service.revokeInvite(circleId, oldInviteId);
      return service.createInvite(circleId);
    },
    onSuccess: async (invite) => {
      setCreatedInvite(invite);
      setCopied(false);
      setJustRevoked(false);
      await refresh();
      toast.success("Fresh invite link ready to copy");
    },
    onError: (error) => toast.error("Couldn't replace the link", { description: friendlyError(error) }),
  });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      toast.success("Invite link copied");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy automatically", { description: "Select the link and copy it by hand." });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Invite family to {circleName}</DialogTitle>
          <DialogDescription>
            Share a private link with a relative. They choose their own language when they join.
          </DialogDescription>
        </DialogHeader>

        {invites.isLoading ? (
          <p className="flex items-center gap-2 py-4 text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            Checking for an invite link…
          </p>
        ) : active && rawToken ? (
          <div className="space-y-4">
            <div>
              <Label htmlFor="invite-link">Invite link</Label>
              <div className="mt-1.5 flex gap-2">
                <Input id="invite-link" readOnly value={link} onFocus={(e) => e.currentTarget.select()} className="min-w-0" />
                <Button onClick={() => void copy()} className="shrink-0" aria-label="Copy invite link">
                  {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                  {copied ? "Copied" : "Copy"}
                </Button>
              </div>
            </div>
            <p className="rounded-xl bg-surface-warm p-3.5 text-sm text-ink">
              Copy this link now — for security, the full link is shown only when created. It works until{" "}
              <strong>{formatDate(active.expiresAt)}</strong> and can be used{" "}
              <strong className="tabular">{Math.max(0, active.maxUses - active.uses)}</strong> more times.
              {DEMO_MODE ? " (Demo link — it opens a sample invitation.)" : ""}
            </p>
            <Button variant="outline" className="w-full" disabled={revoke.isPending} onClick={() => setConfirmRevoke(true)}>
              <Ban aria-hidden="true" />
              Switch off this link
            </Button>
          </div>
        ) : active ? (
          <div className="space-y-4">
            <p className="rounded-xl bg-surface-warm p-3.5 text-sm text-ink">
              An invite link (ending in <strong className="font-mono">{active.token}</strong>) is active until{" "}
              <strong>{formatDate(active.expiresAt)}</strong> with{" "}
              <strong className="tabular">{Math.max(0, active.maxUses - active.uses)}</strong> uses left. For security,
              full links are shown only once when created — replace it below to get a fresh copyable link.
            </p>
            <Button className="w-full" size="lg" disabled={rotate.isPending} onClick={() => rotate.mutate(active.id)}>
              {rotate.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <RefreshCw aria-hidden="true" />}
              {rotate.isPending ? "Creating fresh link…" : "Replace with a new invite link"}
            </Button>
            <Button variant="outline" className="w-full" disabled={revoke.isPending || rotate.isPending} onClick={() => setConfirmRevoke(true)}>
              <Ban aria-hidden="true" />
              Switch off this link
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            {justRevoked ? (
              <p className="flex items-start gap-2 rounded-xl bg-sage-soft p-3.5 text-sm font-semibold text-ink" role="status">
                <Check className="mt-0.5 size-4 shrink-0 text-sage-deep" aria-hidden="true" />
                The old link no longer works. Create a new one whenever you're ready.
              </p>
            ) : null}
            <Button className="w-full" size="lg" disabled={create.isPending} onClick={() => create.mutate()}>
              {create.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Link2 aria-hidden="true" />}
              {create.isPending ? "Creating link…" : "Create invite link"}
            </Button>
          </div>
        )}

        <ConfirmDialog
          open={confirmRevoke}
          onOpenChange={setConfirmRevoke}
          title="Switch off this invite link?"
          description="People who haven't joined yet won't be able to use it. Family already in the circle stay."
          confirmLabel="Switch off link"
          onConfirm={() => {
            if (active) revoke.mutate(active.id);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
