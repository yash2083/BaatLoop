import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Ban, Lock, ShieldCheck, UserMinus, UserPlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { FamilyAvatar } from "@/components/family/FamilyAvatar";
import { InviteFamilyDialog } from "@/components/family/InviteFamilyDialog";
import { ConfirmDialog } from "@/components/feedback/ConfirmDialog";
import { EmptyState } from "@/components/feedback/EmptyState";
import { RouteError, RoutePending } from "@/components/feedback/RouteStates";
import { StatusBadge } from "@/components/feedback/StatusBadge";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { getSession } from "@/features/session/session";
import { useActiveCircle } from "@/hooks/use-circle";
import { friendlyError } from "@/lib/api/client";
import { formatDate } from "@/lib/format";
import { pageMeta } from "@/lib/seo";
import { service } from "@/services";
import { adminSettingsQuery, invitesQuery, membersQuery } from "@/services/queries";
import type { CircleAdminSettings, CircleRole, FamilyMember } from "@/types";

export const Route = createFileRoute("/app/admin")({
  loader: async ({ context }) => {
    const circleId = getSession()?.circleId ?? "";
    await Promise.all([
      context.queryClient.ensureQueryData(membersQuery(circleId)),
      context.queryClient.ensureQueryData(invitesQuery(circleId)),
      context.queryClient.ensureQueryData(adminSettingsQuery(circleId)),
    ]);
  },
  head: () => ({ meta: pageMeta("Circle admin", "Manage your family circle's members, invites and challenge.") }),
  component: AdminPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
});

function AdminPage() {
  const { canAdmin, circle } = useActiveCircle();
  if (!circle || !canAdmin) {
    return (
      <EmptyState
        icon={Lock}
        title="Only circle admins can open this page"
        description="Ask an admin of this circle if something needs changing."
        action={
          <Button asChild>
            <Link to="/app/family">Back to family</Link>
          </Button>
        }
      />
    );
  }
  return <AdminContent key={circle.id} circleId={circle.id} circleName={circle.name} isOwner={circle.role === "owner"} />;
}

