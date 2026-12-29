import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { LogOut, MoreHorizontal, ShieldCheck, UserPlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { FamilyMemberCard } from "@/components/family/FamilyMemberCard";
import { InviteFamilyDialog } from "@/components/family/InviteFamilyDialog";
import { ConfirmDialog } from "@/components/feedback/ConfirmDialog";
import { RouteError, RoutePending } from "@/components/feedback/RouteStates";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { getSession, updateSession } from "@/features/session/session";
import { useActiveCircle } from "@/hooks/use-circle";
import { friendlyError } from "@/lib/api/client";
import { initials } from "@/lib/format";
import { pageMeta } from "@/lib/seo";
import { service } from "@/services";
import { membersQuery } from "@/services/queries";
import type { FamilyMember, GenerationLabel } from "@/types";

export const Route = createFileRoute("/app/family")({
  loader: ({ context }) => context.queryClient.ensureQueryData(membersQuery(getSession()?.circleId ?? "")),
  head: () => ({ meta: pageMeta("Family Circle", "Manage your family circle, preferred languages and invites.") }),
  component: FamilyPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
});

function FamilyPage() {
  const { circleId, circle, circles, canAdmin } = useActiveCircle();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { data: members } = useSuspenseQuery(membersQuery(circleId));
  const [inviteOpen, setInviteOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const name = circle?.name ?? "Your family";
  const me = members.find((m) => m.isYou);

  const leaveCircle = useMutation({
    mutationFn: () => service.removeMember(circleId, me!.id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["circles"] });
      const remaining = circles.filter((c) => c.id !== circleId);
      if (remaining[0]) {
        updateSession({ circleId: remaining[0].id });
        toast.success(`Left ${name}`);
        void navigate({ to: "/app/home" });
      } else {
        updateSession({ onboarded: false, circleId: "" });
        toast.success(`Left ${name}`);
        void navigate({ to: "/onboarding" });
      }
    },
    onError: (err) => toast.error("Could not leave circle", { description: friendlyError(err) }),
  });

  const saveGen = useMutation({
    mutationFn: ({ member, label }: { member: FamilyMember; label: GenerationLabel | null }) =>
      service.updateMemberProfileMeta(circleId, member.memberRecordId ?? member.id, { generationLabel: label }),
    onSuccess: async (_res, vars) => {
      await queryClient.invalidateQueries({ queryKey: ["members", circleId] });
      toast.success(vars.label ? "Generation label updated" : "Generation label cleared");
    },
    onError: (err) => toast.error("Could not update label", { description: friendlyError(err) }),
  });

  return (
    <div className="space-y-6 pb-8">
      <section className="card-surface flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:p-6">
        <span
          className="flex size-16 shrink-0 items-center justify-center rounded-2xl bg-ink font-display text-2xl font-extrabold text-background"
          aria-hidden="true"
        >
          {initials(name.replace(/^The\s+/i, ""))}
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-extrabold text-ink sm:text-[28px]">{name}</h1>
          <p className="tabular text-muted-foreground">
            {members.length} {members.length === 1 ? "member" : "members"}
          </p>
        </div>
        <div className="flex gap-2">
          {canAdmin ? (
            <>
              <Button size="lg" className="flex-1 sm:flex-none" onClick={() => setInviteOpen(true)}>
                <UserPlus aria-hidden="true" />
                Invite family
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon-lg" aria-label="Manage circle">
                    <MoreHorizontal aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuItem asChild className="min-h-11 text-[15px]">
                    <Link to="/app/admin">
                      <ShieldCheck aria-hidden="true" />
                      Manage circle
                    </Link>
                  </DropdownMenuItem>
                  {me ? (
                    <DropdownMenuItem
                      className="min-h-11 text-[15px] text-destructive"
                      onSelect={() => setConfirmLeave(true)}
                    >
                      <LogOut aria-hidden="true" />
                      Leave circle
                    </DropdownMenuItem>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : me ? (
            <Button variant="outline" size="lg" className="text-destructive" onClick={() => setConfirmLeave(true)}>
              <LogOut aria-hidden="true" />
              Leave circle
            </Button>
          ) : null}
        </div>
      </section>

      <section aria-labelledby="family-members-heading">
        <h2 id="family-members-heading" className="mb-3 text-xl font-bold text-ink">
          Members
        </h2>
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {members.map((m) => (
            <li key={m.id}>
              <FamilyMemberCard
                member={m}
                canEditMeta={m.isYou || canAdmin}
                onChangeGeneration={(member, label) => saveGen.mutate({ member, label })}
              />
            </li>
          ))}
        </ul>
        {members.length === 1 ? (
          <p className="mt-4 rounded-xl bg-surface-warm p-4 text-ink">
            It's just you for now. Invite a relative to unlock Voice Chains, live family calls, Family Quests, and Three
            Generations comparisons.
          </p>
        ) : null}
      </section>

      <InviteFamilyDialog circleId={circleId} circleName={name} open={inviteOpen} onOpenChange={setInviteOpen} />
      <ConfirmDialog
        open={confirmLeave}
        onOpenChange={setConfirmLeave}
        title={`Leave ${name}?`}
        description="You won't be able to view this circle's conversations until someone invites you again. If you are the only owner, transfer ownership first."
        confirmLabel="Leave circle"
        onConfirm={() => {
          if (me) leaveCircle.mutate();
        }}
      />
    </div>
  );
}
