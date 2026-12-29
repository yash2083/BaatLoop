import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Award, CheckCircle2, Circle, Compass, Loader2, MessageCircle, Mic, PhoneCall, Plus, ShieldCheck, Sparkles, Square } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { AudioPlayer } from "@/components/conversation/AudioPlayer";
import { EmptyState } from "@/components/feedback/EmptyState";
import { RouteError, RoutePending } from "@/components/feedback/RouteStates";
import { StatusBadge } from "@/components/feedback/StatusBadge";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useActiveCircle } from "@/hooks/use-circle";
import { friendlyError } from "@/lib/api/client";
import { pageMeta } from "@/lib/seo";
import { cn } from "@/lib/utils";
import { service } from "@/services";
import { challengePresetsQuery, connectionScoreQuery, questsDashboardQuery } from "@/services/queries";
import type { ChallengePreset, FamilyQuest, QuestCategory, QuestDifficulty, QuestType } from "@/types";

export const Route = createFileRoute("/app/quests")({
  head: () => ({ meta: pageMeta("Family Quests", "Shared daily and weekly activities that bring your family closer.") }),
  component: QuestsPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
});

const CATEGORY_LABELS: Record<QuestCategory, string> = {
  childhood_stories: "Childhood Stories",
  family_traditions: "Family Traditions",
  daily_connection: "Daily Connection",
  generational_learning: "Generational Learning",
  family_trivia: "Family Trivia",
  creativity_activities: "Creativity & Activities",
};

const TYPE_LABELS: Record<QuestType, string> = {
  daily: "Daily",
  weekly: "Weekly",
  group: "Group",
  individual: "Individual",
};

