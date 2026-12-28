import { keepPreviousData, useMutation, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { BookOpenText, CalendarHeart, Loader2, Mic, RefreshCw, UserPlus, Users } from "lucide-react";
import { useState } from "react";
import { ChallengeProgress } from "@/components/challenge/ChallengeProgress";
import { ConversationListItem } from "@/components/conversation/ConversationListItem";
import { FamilyAvatar, FamilyAvatarGroup } from "@/components/family/FamilyAvatar";
import { InviteFamilyDialog } from "@/components/family/InviteFamilyDialog";
import { EmptyState } from "@/components/feedback/EmptyState";
import { RouteError, RoutePending } from "@/components/feedback/RouteStates";
import { CircleSwitcher } from "@/components/layout/CircleSwitcher";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getSession, useSession } from "@/features/session/session";
import { useActiveCircle } from "@/hooks/use-circle";
import { formatWhen, greetingFor } from "@/lib/format";
import { pageMeta } from "@/lib/seo";
import { service } from "@/services";
import { challengeQuery, conversationsQuery, membersQuery, promptQuery } from "@/services/queries";

export const Route = createFileRoute("/app/home")({
  loader: async ({ context }) => {
    const circleId = getSession()?.circleId ?? "";
    await Promise.all([
      context.queryClient.ensureQueryData(membersQuery(circleId)),
      context.queryClient.ensureQueryData(conversationsQuery(circleId)),
      context.queryClient.ensureQueryData(challengeQuery(circleId)),
    ]);
  },
  head: () => ({ meta: pageMeta("Home", "Your family's conversations, today's prompt and the reconnect challenge.") }),
  component: HomePage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
});

