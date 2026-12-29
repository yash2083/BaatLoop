import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Compass, Headphones, Loader2, MessageCircle, Mic, Plus, Sparkles, Square, Trash2, Users } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { AudioPlayer } from "@/components/conversation/AudioPlayer";
import { FamilyAvatar } from "@/components/family/FamilyAvatar";
import { ConfirmDialog } from "@/components/feedback/ConfirmDialog";
import { EmptyState } from "@/components/feedback/EmptyState";
import { ErrorState } from "@/components/feedback/ErrorState";
import { RouteError, RoutePending } from "@/components/feedback/RouteStates";
import { StatusBadge } from "@/components/feedback/StatusBadge";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useActiveCircle } from "@/hooks/use-circle";
import { friendlyError } from "@/lib/api/client";
import { languageName } from "@/lib/languages";
import { pageMeta } from "@/lib/seo";
import { cn } from "@/lib/utils";
import { service } from "@/services";
import { membersQuery, threeGenActivitiesQuery, threeGenActivityQuery } from "@/services/queries";
import type { ThreeGenCategory } from "@/types";

export const Route = createFileRoute("/app/three-generations")({
  head: () => ({ meta: pageMeta("Three Generations", "One Question. Three Perspectives.") }),
  component: ThreeGenerationsPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
});

const CATEGORY_PRESETS: Record<ThreeGenCategory, { label: string; sample: string }> = {
  festivals_celebrations: { label: "Festivals & celebrations", sample: "What is your favourite festival memory?" },
  happiness_and_life: { label: "Happiness & life", sample: "What does happiness mean to you?" },
  childhood_memories: { label: "Childhood & memories", sample: "What does a perfect Sunday look like?" },
  family_traditions: { label: "Family traditions", sample: "Which family tradition should we always keep?" },
  love_relationships: { label: "Love & relationships", sample: "What makes a family feel like home?" },
  career_ambitions: { label: "Career & ambitions", sample: "What advice would you give your 20-year-old self?" },
  technology_society: { label: "Technology & society", sample: "What everyday invention surprised you the most?" },
  parenting_education: { label: "Parenting & education", sample: "What is the best lesson a teacher or elder taught you?" },
  life_lessons: { label: "Life lessons", sample: "What small habit makes life calmer?" },
  dreams_aspirations: { label: "Dreams & aspirations", sample: "Where in the world would you love to visit together?" },
  custom: { label: "Custom question", sample: "" },
};

const GEN_BADGE: Record<string, string> = {
  grandparent: "Grandparent",
  parent: "Parent",
  young_adult: "Young adult",
  child: "Child",
  other: "Family",
};

