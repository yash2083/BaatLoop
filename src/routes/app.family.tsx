import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { MoreHorizontal, ShieldCheck, UserPlus } from "lucide-react";
import { useState } from "react";
import { CallConfigDialog } from "@/components/calling/CallConfigDialog";
import { CallerPhoneCard } from "@/components/calling/CallerPhoneCard";
import { CallHistoryList } from "@/components/calling/CallHistoryList";
import { CallMemberSettingsDialog } from "@/components/calling/CallMemberSettingsDialog";
import { FamilyMemberCard } from "@/components/family/FamilyMemberCard";
import { InviteFamilyDialog } from "@/components/family/InviteFamilyDialog";
import { RouteError, RoutePending } from "@/components/feedback/RouteStates";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { getSession } from "@/features/session/session";
import { useActiveCircle } from "@/hooks/use-circle";
import { initials } from "@/lib/format";
import { pageMeta } from "@/lib/seo";
import { membersQuery } from "@/services/queries";
import type { FamilyMember } from "@/types";

export const Route = createFileRoute("/app/family")({
  loader: ({ context }) => context.queryClient.ensureQueryData(membersQuery(getSession()?.circleId ?? "")),
  head: () => ({ meta: pageMeta("Family", "Call family members with AI Family Connect, manage invites and view call history.") }),
  component: FamilyPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
});

function FamilyPage() {
  const { circleId, circle, canAdmin } = useActiveCircle();
  const { data: members } = useSuspenseQuery(membersQuery(circleId));
  const [inviteOpen, setInviteOpen] = useState(false);
  const [callTarget, setCallTarget] = useState<FamilyMember | null>(null);
  const [settingsTarget, setSettingsTarget] = useState<FamilyMember | null>(null);
  const name = circle?.name ?? "Your family";

  return (
    <div className="space-y-6">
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
          <Button size="lg" className="flex-1 sm:flex-none" onClick={() => setInviteOpen(true)}>
            <UserPlus aria-hidden="true" />
            Invite family
          </Button>
          {canAdmin ? (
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
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      </section>

      <CallerPhoneCard />

      <section aria-labelledby="family-members-heading">
        <h2 id="family-members-heading" className="mb-3 text-xl font-bold text-ink">
          Members
        </h2>
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {members.map((m) => (
            <li key={m.id}>
              <FamilyMemberCard
                member={m}
                canManageCallSettings={m.isYou || canAdmin}
                onCall={(member) => setCallTarget(member)}
                onConfigureCall={(member) => setSettingsTarget(member)}
              />
            </li>
          ))}
        </ul>
        {members.length === 1 ? (
          <p className="mt-4 rounded-xl bg-surface-warm p-4 text-ink">
            It's just you for now. Invite a relative to start exchanging voice notes and placing AI Family Connect calls.
          </p>
        ) : null}
      </section>

      <CallHistoryList circleId={circleId} />

      <InviteFamilyDialog circleId={circleId} circleName={name} open={inviteOpen} onOpenChange={setInviteOpen} />
      <CallConfigDialog
        circleId={circleId}
        member={callTarget}
        open={callTarget !== null}
        onOpenChange={(open) => !open && setCallTarget(null)}
      />
      <CallMemberSettingsDialog
        key={settingsTarget?.id ?? "none"}
        circleId={circleId}
        member={settingsTarget}
        open={settingsTarget !== null}
        onOpenChange={(open) => !open && setSettingsTarget(null)}
      />
    </div>
  );
}