function HomePage() {
  const session = useSession();
  const { circleId, circle } = useActiveCircle();
  const { data: members } = useSuspenseQuery(membersQuery(circleId));
  const { data: conversations } = useSuspenseQuery(conversationsQuery(circleId));
  const { data: challenge } = useSuspenseQuery(challengeQuery(circleId));
  const [promptIndex, setPromptIndex] = useState(0);
  const prompt = useQuery({ ...promptQuery(circleId, promptIndex), placeholderData: keepPreviousData });
  const recap = useMutation({ mutationFn: () => service.getWeeklyRecap(circleId) });
  const [inviteOpen, setInviteOpen] = useState(false);

  const names = members.map((m) => m.displayName);
  const nameOf = (id: string) => members.find((m) => m.id === id)?.displayName ?? "Family";
  const done = challenge.days.filter((d) => d.status === "completed").length;
  const today = challenge.days.find((d) => d.status === "today");

  if (!circle) {
    return (
      <EmptyState
        icon={Users}
        title="Create your family circle"
        description="A circle is your family's private space for voice notes and conversations."
        action={
          <Button asChild>
            <Link to="/onboarding">Create your family circle</Link>
          </Button>
        }
      />
    );
  }

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-extrabold text-ink sm:text-[28px]">
          {greetingFor(new Date())}
          {session?.displayName ? `, ${session.displayName}` : ""}
        </h1>
        <p className="mt-1 text-muted-foreground">A little hello goes a long way.</p>
      </div>

      <div className="grid gap-5 lg:grid-cols-12 lg:gap-6">
        <div className="space-y-5 lg:col-span-8">
          <section className="card-surface p-4 sm:p-5" aria-label="Your family circle">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm text-muted-foreground">Your family circle</p>
                <h2 className="truncate text-xl font-bold text-ink">{circle.name}</h2>
              </div>
              <FamilyAvatarGroup names={names} size="md" />
            </div>
            <CircleSwitcher className="mt-4 md:hidden" />
          </section>

          <section className="rounded-2xl border border-ochre/60 bg-ochre-soft p-5 sm:p-7" aria-labelledby="prompt-title">
            <p id="prompt-title" className="flex items-center gap-2 text-sm font-semibold tracking-wide text-ink uppercase">
              <CalendarHeart className="size-4" aria-hidden="true" />
              Today's conversation
            </p>
            {prompt.data ? (
              <p className="mt-3 font-display text-2xl leading-snug font-bold text-balance text-ink sm:text-[28px]" aria-live="polite">
                {prompt.data.question}
              </p>
            ) : prompt.isError ? (
              <p className="mt-3 text-ink" role="alert">
                We couldn't load today's question. You can still record anything you like.
              </p>
            ) : (
              <Skeleton className="mt-3 h-16 w-full bg-ochre/30" />
            )}
            <div className="mt-5 flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg">
                <Link to="/app/record">
                  <Mic aria-hidden="true" />
                  Record your answer
                </Link>
              </Button>
              <Button
                variant="outline"
                size="lg"
                disabled={prompt.isFetching}
                onClick={() => setPromptIndex((i) => i + 1)}
              >
                <RefreshCw className={prompt.isFetching ? "animate-spin" : ""} aria-hidden="true" />
                Try another prompt
              </Button>
            </div>
          </section>

          <Button asChild size="lg" className="h-14 w-full text-base lg:hidden">
            <Link to="/app/record">
              <Mic aria-hidden="true" />
              Record a message
            </Link>
          </Button>

          <section aria-labelledby="recent-title">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 id="recent-title" className="text-xl font-bold text-ink">
                Conversations to continue
              </h2>
              {conversations.length > 0 ? (
                <Link to="/app/conversations" className="flex min-h-11 items-center text-sm font-semibold text-terracotta-dark underline-offset-4 hover:underline">
                  See all
                </Link>
              ) : null}
            </div>
            {conversations.length === 0 ? (
              <EmptyState
                icon={Mic}
                title="Send the first voice note"
                description={`Nobody has said hello in ${circle.name} yet. Be the one to start.`}
                action={
                  <Button asChild>
                    <Link to="/app/conversations">Start a conversation</Link>
                  </Button>
                }
              />
            ) : (
              <ul className="space-y-3">
                {conversations.slice(0, 4).map((c) => (
                  <li key={c.id}>
                    <ConversationListItem
                      conversation={c}
                      memberNames={c.memberIds.filter((id) => !members.find((m) => m.id === id)?.isYou).map(nameOf)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="space-y-5 lg:col-span-4">
          <section className="card-surface p-4 sm:p-5" aria-labelledby="family-title">
            <h2 id="family-title" className="text-lg font-bold text-ink">
              Family connection
            </h2>
            <ul className="mt-3 space-y-3">
              {members
                .filter((m) => !m.isYou)
                .map((m) => (
                  <li key={m.id} className="flex items-center gap-3">
                    <FamilyAvatar name={m.displayName} />
                    <span className="min-w-0">
                      <span className="block truncate font-semibold text-ink">{m.displayName}</span>
                      <span className="block truncate text-sm text-muted-foreground">
                        Last here {formatWhen(m.lastActiveAt).toLowerCase()}
                      </span>
                    </span>
                  </li>
                ))}
            </ul>
            <Button asChild variant="outline" className="mt-4 w-full">
              <Link to="/app/family">See everyone</Link>
            </Button>
          </section>

          <section className="card-surface p-4 sm:p-5" aria-labelledby="challenge-title">
            <h2 id="challenge-title" className="text-lg font-bold text-ink">
              7-Day Reconnect Challenge
            </h2>
            <p className="tabular mt-1 text-sm text-muted-foreground">
              {challenge.status === "completed"
                ? "This week is complete — lovely."
                : challenge.status === "paused"
                  ? "Paused. Pick it up whenever you like."
                  : `${done} of 7 days done`}
            </p>
            <div className="mt-4">
              <ChallengeProgress days={challenge.days} compact />
            </div>
            {today && challenge.status === "active" ? (
              <p className="mt-4 rounded-xl bg-surface-warm p-3 text-sm text-ink">
                <span className="font-semibold">Today:</span> {today.title}
              </p>
            ) : null}
            <Button asChild variant="soft" className="mt-4 w-full">
              <Link to="/app/challenge">Open the challenge</Link>
            </Button>
          </section>

          <section className="rounded-2xl bg-sage-soft p-4 sm:p-5" aria-labelledby="invite-title">
            <h2 id="invite-title" className="text-lg font-bold text-ink">
              Invite someone
            </h2>
            <p className="mt-1 text-ink">Is a grandparent, cousin or aunt missing from the circle?</p>
            <Button className="mt-4 w-full" variant="outline" onClick={() => setInviteOpen(true)}>
              <UserPlus aria-hidden="true" />
              Invite family
            </Button>
          </section>

          <section className="card-surface p-4 sm:p-5" aria-labelledby="recap-title">
            <h2 id="recap-title" className="flex items-center gap-2 text-lg font-bold text-ink">
              <BookOpenText className="size-4 text-ink-soft" aria-hidden="true" />
              Weekly recap
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Opt-in summary of this week's family messages — only visible to you.
            </p>
            {recap.data ? (
              <div className="mt-3 rounded-xl bg-surface-warm p-3 text-sm text-ink">
                <p className="whitespace-pre-line">{recap.data.summary}</p>
                {recap.data.aiGenerated ? (
                  <p className="mt-2 text-xs text-meta">AI-generated summary · {recap.data.messageCount} messages</p>
                ) : null}
              </div>
            ) : null}
            {recap.isError ? (
              <p className="mt-2 text-sm text-destructive" role="alert">
                Couldn't prepare a recap right now.
              </p>
            ) : null}
            <Button
              variant="outline"
              className="mt-4 w-full"
              disabled={recap.isPending}
              onClick={() => recap.mutate()}
            >
              {recap.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <BookOpenText aria-hidden="true" />}
              {recap.isPending ? "Preparing…" : recap.data ? "Refresh recap" : "Generate weekly recap"}
            </Button>
          </section>
        </div>
      </div>

      <InviteFamilyDialog circleId={circle.id} circleName={circle.name} open={inviteOpen} onOpenChange={setInviteOpen} />
    </div>
  );
}
