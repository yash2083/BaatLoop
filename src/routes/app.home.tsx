import { keepPreviousData, useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  BellOff,
  BookHeart,
  BookOpenText,
  Bookmark,
  CalendarHeart,
  Clock,
  Compass,
  GitCommitHorizontal,
  HeartHandshake,
  Loader2,
  Mic,
  PhoneCall,
  RefreshCw,
  Send,
  SkipForward,
  Sparkles,
  UserPlus,
  Users,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ChallengeProgress } from "@/components/challenge/ChallengeProgress";
import { ConversationListItem } from "@/components/conversation/ConversationListItem";
import { FamilyAvatar, FamilyAvatarGroup } from "@/components/family/FamilyAvatar";
import { InviteFamilyDialog } from "@/components/family/InviteFamilyDialog";
import { EmptyState } from "@/components/feedback/EmptyState";
import { RouteError, RoutePending } from "@/components/feedback/RouteStates";
import { CircleSwitcher } from "@/components/layout/CircleSwitcher";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { getSession, useSession } from "@/features/session/session";
import { useActiveCircle } from "@/hooks/use-circle";
import { friendlyError } from "@/lib/api/client";
import { formatWhen, greetingFor } from "@/lib/format";
import { pageMeta } from "@/lib/seo";
import { service } from "@/services";
import {
  challengeQuery,
  callRoomsQuery,
  connectionScoreQuery,
  conversationsQuery,
  learningActivitiesQuery,
  membersQuery,
  memoriesQuery,
  nudgesQuery,
  profileQuery,
  promptQuery,
  questsDashboardQuery,
  threeGenActivitiesQuery,
} from "@/services/queries";

function RecapBody({ text }: { text: string }) {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const bullets = lines.filter((line) => /^[-*•]\s+/.test(line));
  if (bullets.length > 0 && bullets.length === lines.length) {
    return (
      <ul className="list-disc space-y-1.5 pl-4">
        {bullets.map((line, i) => (
          <li key={i}>{line.replace(/^[-*•]\s+/, "")}</li>
        ))}
      </ul>
    );
  }
  return <p className="whitespace-pre-line">{text}</p>;
}