function AdminContent({ circleId, circleName, isOwner }: { circleId: string; circleName: string; isOwner: boolean }) {
  const queryClient = useQueryClient();
  const { data: members } = useSuspenseQuery(membersQuery(circleId));
  const { data: invites } = useSuspenseQuery(invitesQuery(circleId));
  const { data: settings } = useSuspenseQuery(adminSettingsQuery(circleId));
  const [name, setName] = useState(circleName);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [removing, setRemoving] = useState<FamilyMember | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  const onError = (error: unknown) => toast.error("That didn't save", { description: friendlyError(error) });

  const rename = useMutation({
    mutationFn: () => service.renameCircle(circleId, name.trim()),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["circles"] });
      toast.success("Circle name saved");
    },
    onError,
  });
  const setRole = useMutation({
    mutationFn: (v: { memberId: string; role: CircleRole }) => service.setMemberRole(circleId, v.memberId, v.role),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["members", circleId] }),
    onError,
  });
  const remove = useMutation({
    mutationFn: (memberId: string) => service.removeMember(circleId, memberId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["members", circleId] }),
        queryClient.invalidateQueries({ queryKey: ["circles"] }),
      ]);
      toast.success("Member removed");
    },
    onError,
  });
  const revoke = useMutation({
    mutationFn: (inviteId: string) => service.revokeInvite(circleId, inviteId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["invites", circleId] });
      toast.success("Invite link switched off");
    },
    onError,
  });
  const saveSettings = useMutation({
    mutationFn: (patch: Partial<CircleAdminSettings>) => service.updateAdminSettings(circleId, patch),
    onSuccess: (next) => queryClient.setQueryData(adminSettingsQuery(circleId).queryKey, next),
    onError,
  });

  const activeInvites = invites.filter((i) => i.status === "active");

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title="Circle admin" description={`Manage ${circleName}.`} />

      <section className="card-surface p-4 sm:p-6" aria-labelledby="admin-circle">
        <h2 id="admin-circle" className="text-xl font-bold text-ink">
          Circle name
        </h2>
        <form
          className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim().length >= 2) rename.mutate();
          }}
        >
          <div className="flex-1">
            <Label htmlFor="admin-name">Name</Label>
            <Input id="admin-name" className="mt-1.5" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <Button type="submit" disabled={rename.isPending || name.trim().length < 2 || name.trim() === circleName}>
            Save name
          </Button>
        </form>
      </section>

      <section className="card-surface p-4 sm:p-6" aria-labelledby="admin-members">
        <h2 id="admin-members" className="text-xl font-bold text-ink">
          Members and roles
        </h2>
        <ul className="mt-4 divide-y divide-border">
          {members.map((m) => {
            const locked = m.isYou || m.role === "owner" || !isOwner;
            return (
              <li key={m.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 py-3 sm:grid-cols-[auto_minmax(0,1fr)_auto_auto]">
                <FamilyAvatar name={m.displayName} />
                <span className="min-w-0 truncate font-semibold text-ink">
                  {m.displayName}
                  {m.isYou ? " (you)" : ""}
                </span>
                {locked ? (
                  <span className="col-start-2 text-sm text-ink-soft capitalize sm:col-start-3">{m.role}</span>
                ) : (
                  <Select value={m.role} onValueChange={(role) => setRole.mutate({ memberId: m.id, role: role as CircleRole })}>
                    <SelectTrigger aria-label={`Role for ${m.displayName}`} className="col-start-2 w-36 sm:col-start-3">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="admin">Admin</SelectItem>
                      <SelectItem value="member">Member</SelectItem>
                    </SelectContent>
                  </Select>
                )}
                {!m.isYou && m.role !== "owner" ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="col-start-2 h-11 justify-self-start text-destructive sm:col-start-4"
                    onClick={() => setRemoving(m)}
                  >
                    <UserMinus aria-hidden="true" />
                    Remove
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="card-surface p-4 sm:p-6" aria-labelledby="admin-invites">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="admin-invites" className="text-xl font-bold text-ink">
            Invite links
          </h2>
          <Button variant="outline" onClick={() => setInviteOpen(true)}>
            <UserPlus aria-hidden="true" />
            Invite family
          </Button>
        </div>
        {activeInvites.length === 0 ? (
          <p className="mt-4 text-muted-foreground">No invite links are active right now.</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {activeInvites.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface-warm p-3.5">
                <div className="min-w-0">
                  <StatusBadge tone="positive" icon={ShieldCheck}>
                    Active
                  </StatusBadge>
                  <p className="tabular mt-1.5 text-sm text-ink">
                    Works until {formatDate(i.expiresAt)} · used {i.uses} of {i.maxUses} times
                  </p>
                </div>
                <Button variant="outline" size="sm" className="h-11" onClick={() => setRevoking(i.id)}>
                  <Ban aria-hidden="true" />
                  Switch off
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-5 max-w-xs">
          <Label htmlFor="admin-expiry">New links stay active for</Label>
          <Select value={String(settings.inviteExpiryDays)} onValueChange={(v) => saveSettings.mutate({ inviteExpiryDays: Number(v) })}>
            <SelectTrigger id="admin-expiry" className="mt-1.5">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="1">1 day</SelectItem>
              <SelectItem value="7">7 days</SelectItem>
              <SelectItem value="30">30 days</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </section>

      <section className="card-surface p-4 sm:p-6" aria-labelledby="admin-challenge">
        <h2 id="admin-challenge" className="text-xl font-bold text-ink">
          Reconnect Challenge
        </h2>
        <div className="mt-4 space-y-4">
          <div className="grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-center gap-4">
            <Label htmlFor="admin-challenge-on" className="text-[15px]">
              Offer the 7-day challenge to this circle
            </Label>
            <Switch
              id="admin-challenge-on"
              checked={settings.challengeEnabled}
              onCheckedChange={(v) => saveSettings.mutate({ challengeEnabled: v })}
            />
          </div>
          <div className="grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-center gap-4">
            <Label htmlFor="admin-challenge-remind" className="text-[15px]">
              Send a gentle daily reminder
            </Label>
            <Switch
              id="admin-challenge-remind"
              checked={settings.challengeReminders}
              onCheckedChange={(v) => saveSettings.mutate({ challengeReminders: v })}
            />
          </div>
        </div>
      </section>

      <p className="flex items-start gap-2 rounded-xl bg-sage-soft p-4 text-sm text-ink">
        <Lock className="mt-0.5 size-4 shrink-0 text-sage-deep" aria-hidden="true" />
        Admins see the same conversations as any other member. Being an admin doesn't give access to anyone's private
        messages.
      </p>

      <InviteFamilyDialog circleId={circleId} circleName={circleName} open={inviteOpen} onOpenChange={setInviteOpen} />
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove ${removing?.displayName ?? "this member"}?`}
        description="They will no longer see this circle's conversations. You can invite them again later."
        confirmLabel="Remove"
        onConfirm={() => {
          if (removing) remove.mutate(removing.id);
          setRemoving(null);
        }}
      />
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(o) => !o && setRevoking(null)}
        title="Switch off this invite link?"
        description="People who haven't joined yet won't be able to use it."
        confirmLabel="Switch off link"
        onConfirm={() => {
          if (revoking) revoke.mutate(revoking);
          setRevoking(null);
        }}
      />
    </div>
  );
}