function ThreeGenerationsPage() {
  const { circleId } = useActiveCircle();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const list = useQuery(threeGenActivitiesQuery(circleId));
  const membersQ = useQuery({ ...membersQuery(circleId), enabled: Boolean(circleId) });
  const [activeId, setActiveId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [cat, setCat] = useState<ThreeGenCategory>("festivals_celebrations");
  const [question, setQuestion] = useState(CATEGORY_PRESETS.festivals_celebrations.sample);
  const [participantIds, setParticipantIds] = useState<string[]>([]);
  const [confirmDiscardBlob, setConfirmDiscardBlob] = useState(false);

  const [answerText, setAnswerText] = useState("");
  const [recording, setRecording] = useState(false);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedSec, setRecordedSec] = useState(0);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const startTsRef = useRef(0);

  const activities = list.data ?? [];
  const chosenId = activeId ?? activities[0]?.id ?? "";
  const detail = useQuery({ ...threeGenActivityQuery(chosenId), enabled: Boolean(chosenId) });
  const activity = detail.data ?? activities.find((a) => a.id === chosenId) ?? null;

  const refresh = async (id?: string) => {
    await queryClient.invalidateQueries({ queryKey: ["three-generations", circleId] });
    if (id) await queryClient.invalidateQueries({ queryKey: ["three-generation", id] });
  };

  const create = useMutation({
    mutationFn: () =>
      service.createThreeGenActivity(circleId, {
        question: question.trim(),
        category: cat,
        allowPartialComparison: true,
        ...(participantIds.length > 0 ? { participantUserIds: participantIds } : {}),
      }),
    onSuccess: async (act) => {
      await refresh(act.id);
      setActiveId(act.id);
      setCreateOpen(false);
      setParticipantIds([]);
      toast.success("Three Generations activity started");
    },
    onError: (err) => toast.error("Could not start activity", { description: friendlyError(err) }),
  });

  const submitAnswer = useMutation({
    mutationFn: () =>
      service.submitThreeGenResponse(chosenId, {
        ...(answerText.trim() ? { responseText: answerText.trim() } : {}),
        ...(recordedBlob ? { audio: recordedBlob, durationSec: recordedSec } : {}),
      }),
    onSuccess: async () => {
      await refresh(chosenId);
      setAnswerText("");
      setRecordedBlob(null);
      setRecordedSec(0);
      toast.success("Your perspective was saved");
    },
    onError: (err) => toast.error("Could not submit answer", { description: friendlyError(err) }),
  });

  const compare = useMutation({
    mutationFn: () => service.compareThreeGenActivity(chosenId),
    onSuccess: async () => {
      await refresh(chosenId);
      toast.success("Family Perspective Map ready");
    },
    onError: (err) => toast.error("Could not compare yet", { description: friendlyError(err) }),
  });

  const roundtable = useMutation({
    mutationFn: () => service.createFamilyRoundtable(chosenId),
    onSuccess: async () => {
      await refresh(chosenId);
      toast.success("Family Roundtable ready");
    },
    onError: (err) => toast.error("Could not create Roundtable", { description: friendlyError(err) }),
  });

  const nextQuest = useMutation({
    mutationFn: () => service.createQuestFromActivity(chosenId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["quests", circleId] });
      toast.success("Next Family Quest created!");
      void navigate({ to: "/app/quests" });
    },
    onError: (err) => toast.error("Could not create quest", { description: friendlyError(err) }),
  });

  const continueRelay = useMutation({
    mutationFn: () => service.continueActivityInConversation(chosenId),
    onSuccess: async (conv) => {
      await queryClient.invalidateQueries({ queryKey: ["conversations"] });
      void navigate({ to: "/app/conversations/$id", params: { id: conv.id } });
    },
    onError: (err) => toast.error("Could not open conversation", { description: friendlyError(err) }),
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
      toast.error("Microphone permission is needed to record your perspective");
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Three Generations"
        description="One Question. Three Perspectives. Hear how different family members see the same moment."
        action={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus aria-hidden="true" />
            Start new question
          </Button>
        }
      />

      {list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : activities.length === 0 ? (
        <EmptyState
          icon={Sparkles}
          title="Ask one question across generations"
          description="Pick a question like “What is your favourite festival memory?” and let everyone answer in their own language."
          action={
            <Button onClick={() => setCreateOpen(true)}>
              <Plus aria-hidden="true" />
              Start your first question
            </Button>
          }
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
          {/* Activity switcher */}
          <aside className="space-y-2" aria-label="Three Generations activities">
            {activities.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => setActiveId(a.id)}
                className={cn(
                  "w-full cursor-pointer rounded-xl border p-3.5 text-left transition-colors",
                  a.id === chosenId ? "border-terracotta bg-terracotta-soft/50" : "border-border bg-card hover:bg-surface-warm",
                )}
              >
                <p className="line-clamp-2 text-sm font-bold text-ink">{a.question}</p>
                <p className="mt-1 text-xs text-meta">
                  {a.responses.length}/{Math.max(1, a.participants.length)} answered ·{" "}
                  {a.responses.length < 2 && a.responses.length >= a.participants.length
                    ? "awaiting 2nd member"
                    : a.status}
                </p>
              </button>
            ))}
          </aside>

          {/* Active detail */}
          {activity ? (
            <div className="space-y-5">
              <section className="rounded-2xl border border-ochre/60 bg-ochre-soft p-5 sm:p-7">
                <p className="text-xs font-semibold tracking-wide text-ink uppercase">
                  {CATEGORY_PRESETS[activity.category]?.label ?? activity.category}
                </p>
                <h2 className="mt-2 font-display text-2xl font-bold text-balance text-ink sm:text-[28px]">
                  {activity.question}
                </h2>
                <div className="mt-4 flex flex-wrap gap-2">
                  {activity.participants.map((p) => (
                    <StatusBadge key={p.userId} tone={p.responseStatus === "responded" ? "positive" : "neutral"} icon={Users}>
                      {p.displayName}
                      {p.generationLabel ? ` · ${GEN_BADGE[p.generationLabel] ?? p.generationLabel}` : ""}
                      {p.responseStatus === "responded" ? " ✓" : " (waiting)"}
                    </StatusBadge>
                  ))}
                </div>
              </section>

              {/* Submit own answer */}
              <form
                className="card-surface space-y-3 p-4 sm:p-5"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!answerText.trim() && !recordedBlob) return;
                  submitAnswer.mutate();
                }}
              >
                <Label htmlFor="tg-answer" className="text-base font-bold text-ink">
                  Share your perspective
                </Label>
                <Textarea
                  id="tg-answer"
                  rows={3}
                  placeholder="Write or record your honest answer in your preferred language…"
                  value={answerText}
                  onChange={(e) => setAnswerText(e.target.value)}
                />
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant={recording ? "destructive" : "outline"} onClick={() => void toggleRecording()}>
                    {recording ? <Square aria-hidden="true" /> : <Mic aria-hidden="true" />}
                    {recording ? "Stop recording" : recordedBlob ? `Re-record (${recordedSec}s)` : "Record voice"}
                  </Button>
                  {recordedBlob ? (
                    <Button type="button" variant="ghost" onClick={() => setConfirmDiscardBlob(true)}>
                      <Trash2 aria-hidden="true" />
                      Discard recording
                    </Button>
                  ) : null}
                  <Button type="submit" disabled={submitAnswer.isPending || (!answerText.trim() && !recordedBlob)}>
                    {submitAnswer.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                    Submit answer
                  </Button>
                  {activity.responses.length >= 2 ? (
                    <Button type="button" variant="outline" disabled={compare.isPending} onClick={() => compare.mutate()}>
                      {compare.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
                      {activity.comparison ? "Refresh Perspective Map" : "Compare perspectives"}
                    </Button>
                  ) : null}
                </div>
              </form>

              {/* Side-by-side Family Perspective Cards */}
              {activity.responses.length > 0 ? (
                <section aria-labelledby="perspectives-heading">
                  <h3 id="perspectives-heading" className="mb-3 text-lg font-bold text-ink">
                    Family perspectives
                  </h3>
                  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                    {activity.responses.map((r) => (
                      <article key={r.id} className="card-surface flex flex-col gap-3 p-4">
                        <div className="flex items-center gap-3">
                          <FamilyAvatar name={r.displayName} />
                          <div className="min-w-0">
                            <p className="truncate font-bold text-ink">{r.displayName}</p>
                            <p className="text-xs text-meta">
                              {r.generationLabel ? `${GEN_BADGE[r.generationLabel] ?? r.generationLabel} · ` : ""}
                              {languageName(r.originalLanguage)}
                            </p>
                          </div>
                        </div>
                        {r.originalAudioUrl ? (
                          <div className="rounded-lg bg-surface-warm p-2.5">
                            <AudioPlayer
                              src={r.originalAudioUrl}
                              durationSec={r.durationSec ?? 5}
                              label={`Original answer from ${r.displayName}`}
                              seed={r.id}
                            />
                          </div>
                        ) : null}
                        <p className="text-sm leading-relaxed text-ink">
                          {r.transcript || r.responseText}
                        </p>
                        {r.translatedText ? (
                          <div className="rounded-lg border border-sage/40 bg-sage-soft p-2.5 text-sm text-ink">
                            <p className="text-[11px] font-semibold tracking-wide text-sage-deep uppercase">Translation</p>
                            <p className="mt-1">{r.translatedText}</p>
                          </div>
                        ) : null}
                      </article>
                    ))}
                  </div>
                </section>
              ) : null}

              {/* Grounded Family Perspective Map */}
              {activity.comparison ? (
                <section className="card-surface space-y-4 p-5" aria-labelledby="map-heading">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 id="map-heading" className="text-xl font-bold text-ink">
                      Family Perspective Map
                    </h3>
                    <StatusBadge tone="info">AI-synthesized · grounded in actual answers</StatusBadge>
                  </div>
                  <p className="text-base leading-relaxed text-ink">{activity.comparison.summary}</p>
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="rounded-xl bg-sage-soft p-4">
                      <p className="text-xs font-semibold tracking-wide text-sage-deep uppercase">Shared themes</p>
                      <ul className="mt-2 list-disc space-y-1 pl-4 text-sm text-ink">
                        {activity.comparison.sharedThemes.map((t, i) => (
                          <li key={i}>{t}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="rounded-xl bg-ochre-soft p-4">
                      <p className="text-xs font-semibold tracking-wide text-ink uppercase">Different perspectives</p>
                      <ul className="mt-2 list-disc space-y-1 pl-4 text-sm text-ink">
                        {activity.comparison.differences.map((d, i) => (
                          <li key={i}>{d}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </section>
              ) : null}

              {/* Family Roundtable audio recap */}
              <section className="card-surface space-y-3 p-5" aria-labelledby="roundtable-heading">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 id="roundtable-heading" className="flex items-center gap-2 text-lg font-bold text-ink">
                    <Headphones className="size-5 text-terracotta-dark" aria-hidden="true" />
                    Family Roundtable
                  </h3>
                  <Button
                    size="sm"
                    disabled={roundtable.isPending || activity.responses.length < 2}
                    onClick={() => roundtable.mutate()}
                  >
                    {roundtable.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Headphones aria-hidden="true" />}
                    {activity.roundtable ? "Regenerate Roundtable" : "Create Family Roundtable"}
                  </Button>
                </div>
                <p className="text-xs text-meta">
                  Clearly labelled AI narrator — never clones or imitates family members' voices.
                </p>
                {activity.responses.length < 2 ? (
                  <p className="rounded-lg bg-surface-warm px-3 py-2 text-xs text-ink-soft">
                    Share at least <strong>2 family responses</strong> to unlock the grounded Perspective Map comparison and Family Roundtable recap.
                  </p>
                ) : null}
                {activity.roundtable ? (
                  <div className="space-y-3 rounded-xl bg-surface-warm p-4">
                    <p className="font-bold text-ink">{activity.roundtable.title}</p>
                    {activity.roundtable.narrationAudioUrl ? (
                      <div className="rounded-lg bg-card p-3">
                        <AudioPlayer
                          src={activity.roundtable.narrationAudioUrl}
                          durationSec={activity.roundtable.narrationDurationSec ?? 25}
                          label="Family Roundtable AI narrator recap"
                          seed={activity.roundtable.id}
                          tone="sage"
                        />
                      </div>
                    ) : (
                      <StatusBadge tone="warning">Text recap ready (audio unavailable for this language)</StatusBadge>
                    )}
                    <p className="text-sm leading-relaxed whitespace-pre-line text-ink">{activity.roundtable.script}</p>
                    {activity.roundtable.nextQuestSuggestion ? (
                      <p className="rounded-lg bg-card p-3 text-sm text-ink">
                        <strong>Suggested next quest:</strong> {activity.roundtable.nextQuestSuggestion}
                      </p>
                    ) : null}
                  </div>
                ) : null}

                <div className="flex flex-wrap gap-2 pt-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={nextQuest.isPending || activity.responses.length === 0}
                    onClick={() => nextQuest.mutate()}
                  >
                    <Compass aria-hidden="true" />
                    Generate next Family Quest
                  </Button>
                  <Button variant="outline" size="sm" disabled={continueRelay.isPending} onClick={() => continueRelay.mutate()}>
                    <MessageCircle aria-hidden="true" />
                    Continue in Voice Chains
                  </Button>
                </div>
              </section>
            </div>
          ) : null}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <form
            className="space-y-4"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (question.trim().length >= 4) create.mutate();
            }}
          >
            <DialogHeader>
              <DialogTitle>Start a Three Generations question</DialogTitle>
              <DialogDescription>Every member answers independently in their own preferred language.</DialogDescription>
            </DialogHeader>
            <div>
              <Label htmlFor="tg-cat-select">Category</Label>
              <Select
                value={cat}
                onValueChange={(v) => {
                  const next = v as ThreeGenCategory;
                  setCat(next);
                  setQuestion(CATEGORY_PRESETS[next].sample);
                }}
              >
                <SelectTrigger id="tg-cat-select" className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(CATEGORY_PRESETS) as ThreeGenCategory[]).map((k) => (
                    <SelectItem key={k} value={k}>
                      {CATEGORY_PRESETS[k].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="tg-q-input">Question</Label>
              <Textarea
                id="tg-q-input"
                rows={3}
                className="mt-1.5"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="e.g. What does a perfect Sunday look like?"
              />
            </div>
            {(membersQ.data ?? []).length > 1 ? (
              <div className="space-y-2 rounded-lg bg-surface-warm p-3">
                <p className="text-xs font-semibold text-ink">Participants (optional — leave unchecked for everyone)</p>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {(membersQ.data ?? []).map((m) => (
                    <label key={m.id} className="flex items-center gap-2 text-sm text-ink">
                      <Checkbox
                        checked={participantIds.includes(m.id)}
                        onCheckedChange={(c) =>
                          setParticipantIds((prev) => (c ? Array.from(new Set([...prev, m.id])) : prev.filter((x) => x !== m.id)))
                        }
                      />
                      <span className="truncate">{m.displayName}</span>
                    </label>
                  ))}
                </div>
              </div>
            ) : null}
            <DialogFooter>
              <Button type="submit" disabled={question.trim().length < 4 || create.isPending}>
                {create.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                Create activity
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmDiscardBlob}
        onOpenChange={setConfirmDiscardBlob}
        title="Discard this recording?"
        description="Your recorded audio clip hasn't been submitted yet."
        confirmLabel="Discard"
        onConfirm={() => {
          setRecordedBlob(null);
          setRecordedSec(0);
        }}
      />
    </div>
  );
}