export const Route = createFileRoute("/app/home")({
  loader: async ({ context }) => {
    const circleId = getSession()?.circleId ?? "";
    await Promise.all([
      context.queryClient.ensureQueryData(profileQuery()),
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
  const { circleId, circle, circles, canAdmin } = useActiveCircle();
  const { data: profile } = useSuspenseQuery(profileQuery());
  const { data: members } = useSuspenseQuery(membersQuery(circleId));
  const { data: conversations } = useSuspenseQuery(conversationsQuery(circleId));
  const { data: challenge } = useSuspenseQuery(challengeQuery(circleId));
  const questsDash = useQuery({ ...questsDashboardQuery(circleId), enabled: Boolean(circleId) });
  const threeGenList = useQuery({ ...threeGenActivitiesQuery(circleId), enabled: Boolean(circleId) });
  const memList = useQuery({ ...memoriesQuery(circleId, { approvalStatus: "approved" }), enabled: Boolean(circleId) });
  const nudgesQ = useQuery({ ...nudgesQuery(circleId), enabled: Boolean(circleId) });
  const learningQ = useQuery({ ...learningActivitiesQuery(circleId), enabled: Boolean(circleId) });
  const scoreQ = useQuery({ ...connectionScoreQuery(circleId), enabled: Boolean(circleId) });
  const callRoomsQ = useQuery({ ...callRoomsQuery(circleId), enabled: Boolean(circleId) });
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [askInput, setAskInput] = useState("");
  const [learningOpen, setLearningOpen] = useState(false);
  const [learningAnswer, setLearningAnswer] = useState("");
  const [saveLearningMem, setSaveLearningMem] = useState(true);
  // Rotate today's prompt automatically by calendar day instead of starting at index 0 every day.
  const [promptIndex, setPromptIndex] = useState(() => Math.floor(Date.now() / 86_400_000));
  const prompt = useQuery({ ...promptQuery(circleId, promptIndex), placeholderData: keepPreviousData });
  const aiPrompt = useMutation({ mutationFn: () => service.generateDailyPrompt(circleId) });
  const genNudge = useMutation({
    mutationFn: () => service.generateNudge(circleId),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["nudges", circleId] }),
    onError: (err) => toast.error("Could not generate nudge", { description: friendlyError(err) }),
  });
  const patchNudge = useMutation({
    mutationFn: ({ id, status, snoozeHours }: { id: string; status: "dismissed" | "completed" | "saved" | "snoozed"; snoozeHours?: number }) =>
      service.updateNudge(id, status, snoozeHours),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["nudges", circleId] }),
    onError: (err) => toast.error("Could not update nudge", { description: friendlyError(err) }),
  });
  const genLearning = useMutation({
    mutationFn: () => service.generateLearningActivity({ circleId }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["learning", circleId] }),
    onError: (err) => toast.error("Could not generate question", { description: friendlyError(err) }),
  });
  const skipLearning = useMutation({
    mutationFn: (id: string) => service.skipLearningActivity(id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["learning", circleId] }),
  });
  const completeLearning = useMutation({
    mutationFn: (id: string) =>
      service.completeLearningActivity(id, {
        answerText: learningAnswer.trim(),
        saveAsMemory: saveLearningMem,
      }),
    onSuccess: async (res) => {
      setLearningAnswer("");
      setLearningOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["learning", circleId] });
      await queryClient.invalidateQueries({ queryKey: ["connection-score", circleId] });
      if (res.savedMemoryId) await queryClient.invalidateQueries({ queryKey: ["memories", circleId] });
      toast.success(
        res.savedMemoryId
          ? "Completed & sent to Family Memories for review"
          : "Ask Grandma activity completed!",
      );
    },
    onError: (err) => toast.error("Could not complete activity", { description: friendlyError(err) }),
  });
  const nowMs = Date.now();
  const activeNudge =
    nudgesQ.data?.find(
      (n) =>
        n.status === "active" ||
        n.status === "saved" ||
        (n.status === "snoozed" && Boolean(n.snoozedUntil) && new Date(n.snoozedUntil!).getTime() <= nowMs),
    ) ?? null;
  const activeLearning = learningQ.data?.find((a) => a.status === "active") ?? null;
  const nextScheduledCall =
    callRoomsQ.data
      ?.filter((r) => r.status === "scheduled" && Boolean(r.scheduledFor))
      .sort((a, b) => new Date(a.scheduledFor!).getTime() - new Date(b.scheduledFor!).getTime())[0] ?? null;
  const [useAiPrompt, setUseAiPrompt] = useState(false);
  const recap = useMutation({ mutationFn: () => service.getWeeklyRecap(circleId) });
  const [inviteOpen, setInviteOpen] = useState(false);
  const activePrompt = useAiPrompt && aiPrompt.data ? aiPrompt.data : prompt.data;

  const names = members.map((m) => m.displayName);
  const others = members.filter((m) => !m.isYou);
  const displayName = profile.displayName || session?.displayName || "";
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
          {displayName ? `, ${displayName}` : ""}
        </h1>
        <p className="mt-1 text-muted-foreground">A little hello goes a long way.</p>
      </div>

      <div className="grid gap-5 lg:grid-cols-12 lg:gap-6">
        <div className="min-w-0 space-y-5 lg:col-span-8">
          <section className="card-surface p-4 sm:p-5" aria-label="Your family circle">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm text-muted-foreground">Your family circle</p>
                <h2 className="truncate text-xl font-bold text-ink">{circle.name}</h2>
              </div>
              <FamilyAvatarGroup names={names} size="md" />
            </div>
            {circles.length > 1 ? <CircleSwitcher className="mt-4 md:hidden" /> : null}
            <div className="mt-4 flex flex-wrap gap-2">
              <Button asChild size="sm">
                <Link to="/app/connect">
                  <PhoneCall aria-hidden="true" />
                  Start a family call
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link to="/app/chains">
                  <GitCommitHorizontal aria-hidden="true" />
                  Voice Chains
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link to="/app/ask">
                  <Sparkles aria-hidden="true" />
                  Ask BaatLoop
                </Link>
              </Button>
            </div>
          </section>

          {/* Today's AI Conversation Nudge */}
          <section className="card-surface p-4 sm:p-5" aria-labelledby="nudge-card-title">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="nudge-card-title" className="flex items-center gap-2 text-lg font-bold text-ink">
                <Sparkles className="size-4 text-terracotta-dark" aria-hidden="true" />
                Today's conversation nudge
              </h2>
              <Button
                variant="ghost"
                size="sm"
                disabled={genNudge.isPending}
                onClick={() => genNudge.mutate()}
              >
                {genNudge.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <RefreshCw aria-hidden="true" />}
                {activeNudge ? "Another idea" : "Suggest one"}
              </Button>
            </div>
            {activeNudge ? (
              <div className="mt-2 space-y-2.5">
                <p className="font-bold text-ink">{activeNudge.title}</p>
                <p className="text-sm leading-relaxed text-ink">“{activeNudge.suggestedQuestion}”</p>
                <p className="text-xs text-muted-foreground">{activeNudge.reason}</p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button asChild size="sm">
                    <Link
                      to="/app/connect"
                      search={{
                        ...(activeNudge.targetMemberId ? { targetMemberId: activeNudge.targetMemberId } : {}),
                        callType: "audio",
                        title: activeNudge.title,
                      }}
                    >
                      <PhoneCall aria-hidden="true" />
                      Start a call
                    </Link>
                  </Button>
                  <Button asChild variant="outline" size="sm">
                    <Link to="/app/record" search={{ prompt: activeNudge.suggestedQuestion }}>
                      <Mic aria-hidden="true" />
                      Send voice message
                    </Link>
                  </Button>
                  {activeNudge.relatedMemoryId ? (
                    <Button asChild variant="outline" size="sm">
                      <Link to="/app/memories">
                        <BookHeart aria-hidden="true" />
                        View memory
                      </Link>
                    </Button>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-1 border-t border-border/60 pt-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => patchNudge.mutate({ id: activeNudge.id, status: "snoozed", snoozeHours: 24 })}
                  >
                    <Clock aria-hidden="true" />
                    Remind later
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => patchNudge.mutate({ id: activeNudge.id, status: "saved" })}
                  >
                    <Bookmark aria-hidden="true" />
                    {activeNudge.status === "saved" ? "Saved" : "Save"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => patchNudge.mutate({ id: activeNudge.id, status: "dismissed" })}
                  >
                    <BellOff aria-hidden="true" />
                    Dismiss
                  </Button>
                </div>
              </div>
            ) : (
              <p className="mt-1.5 text-sm text-muted-foreground">
                Get a gentle, memory-grounded idea for your next conversation — never guilt-based reminders.
              </p>
            )}
          </section>

          {/* Ask Grandma — Weekly Family Learning */}
          <section className="rounded-2xl border border-sage-deep/25 bg-sage-soft p-4 sm:p-5" aria-labelledby="ask-grandma-title">
            <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
              <h2 id="ask-grandma-title" className="text-lg font-bold text-ink">
                Ask Grandma · Learn something new
              </h2>
              <div className="flex flex-wrap gap-1.5">
                {activeLearning ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={skipLearning.isPending}
                    onClick={() => skipLearning.mutate(activeLearning.id)}
                  >
                    <SkipForward aria-hidden="true" />
                    Skip
                  </Button>
                ) : null}
                <Button
                  variant="outline"
                  size="sm"
                  disabled={genLearning.isPending}
                  onClick={() => genLearning.mutate()}
                >
                  {genLearning.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
                  {activeLearning ? "New question" : "Get weekly question"}
                </Button>
              </div>
            </div>
            {activeLearning ? (
              <div className="mt-2.5 space-y-2.5">
                <p className="font-display text-xl leading-snug font-bold text-ink">“{activeLearning.question}”</p>
                <p className="text-xs text-ink-soft">{activeLearning.reason}</p>
                {learningOpen ? (
                  <form
                    className="space-y-2.5 rounded-xl bg-card p-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      completeLearning.mutate(activeLearning.id);
                    }}
                  >
                    <Textarea
                      rows={2}
                      placeholder="Write what you learned…"
                      value={learningAnswer}
                      onChange={(e) => setLearningAnswer(e.target.value)}
                    />
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-ink">
                      <input
                        type="checkbox"
                        checked={saveLearningMem}
                        onChange={(e) => setSaveLearningMem(e.target.checked)}
                      />
                      Propose as a pending Family Memory for review
                    </label>
                    <div className="flex gap-2">
                      <Button type="submit" size="sm" disabled={completeLearning.isPending}>
                        {completeLearning.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                        Save & complete
                      </Button>
                      <Button type="button" variant="ghost" size="sm" onClick={() => setLearningOpen(false)}>
                        Cancel
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <Button asChild size="sm">
                      <Link
                        to="/app/connect"
                        search={{
                          ...(activeLearning.targetMemberId ? { targetMemberId: activeLearning.targetMemberId } : {}),
                          callType: "audio",
                          title: `Ask: ${activeLearning.question.slice(0, 60)}`,
                        }}
                      >
                        <PhoneCall aria-hidden="true" />
                        Call to ask
                      </Link>
                    </Button>
                    <Button asChild variant="outline" size="sm">
                      <Link to="/app/record" search={{ prompt: activeLearning.question }}>
                        <Mic aria-hidden="true" />
                        Send voice note
                      </Link>
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setLearningOpen(true)}>
                      Mark completed
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <p className="mt-1.5 text-sm text-ink-soft">
                Generate a weekly learning question for a grandparent or elder based on your family's saved memories.
              </p>
            )}
          </section>

          <section className="card-surface p-4 sm:p-5" aria-label="Ask BaatLoop">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-lg font-bold text-ink">
                <Sparkles className="size-4 text-terracotta-dark" aria-hidden="true" />
                Ask BaatLoop
              </h2>
              <Link to="/app/memories" className="text-xs font-semibold text-terracotta-dark underline-offset-4 hover:underline">
                {memList.data
                  ? `${memList.data.length} saved ${memList.data.length === 1 ? "memory" : "memories"}`
                  : "Family Memories"}
              </Link>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              Ask about recipes, traditions, childhood stories, or uploaded documents across languages.
            </p>
            <form
              className="mt-3 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!askInput.trim()) return;
                void navigate({ to: "/app/ask", search: { q: askInput.trim() } });
              }}
            >
              <Input
                id="home-ask-input"
                aria-label="Ask BaatLoop a question"
                placeholder="Ask about a recipe or story…"
                value={askInput}
                onChange={(e) => setAskInput(e.target.value)}
              />
              <Button type="submit" disabled={!askInput.trim()}>
                <Send aria-hidden="true" />
                Ask
              </Button>
            </form>
          </section>

          <section className="rounded-2xl border border-ochre/60 bg-ochre-soft p-5 sm:p-7" aria-labelledby="prompt-title">
            <p id="prompt-title" className="flex items-center gap-2 text-sm font-semibold tracking-wide text-ink uppercase">
              <CalendarHeart className="size-4" aria-hidden="true" />
              Today's conversation
            </p>
            {activePrompt ? (
              <>
                <p className="mt-3 font-display text-2xl leading-snug font-bold text-balance text-ink sm:text-[28px]" aria-live="polite">
                  {activePrompt.question}
                </p>
                {activePrompt.aiGenerated ? (
                  <p className="mt-2 text-xs font-medium text-ink-soft">Suggested just for your family</p>
                ) : null}
              </>
            ) : prompt.isError ? (
              <p className="mt-3 text-ink" role="alert">
                We couldn't load today's question. You can still record anything you like.
              </p>
            ) : (
              <Skeleton className="mt-3 h-16 w-full bg-ochre/30" />
            )}
            {useAiPrompt && aiPrompt.isError ? (
              <p className="mt-2 text-sm text-destructive" role="alert">
                Couldn't generate an AI prompt right now — showing a curated prompt instead.
              </p>
            ) : null}
            <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap lg:flex-nowrap">
              <Button asChild size="lg">
                <Link to="/app/record" search={activePrompt ? { prompt: activePrompt.question } : {}}>
                  <Mic aria-hidden="true" />
                  Record your answer
                </Link>
              </Button>
              <Button
                variant="outline"
                size="lg"
                disabled={aiPrompt.isPending}
                onClick={() => {
                  setUseAiPrompt(true);
                  aiPrompt.mutate();
                }}
              >
                {aiPrompt.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
                {aiPrompt.isPending ? "Generating…" : "AI prompt"}
              </Button>
              <Button
                variant="outline"
                size="lg"
                disabled={prompt.isFetching}
                onClick={() => {
                  setUseAiPrompt(false);
                  setPromptIndex((i) => i + 1);
                }}
              >
                <RefreshCw className={prompt.isFetching ? "animate-spin" : ""} aria-hidden="true" />
                Another prompt
              </Button>
            </div>
          </section>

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

        <div className="min-w-0 space-y-5 lg:col-span-4">
          {nextScheduledCall ? (
            <section className="card-surface border-ochre/60 bg-ochre-soft/60 p-4 sm:p-5" aria-labelledby="next-call-title">
              <h2 id="next-call-title" className="flex items-center gap-2 text-base font-bold text-ink">
                <PhoneCall className="size-4 shrink-0 text-terracotta-dark" aria-hidden="true" />
                <span>Next family call</span>
              </h2>
              <p className="mt-1.5 truncate font-semibold text-ink">{nextScheduledCall.title}</p>
              <p className="text-xs text-ink-soft">
                <span className="capitalize">{nextScheduledCall.callType}</span> call · {formatWhen(nextScheduledCall.scheduledFor!)}
              </p>
              <Button asChild size="sm" className="mt-3 w-full">
                <Link to="/app/connect">Open Connect</Link>
              </Button>
            </section>
          ) : null}
          <section className="card-surface p-4 sm:p-5" aria-labelledby="home-score-title">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="home-score-title" className="flex min-w-0 items-center gap-2 text-base font-bold text-ink sm:text-lg">
                <HeartHandshake className="size-4 shrink-0 text-terracotta-dark" aria-hidden="true" />
                <span>Connection Score</span>
              </h2>
              <p className="tabular shrink-0 whitespace-nowrap text-2xl font-extrabold text-ink">
                {scoreQ.data?.score ?? 0}
                <span className="text-xs font-semibold text-meta"> / 100</span>
              </p>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              {scoreQ.data
                ? `${scoreQ.data.metrics.completedCalls} ${scoreQ.data.metrics.completedCalls === 1 ? "call" : "calls"} · ${scoreQ.data.metrics.voiceMessagesExchanged} ${scoreQ.data.metrics.voiceMessagesExchanged === 1 ? "voice note" : "voice notes"} · ${scoreQ.data.metrics.memoriesContributed} ${scoreQ.data.metrics.memoriesContributed === 1 ? "memory" : "memories"} this week`
                : "Tracks voluntary calls, voice notes, activities, and memories — never call duration."}
            </p>
            <Button asChild variant="soft" className="mt-3 w-full px-3 text-sm">
              <Link to="/app/connect">Open Connect & Score</Link>
            </Button>
          </section>

          <section className="card-surface p-4 sm:p-5" aria-labelledby="family-title">
            <h2 id="family-title" className="text-lg font-bold text-ink">
              Family connection
            </h2>
            {others.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">
                Just you in this circle so far. Invite family whenever you're ready to share voice notes across languages.
              </p>
            ) : (
              <ul className="mt-3 space-y-3">
                {others.map((m) => (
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
            )}
            <Button asChild variant="outline" className="mt-4 w-full">
              <Link to="/app/family">See everyone</Link>
            </Button>
          </section>

          <section className="card-surface p-4 sm:p-5" aria-labelledby="memories-home-title">
            <h2 id="memories-home-title" className="flex items-center gap-2 text-lg font-bold text-ink">
              <BookHeart className="size-4 text-terracotta-dark" aria-hidden="true" />
              Family Memories
            </h2>
            {memList.data && memList.data.length > 0 ? (
              <ul className="mt-2.5 space-y-2">
                {memList.data.slice(0, 2).map((m) => (
                  <li key={m.id} className="min-w-0 rounded-xl bg-surface-warm p-2.5 text-sm">
                    <p className="truncate font-semibold text-ink">{m.title}</p>
                    <p className="truncate text-xs text-meta">by {m.contributorName} · {m.category}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">
                Preserve recipes, traditions, and stories so Ask BaatLoop can cite them anytime.
              </p>
            )}
            <Button asChild variant="outline" className="mt-4 w-full">
              <Link to="/app/memories">Open Family Memories</Link>
            </Button>
          </section>

          <section className="card-surface p-4 sm:p-5" aria-labelledby="quests-home-title">
            <h2 id="quests-home-title" className="flex items-center gap-2 text-lg font-bold text-ink">
              <Compass className="size-4 text-terracotta-dark" aria-hidden="true" />
              Family Quests
            </h2>
            <p className="tabular mt-1 text-sm text-muted-foreground">
              {questsDash.data
                ? `${questsDash.data.collectivePoints} family points · ${questsDash.data.completedCount} completed · ${questsDash.data.weeklyStreak} wk streak`
                : "Daily and weekly activities that bring stories out."}
            </p>
            {questsDash.data && questsDash.data.quests.length > 0 ? (() => {
              const nextQuest = questsDash.data.quests.find((q) => q.myStatus !== "completed");
              return (
                <p className="mt-3 rounded-xl bg-surface-warm p-3 text-sm font-medium text-ink">
                  {nextQuest ? `Next: ${nextQuest.title}` : "All current quests completed — generate a new one!"}
                </p>
              );
            })() : null}
            <Button asChild variant="soft" className="mt-4 w-full">
              <Link to="/app/quests">Explore Family Quests</Link>
            </Button>
          </section>

          <section className="card-surface p-4 sm:p-5" aria-labelledby="threegen-home-title">
            <h2 id="threegen-home-title" className="flex items-center gap-2 text-lg font-bold text-ink">
              <Sparkles className="size-4 text-sage-deep" aria-hidden="true" />
              Three Generations
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              One question. Three perspectives — compare answers across your family in every language.
            </p>
            {threeGenList.data && threeGenList.data[0] ? (
              <p className="mt-3 rounded-xl bg-sage-soft p-3 text-sm font-medium text-ink">
                “{threeGenList.data[0].question}”
                <span className="mt-1 block text-xs text-sage-deep">
                  {threeGenList.data[0].responses.length}/{Math.max(1, threeGenList.data[0].participants.length)} answered
                </span>
              </p>
            ) : null}
            <Button asChild variant="outline" className="mt-4 w-full">
              <Link to="/app/three-generations">Open Three Generations</Link>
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

          {canAdmin ? (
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
          ) : null}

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
                <RecapBody text={recap.data.summary} />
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
