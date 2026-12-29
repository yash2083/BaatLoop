import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Check, Loader2, Mic, PartyPopper, Pause, Play, RotateCcw } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ChallengeProgress } from "@/components/challenge/ChallengeProgress";
import { ChallengeTimeline } from "@/components/challenge/ChallengeTimeline";
import { FamilyAvatarGroup } from "@/components/family/FamilyAvatar";
import { ConfirmDialog } from "@/components/feedback/ConfirmDialog";
import { RouteError, RoutePending } from "@/components/feedback/RouteStates";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getSession } from "@/features/session/session";
import { useActiveCircle } from "@/hooks/use-circle";
import { friendlyError } from "@/lib/api/client";
import { pageMeta } from "@/lib/seo";
import { service } from "@/services";
import { challengeQuery, conversationsQuery } from "@/services/queries";
import type { Challenge } from "@/types";

export const Route = createFileRoute("/app/challenge")({
  loader: async ({ context }) => {
    const circleId = getSession()?.circleId ?? "";
    await Promise.all([
      context.queryClient.ensureQueryData(challengeQuery(circleId)),
      context.queryClient.ensureQueryData(conversationsQuery(circleId)),
    ]);
  },
  head: () => ({ meta: pageMeta("7-Day Reconnect Challenge", "Small, optional moments shared across the week.") }),
  component: ChallengePage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
});

const NONE = "none";

function ChallengePage() {
  const { circleId } = useActiveCircle();
  const queryClient = useQueryClient();
  const { data: challenge } = useSuspenseQuery(challengeQuery(circleId));
  const { data: conversations } = useSuspenseQuery(conversationsQuery(circleId));
  const [linked, setLinked] = useState(NONE);
  const [confirmPause, setConfirmPause] = useState(false);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const today = challenge.days.find((d) => d.status === "today");
  const done = challenge.days.filter((d) => d.status === "completed").length;

  const change = useMutation({
    mutationFn: (action: () => Promise<Challenge>) => action(),
    onSuccess: (next) => {
      queryClient.setQueryData(challengeQuery(circleId).queryKey, next);
      setLinked(NONE);
    },
    onError: (error) => toast.error("That didn't save", { description: friendlyError(error) }),
  });
  const id = challenge.enrolmentId;
  const busy = change.isPending;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <section className="rounded-2xl bg-ink p-6 text-background sm:p-9">
        <h1 className="text-3xl font-extrabold text-balance sm:text-4xl">7 days. A little more connected.</h1>
        <p className="mt-2 text-lg text-background/85">Small moments, shared across the week.</p>
        <p className="mt-4 text-sm text-background/75">
          Go at your own pace. Skipping a day is always fine, and nothing here is scored.
        </p>
      </section>

      <section className="card-surface p-4 sm:p-6" aria-labelledby="progress-title">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 id="progress-title" className="tabular text-lg font-bold text-ink">
            {done} of 7 days done
          </h2>
          {challenge.status !== "completed" ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-11 text-ink"
              disabled={busy}
              onClick={() => {
                if (challenge.status === "active") {
                  setConfirmPause(true);
                } else {
                  change.mutate(() => service.setChallengePaused(id, false));
                }
              }}
            >
              {challenge.status === "paused" ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
              {challenge.status === "paused" ? "Resume" : "Pause for now"}
            </Button>
          ) : null}
        </div>
        <ChallengeProgress days={challenge.days} />
      </section>

      {challenge.status === "paused" ? (
        <section className="rounded-2xl bg-surface-warm p-5 sm:p-6" role="status">
          <h2 className="flex items-center gap-2 text-xl font-bold text-ink">
            <Pause className="size-5" aria-hidden="true" />
            The challenge is paused
          </h2>
          <p className="mt-1 text-ink">Your progress is kept. Resume whenever the time feels right.</p>
        </section>
      ) : null}

      {challenge.status === "completed" ? (
        <section className="rounded-2xl bg-sage-soft p-5 sm:p-6" role="status">
          <h2 className="flex items-center gap-2 text-xl font-bold text-ink">
            <PartyPopper className="size-5" aria-hidden="true" />
            That's the week
          </h2>
          <p className="mt-1 text-ink">Thank you for making time for each other. Start again whenever you like.</p>
          <Button className="mt-4" disabled={busy} onClick={() => setConfirmRestart(true)}>
            <RotateCcw aria-hidden="true" />
            Start a new week
          </Button>
        </section>
      ) : null}

      {today && challenge.status === "active" ? (
        <section className="rounded-2xl border border-ochre/60 bg-ochre-soft p-5 sm:p-7" aria-labelledby="today-title">
          <p className="tabular text-sm font-semibold tracking-wide text-ink uppercase">Day {today.day} · Today</p>
          <h2 id="today-title" className="mt-2 font-display text-2xl font-bold text-balance text-ink">
            {today.title}
          </h2>
          <p className="mt-2 text-ink">
            <span className="font-semibold">For example:</span> {today.example}
          </p>

          {conversations.length > 0 ? (
            <div className="mt-5 max-w-sm">
              <Label htmlFor="challenge-link">Link a conversation (optional)</Label>
              <Select value={linked} onValueChange={setLinked}>
                <SelectTrigger id="challenge-link" className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>No conversation</SelectItem>
                  {conversations.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <Button
              size="lg"
              disabled={busy}
              onClick={() =>
                change.mutate(async () => {
                  const next = await service.completeChallengeDay(id, today.day, linked === NONE ? undefined : linked);
                  toast.success(`Day ${today.day} complete`);
                  return next;
                })
              }
            >
              {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Check aria-hidden="true" />}
              Complete today's challenge
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link to="/app/record">
                <Mic aria-hidden="true" />
                Record a message
              </Link>
            </Button>
            <Button
              size="lg"
              variant="ghost"
              className="text-ink"
              disabled={busy}
              onClick={() => change.mutate(() => service.skipChallengeDay(id, today.day))}
            >
              Skip today
            </Button>
          </div>
        </section>
      ) : null}

      <section className="card-surface p-4 sm:p-6" aria-labelledby="together-title">
        <h2 id="together-title" className="text-lg font-bold text-ink">
          Together this week
        </h2>
        <div className="mt-3 flex flex-wrap items-center gap-4">
          {challenge.participantNames.length > 0 ? <FamilyAvatarGroup names={challenge.participantNames} size="md" /> : null}
          <p className="text-ink">
            {challenge.circleMoments === 0 ? (
              "No moments shared yet — yours could be the first."
            ) : (
              <>
                Your circle has shared <strong className="tabular">{challenge.circleMoments}</strong> small moments so
                far.
              </>
            )}
          </p>
        </div>
      </section>

      <section aria-labelledby="week-title">
        <h2 id="week-title" className="mb-3 text-xl font-bold text-ink">
          The week
        </h2>
        <ChallengeTimeline days={challenge.days} />
      </section>

      <ConfirmDialog
        open={confirmPause}
        onOpenChange={setConfirmPause}
        title="Pause the challenge for your circle?"
        description="Pausing pauses this 7-day challenge for everyone in your family circle until someone resumes it. Everyone's progress is kept."
        confirmLabel="Pause challenge"
        onConfirm={() => change.mutate(() => service.setChallengePaused(id, true))}
      />
      <ConfirmDialog
        open={confirmRestart}
        onOpenChange={setConfirmRestart}
        title="Start a new week for yourself?"
        description="This resets only your own completed days so you can replay the week. Other family members' progress stays saved."
        confirmLabel="Start new week"
        onConfirm={() => change.mutate(() => service.restartChallenge(id))}
      />
    </div>
  );
}