function QuestsPage() {
  const { circleId } = useActiveCircle();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [catFilter, setCatFilter] = useState<string>("all");
  const [selected, setSelected] = useState<FamilyQuest | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  // Create form state
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<QuestCategory>("childhood_stories");
  const [questType, setQuestType] = useState<QuestType>("daily");
  const [difficulty, setDifficulty] = useState<QuestDifficulty>("easy");
  const [dueDate, setDueDate] = useState("");

  // Response state
  const [replyText, setReplyText] = useState("");
  const [recording, setRecording] = useState(false);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedSec, setRecordedSec] = useState(0);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const startTsRef = useRef(0);
  const submittingRef = useRef(false);

  const DIFFICULTY_POINTS: Record<QuestDifficulty, number> = { easy: 15, medium: 25, deep: 40 };

  const dash = useQuery(
    questsDashboardQuery(
      circleId,
      typeFilter === "all" ? undefined : typeFilter,
      catFilter === "all" ? undefined : catFilter,
    ),
  );
  const presetsQ = useQuery({ ...challengePresetsQuery(circleId), enabled: Boolean(circleId) });
  const scoreQ = useQuery({ ...connectionScoreQuery(circleId), enabled: Boolean(circleId) });

  const startPreset = useMutation({
    mutationFn: (preset: ChallengePreset) =>
      service.createQuest(circleId, {
        title: preset.title,
        description: preset.description,
        category: preset.category,
        questType: preset.questType,
        difficulty: preset.difficulty,
        pointsReward: DIFFICULTY_POINTS[preset.difficulty],
        challengeKind: "call_challenge",
        objectiveType: preset.objectiveType,
        instructions: [
          preset.description,
          "Connect via an in-app call, Voice Chain, or voice reply to complete together.",
        ],
      }),
    onSuccess: async (q) => {
      await invalidate();
      setSelected(q);
      toast.success(`Added “${q.title}” challenge`);
    },
    onError: (err) => toast.error("Could not start challenge", { description: friendlyError(err) }),
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["quests", circleId] });

  const generate = useMutation({
    mutationFn: () =>
      service.generateQuest(circleId, {
        questType: typeFilter === "all" ? "daily" : (typeFilter as QuestType),
        ...(catFilter !== "all" ? { category: catFilter as QuestCategory } : {}),
        difficulty: "easy",
      }),
    onSuccess: async (q) => {
      await invalidate();
      setSelected(q);
      toast.success("New Family Quest ready");
    },
    onError: (err) => toast.error("Could not generate quest", { description: friendlyError(err) }),
  });

  const create = useMutation({
    mutationFn: () =>
      service.createQuest(circleId, {
        title: title.trim(),
        description: description.trim(),
        category,
        questType,
        difficulty,
        pointsReward: DIFFICULTY_POINTS[difficulty],
        ...(dueDate ? { dueDate } : {}),
        instructions: [
          "Ask or share using a voice message or text reply.",
          "Listen to each other's stories in your preferred language.",
        ],
      }),
    onSuccess: async (q) => {
      await invalidate();
      setCreateOpen(false);
      setTitle("");
      setDescription("");
      setDueDate("");
      setSelected(q);
      toast.success("Quest created");
    },
    onError: (err) => toast.error("Could not create quest", { description: friendlyError(err) }),
  });

  const submitResp = useMutation({
    mutationFn: (questId: string) =>
      service.submitQuestResponse(questId, {
        ...(replyText.trim() ? { textResponse: replyText.trim() } : {}),
        ...(recordedBlob ? { audio: recordedBlob, durationSec: recordedSec } : {}),
      }),
    onSuccess: async (updated) => {
      await invalidate();
      setSelected(updated);
      setReplyText("");
      setRecordedBlob(null);
      setRecordedSec(0);
      toast.success("Quest response shared!");
    },
    onError: (err) => toast.error("Could not submit response", { description: friendlyError(err) }),
    onSettled: () => {
      submittingRef.current = false;
    },
  });

  const startRelay = useMutation({
    mutationFn: (questId: string) => service.startConversationFromQuest(questId),
    onSuccess: async (conv) => {
      await queryClient.invalidateQueries({ queryKey: ["conversations"] });
      void navigate({ to: "/app/conversations/$id", params: { id: conv.id } });
    },
    onError: (err) => toast.error("Could not start conversation", { description: friendlyError(err) }),
  });

  const toggleRecording = async () => {
    if (recording) {
      recRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || "audio/webm" });
        setRecordedBlob(blob);
        setRecordedSec(Math.max(1, Math.round((Date.now() - startTsRef.current) / 1000)));
      };
      startTsRef.current = Date.now();
      recRef.current = mr;
      mr.start();
      setRecording(true);
    } catch {
      toast.error("Microphone permission is needed to record a voice response");
    }
  };

  const data = dash.data;
  const quests = data?.quests ?? [];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Family Quests"
        description="Warm daily and weekly activities that turn small moments into lasting family stories."
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(true)}>
              <Plus aria-hidden="true" />
              Create quest
            </Button>
            <Button disabled={generate.isPending || !circleId} onClick={() => generate.mutate()}>
              {generate.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
              {generate.isPending ? "Generating…" : "Generate AI quest"}
            </Button>
          </div>
        }
      />

      {/* Collective family rewards (non-competitive) */}
      <section className="card-surface p-4 sm:p-5" aria-label="Collective family progress">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl bg-surface-warm p-3">
            <p className="text-xs text-meta">Family points</p>
            <p className="tabular mt-1 text-2xl font-extrabold text-ink">{data?.collectivePoints ?? 0}</p>
          </div>
          <div className="rounded-xl bg-surface-warm p-3">
            <p className="text-xs text-meta">Weekly streak</p>
            <p className="tabular mt-1 text-2xl font-extrabold text-ink">{data?.weeklyStreak ?? 0} wk</p>
          </div>
          <div className="rounded-xl bg-surface-warm p-3">
            <p className="text-xs text-meta">Quests completed</p>
            <p className="tabular mt-1 text-2xl font-extrabold text-ink">{data?.completedCount ?? 0}</p>
          </div>
          <div className="rounded-xl bg-sage-soft p-3">
            <p className="text-xs text-sage-deep">7-Day Challenge</p>
            <Link to="/app/challenge" className="mt-1 inline-flex items-center text-sm font-bold text-ink underline underline-offset-4">
              Open classic week
            </Link>
          </div>
        </div>
        {data && data.badges.length > 0 ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {data.badges.map((b) => (
              <StatusBadge key={b} tone="positive" icon={Award}>
                {b}
              </StatusBadge>
            ))}
          </div>
        ) : (
          <p className="mt-3 text-xs text-meta">Collective rewards celebrate participation together — never rankings or missed-day penalties.</p>
        )}
      </section>

      {/* Family Call Challenges presets */}
      {presetsQ.data && presetsQ.data.length > 0 ? (
        <section className="card-surface p-4 sm:p-5" aria-labelledby="call-challenges-title">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 id="call-challenges-title" className="flex items-center gap-2 text-lg font-bold text-ink">
                <PhoneCall className="size-4 text-terracotta-dark" aria-hidden="true" />
                Family Call Challenges
              </h2>
              <p className="text-xs text-muted-foreground">Short meaningful calls count — never call duration alone.</p>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link to="/app/connect">
                Open Connect
              </Link>
            </Button>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {presetsQ.data.map((p) => (
              <div key={p.key} className="flex h-full flex-col rounded-xl bg-surface-warm p-3.5">
                <p className="font-bold text-ink">{p.title}</p>
                <p className="mt-1 mb-3 text-xs leading-relaxed text-muted-foreground">{p.description}</p>
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-auto h-8 self-start text-xs"
                  disabled={startPreset.isPending}
                  onClick={() => startPreset.mutate(p)}
                >
                  Start challenge
                </Button>
              </div>
            ))}
          </div>
          {scoreQ.data && scoreQ.data.milestones.length > 0 ? (
            <div className="mt-4 flex flex-wrap gap-1.5 border-t border-border pt-3">
              {scoreQ.data.milestones.map((m) => (
                <StatusBadge
                  key={m.key}
                  tone={m.achieved ? "positive" : "neutral"}
                  icon={m.achieved ? Award : Circle}
                  className={m.achieved ? "" : "border border-dashed border-border bg-background text-meta"}
                >
                  {m.label}
                </StatusBadge>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        {(["all", "daily", "weekly", "group", "individual"] as const).map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={typeFilter === t}
            onClick={() => setTypeFilter(t)}
            className={cn(
              "min-h-10 cursor-pointer rounded-full border px-3.5 text-sm font-semibold capitalize transition-colors",
              typeFilter === t ? "border-ink bg-ink text-background" : "border-border bg-card text-ink hover:bg-secondary",
            )}
          >
            {t === "all" ? "All types" : TYPE_LABELS[t]}
          </button>
        ))}
        <Select value={catFilter} onValueChange={setCatFilter}>
          <SelectTrigger className="h-10 w-full bg-card sm:ml-auto sm:w-52" aria-label="Filter by category">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            {(Object.keys(CATEGORY_LABELS) as QuestCategory[]).map((k) => (
              <SelectItem key={k} value={k}>
                {CATEGORY_LABELS[k]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Quests grid */}
      {quests.length === 0 ? (
        <EmptyState
          icon={Compass}
          title="Start your first Family Quest"
          description="Generate a family quest tailored to your circle or create your own bonding activity."
          action={
            <Button onClick={() => generate.mutate()} disabled={generate.isPending}>
              <Sparkles aria-hidden="true" />
              Generate AI quest
            </Button>
          }
        />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {quests.map((q) => (
            <li key={q.id} className="card-surface flex flex-col gap-3 p-5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <StatusBadge tone="brand">{CATEGORY_LABELS[q.category] ?? q.category}</StatusBadge>
                  <StatusBadge tone="neutral">{TYPE_LABELS[q.questType] ?? q.questType}</StatusBadge>
                  {q.verificationSource === "verified_call" ? (
                    <StatusBadge tone="positive" icon={ShieldCheck}>
                      Verified call
                    </StatusBadge>
                  ) : q.verificationSource === "verified_voice" ? (
                    <StatusBadge tone="positive" icon={ShieldCheck}>
                      Verified voice
                    </StatusBadge>
                  ) : (
                    <StatusBadge tone="neutral">Self-reported</StatusBadge>
                  )}
                  {q.myStatus === "completed" ? (
                    <StatusBadge tone="positive" icon={CheckCircle2}>
                      Completed
                    </StatusBadge>
                  ) : null}
                </div>
                <span className="tabular shrink-0 whitespace-nowrap text-xs font-semibold text-ink-soft">+{q.pointsReward} pts</span>
              </div>
              <h2 className="text-lg font-bold text-ink">{q.title}</h2>
              {q.description ? <p className="text-sm leading-relaxed text-muted-foreground">{q.description}</p> : null}
              <p className="tabular text-xs text-meta">
                {q.responses.length} {q.responses.length === 1 ? "response" : "responses"}
                {q.dueDate ? ` · Due ${new Date(`${q.dueDate}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : ""}
              </p>
              <div className="mt-auto flex flex-wrap gap-2 pt-2">
                <Button size="sm" className="h-10" onClick={() => setSelected(q)}>
                  {q.myStatus === "completed" ? "View responses" : "Join & respond"}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-10"
                  disabled={startRelay.isPending}
                  onClick={() => startRelay.mutate(q.id)}
                >
                  <MessageCircle aria-hidden="true" />
                  Start relay
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Quest detail & submission dialog */}
      <Dialog
        open={selected !== null}
        onOpenChange={(o) => {
          if (!o) {
            if (recording) recRef.current?.stop();
            setRecording(false);
            setSelected(null);
            setReplyText("");
            setRecordedBlob(null);
          }
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          {selected ? (
            <>
              <DialogHeader>
                <DialogTitle>{selected.title}</DialogTitle>
                <DialogDescription>
                  {CATEGORY_LABELS[selected.category] ?? selected.category} · {TYPE_LABELS[selected.questType] ?? selected.questType} · +{selected.pointsReward} collective pts
                  {selected.dueDate ? ` · Due ${new Date(`${selected.dueDate}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}` : ""}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4">
                <p className="text-sm text-ink">{selected.description}</p>
                {selected.instructions.length > 0 ? (
                  <div className="rounded-xl bg-surface-warm p-3.5">
                    <p className="text-xs font-semibold tracking-wide text-ink-soft uppercase">Steps</p>
                    <ol className="mt-2 list-decimal space-y-1 pl-4 text-sm text-ink">
                      {selected.instructions.map((s, idx) => (
                        <li key={idx}>{s}</li>
                      ))}
                    </ol>
                  </div>
                ) : null}

                <form
                  className="space-y-3 rounded-xl border border-border p-3.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (submittingRef.current || submitResp.isPending) return;
                    if (!replyText.trim() && !recordedBlob) return;
                    submittingRef.current = true;
                    submitResp.mutate(selected.id);
                  }}
                >
                  <Label htmlFor="quest-resp">Submit your response (text or voice)</Label>
                  <Textarea
                    id="quest-resp"
                    rows={3}
                    placeholder="Share your answer, story, or what you learned…"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" variant={recording ? "destructive" : "outline"} size="sm" onClick={() => void toggleRecording()}>
                      {recording ? <Square aria-hidden="true" /> : <Mic aria-hidden="true" />}
                      {recording ? "Stop recording" : recordedBlob ? `Re-record (${recordedSec}s)` : "Record voice"}
                    </Button>
                    <Button type="submit" size="sm" disabled={submitResp.isPending || (!replyText.trim() && !recordedBlob)}>
                      {submitResp.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                      Share & complete
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={startRelay.isPending}
                      onClick={() => startRelay.mutate(selected.id)}
                    >
                      <MessageCircle aria-hidden="true" />
                      Continue in Voice Chains
                    </Button>
                  </div>
                </form>

                {selected.responses.length > 0 ? (
                  <div className="space-y-2.5">
                    <p className="text-xs font-semibold tracking-wide text-ink-soft uppercase">Family responses</p>
                    {selected.responses.map((r) => (
                      <div key={r.id} className="rounded-xl bg-sage-soft p-3 text-sm text-ink">
                        <p className="font-semibold">{r.senderName}</p>
                        {r.textResponse ? <p className="mt-1">{r.textResponse}</p> : null}
                        {r.audioUrl ? (
                          <div className="mt-2 rounded-lg bg-card p-2">
                            <AudioPlayer
                              src={r.audioUrl}
                              durationSec={r.durationSec ?? 5}
                              label={`Quest voice response from ${r.senderName}`}
                              seed={r.id}
                              tone="sage"
                            />
                          </div>
                        ) : null}
                        {r.transcript ? <p className="mt-1.5 text-xs text-ink-soft">Transcript: {r.transcript}</p> : null}
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Create custom quest dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <form
            className="space-y-4"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (title.trim().length >= 2) create.mutate();
            }}
          >
            <DialogHeader>
              <DialogTitle>Create a Family Quest</DialogTitle>
              <DialogDescription>Design a simple shared activity for your circle.</DialogDescription>
            </DialogHeader>
            <div>
              <Label htmlFor="cq-title">Title</Label>
              <Input id="cq-title" className="mt-1.5" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Learn Grandmother's pickle recipe" />
            </div>
            <div>
              <Label htmlFor="cq-desc">Description</Label>
              <Textarea id="cq-desc" rows={2} className="mt-1.5" value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <Label htmlFor="cq-category">Category</Label>
                <Select value={category} onValueChange={(v) => setCategory(v as QuestCategory)}>
                  <SelectTrigger id="cq-category" className="mt-1.5">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(CATEGORY_LABELS) as QuestCategory[]).map((k) => (
                      <SelectItem key={k} value={k}>
                        {CATEGORY_LABELS[k]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="cq-type">Type</Label>
                <Select value={questType} onValueChange={(v) => setQuestType(v as QuestType)}>
                  <SelectTrigger id="cq-type" className="mt-1.5">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(TYPE_LABELS) as QuestType[]).map((k) => (
                      <SelectItem key={k} value={k}>
                        {TYPE_LABELS[k]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="cq-difficulty">Depth</Label>
                <Select value={difficulty} onValueChange={(v) => setDifficulty(v as QuestDifficulty)}>
                  <SelectTrigger id="cq-difficulty" className="mt-1.5">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="easy">Easy (15 pts)</SelectItem>
                    <SelectItem value="medium">Medium (25 pts)</SelectItem>
                    <SelectItem value="deep">Deep (40 pts)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label htmlFor="cq-due-date">Due date (optional)</Label>
              <Input
                id="cq-due-date"
                type="date"
                min={new Date().toISOString().slice(0, 10)}
                className="mt-1.5"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="submit" disabled={title.trim().length < 2 || create.isPending}>
                {create.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                Create quest
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
