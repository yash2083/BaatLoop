import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { ArrowLeft, CircleCheck, Loader2, Lock, Play, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "@/components/feedback/EmptyState";
import { RouteError } from "@/components/feedback/RouteStates";
import { PageSkeleton } from "@/components/feedback/SkeletonCard";
import { StatusBadge } from "@/components/feedback/StatusBadge";
import { DemoBadge } from "@/components/layout/DemoBadge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { getSession } from "@/features/session/session";
import { useActiveCircle } from "@/hooks/use-circle";
import { friendlyError } from "@/lib/api/client";
import { pageMeta } from "@/lib/seo";
import { cn } from "@/lib/utils";
import { DEMO_MODE, service } from "@/services";
import { modelsQuery, usageQuery } from "@/services/queries";
import type { ModelRunResult, ModelType } from "@/types";

export const Route = createFileRoute("/dev/model-lab")({
  ssr: false,
  beforeLoad: () => {
    if (!getSession()) throw redirect({ to: "/auth", search: { mode: "login" } });
  },
  head: () => ({
    meta: [...pageMeta("Sarvam Model Lab", "Developer tool for comparing model outputs."), { name: "robots", content: "noindex" }],
  }),
  component: ModelLab,
  errorComponent: RouteError,
});

const TYPE_LABEL: Record<ModelType, string> = {
  chat: "Chat models",
  decision: "Decision models",
  embedding: "Embedding model",
};

/** Each model type gets its own kinds of test — they are not all chat models. */
const TEST_CASES: Record<ModelType, { id: string; label: string; input: string }[]> = {
  chat: [
    {
      id: "prompt-generation",
      label: "Family prompt generation",
      input: "Write one warm question a family could answer in a voice note. Keep it under 20 words.",
    },
    {
      id: "transcript-recap",
      label: "Transcript recap",
      input:
        "Recap in two sentences:\nMeera: Did you eat today? When are you coming home?\nArjun: Yes. I hope to come for Sankranti.\nAsha: I will make sesame laddoos.",
    },
    {
      id: "structured-reply",
      label: "Structured reply draft",
      input: 'Draft a reply in English to "I will make ellu bella for Sankranti." Return JSON with tone, reply and language.',
    },
  ],
  decision: [
    {
      id: "safe-content",
      label: "Safe-content classification",
      input: "Classify this message: \"Come home soon, we all miss you.\"",
    },
  ],
  embedding: [
    {
      id: "similarity",
      label: "Sentence similarity",
      input: "How are you?\n---\nಹೇಗಿದ್ದೀಯ?",
    },
  ],
};

interface Run {
  modelId: string;
  status: "running" | "done" | "error";
  result?: ModelRunResult;
  error?: string;
}

function ModelLab() {
  const { canAdmin } = useActiveCircle();
  const queryClient = useQueryClient();
  const models = useQuery({ ...modelsQuery(), retry: false });
  const usage = useQuery({ ...usageQuery(), enabled: canAdmin, retry: false });
  const [type, setType] = useState<ModelType>("chat");
  const [testId, setTestId] = useState(TEST_CASES.chat[0]?.id ?? "");
  const [input, setInput] = useState(TEST_CASES.chat[0]?.input ?? "");
  const [picked, setPicked] = useState<string[]>(["sarvam-105b", "sarvam-105b-conversations"]);
  const [runs, setRuns] = useState<Run[]>([]);

  if (!canAdmin) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <EmptyState
          icon={Lock}
          title="This page is for developers and admins"
          action={
            <Button asChild>
              <Link to="/app/home">Back to BaatLoop</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const ofType = models.data?.filter((m) => m.type === type) ?? [];
  const selected = ofType.filter((m) => picked.includes(m.id) && m.access === "enabled");
  const running = runs.some((r) => r.status === "running");

  const chooseType = (next: ModelType) => {
    setType(next);
    const first = TEST_CASES[next][0];
    setTestId(first?.id ?? "");
    setInput(first?.input ?? "");
    setRuns([]);
    setPicked((models.data ?? []).filter((m) => m.type === next && m.access === "enabled").slice(0, 2).map((m) => m.id));
  };

  const run = () => {
    setRuns(selected.map((m) => ({ modelId: m.id, status: "running" })));
    void Promise.allSettled(
      selected.map((m) =>
        service
          .runModelTest(m.id, testId, input)
          .then((result) =>
            setRuns((prev) => prev.map((r) => (r.modelId === m.id ? { modelId: m.id, status: "done", result } : r))),
          )
          .catch((error: unknown) =>
            setRuns((prev) =>
              prev.map((r) => (r.modelId === m.id ? { modelId: m.id, status: "error", error: friendlyError(error) } : r)),
            ),
          ),
      ),
    ).finally(() => {
      void queryClient.invalidateQueries({ queryKey: ["usage"] });
    });
  };

  return (
    <div className="min-h-dvh overflow-x-clip bg-background">
      <div className="mx-auto min-w-0 max-w-5xl px-4 py-6 sm:px-6 lg:py-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button asChild variant="ghost" className="-ml-3 text-ink">
            <Link to="/app/home">
              <ArrowLeft aria-hidden="true" />
              Back to app
            </Link>
          </Button>
          <DemoBadge />
        </div>
        <h1 className="mt-3 text-3xl font-extrabold text-ink">Sarvam Model Lab</h1>
        <p className="mt-1 max-w-2xl text-muted-foreground">
          Compare models on synthetic test prompts. For developers only — not part of the family app.
        </p>
        {DEMO_MODE ? (
          <p className="mt-4 flex items-start gap-2 rounded-xl border border-ochre bg-ochre-soft p-3.5 text-sm text-ink" role="note">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            No backend is connected. Outputs, latency and token counts below are illustrative samples, not real model results.
          </p>
        ) : null}

        {models.isLoading ? <div className="mt-6"><PageSkeleton cards={2} /></div> : null}
        {models.isError ? (
          <div className="mt-6">
            <EmptyState
              icon={Lock}
              title="Developer access required"
              description="Model Lab is restricted to allowlisted developer accounts."
              action={
                <Button asChild>
                  <Link to="/app/home">Back to BaatLoop</Link>
                </Button>
              }
            />
          </div>
        ) : null}

        {usage.data ? (
          <section className="card-surface mt-6 p-4 sm:p-5" aria-labelledby="lab-usage">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="lab-usage" className="text-lg font-bold text-ink">
                Usage & credits ledger
              </h2>
              <span className="tabular text-sm text-muted-foreground">
                {usage.data.creditRemainingEstimate.toFixed(2)} / {usage.data.creditBudget} estimated credits remaining
              </span>
            </div>
            <dl className="tabular mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl bg-surface-warm p-3">
                <dt className="text-xs text-meta">Total AI runs</dt>
                <dd className="mt-1 text-xl font-bold text-ink">{usage.data.totalRuns}</dd>
              </div>
              <div className="rounded-xl bg-surface-warm p-3">
                <dt className="text-xs text-meta">Credits spent</dt>
                <dd className="mt-1 text-xl font-bold text-ink">{usage.data.estimatedCreditsSpent.toFixed(2)}</dd>
              </div>
              <div className="rounded-xl bg-surface-warm p-3">
                <dt className="text-xs text-meta">Warning threshold</dt>
                <dd className="mt-1 text-xl font-bold text-ink">{usage.data.warningThreshold}</dd>
              </div>
              <div className="rounded-xl bg-surface-warm p-3">
                <dt className="text-xs text-meta">Reserve floor</dt>
                <dd className="mt-1 text-xl font-bold text-ink">{usage.data.reserveThreshold}</dd>
              </div>
            </dl>
            {usage.data.byModel.length > 0 ? (
              <ul className="mt-3 flex flex-wrap gap-2 text-xs text-ink-soft">
                {usage.data.byModel.map((row) => (
                  <li key={row.modelId} className="rounded-full bg-secondary px-3 py-1">
                    <code>{row.modelId}</code>: {row.runs} runs · {row.estimatedCredits.toFixed(2)} cr
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ) : null}

        {models.data ? (
          <div className="mt-6 grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
            <section className="card-surface self-start p-4 sm:p-5" aria-labelledby="lab-models">
              <h2 id="lab-models" className="text-lg font-bold text-ink">
                Models
              </h2>
              <div className="mt-3 grid grid-cols-3 gap-1 rounded-xl bg-secondary p-1" role="group" aria-label="Model type">
                {(Object.keys(TYPE_LABEL) as ModelType[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={type === t}
                    onClick={() => chooseType(t)}
                    className={cn(
                      "min-h-11 cursor-pointer rounded-lg text-sm font-semibold capitalize transition-colors duration-150",
                      type === t ? "bg-card text-ink shadow-xs" : "text-ink-soft hover:text-ink",
                    )}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <p className="mt-3 text-sm font-semibold text-ink-soft">{TYPE_LABEL[type]}</p>
              <ul className="mt-2 space-y-2">
                {ofType.map((m) => {
                  const enabled = m.access === "enabled";
                  return (
                    <li key={m.id} className={cn("rounded-xl border border-border p-3", !enabled && "bg-surface-warm")}>
                      <div className="flex items-start gap-3">
                        <Checkbox
                          id={`model-${m.id}`}
                          className="mt-1 size-5"
                          disabled={!enabled}
                          checked={enabled && picked.includes(m.id)}
                          onCheckedChange={(v) =>
                            setPicked((prev) => (v === true ? [...prev, m.id] : prev.filter((x) => x !== m.id)))
                          }
                        />
                        <div className="min-w-0 flex-1">
                          <Label htmlFor={`model-${m.id}`} className="text-[15px] font-semibold">
                            {m.name}
                          </Label>
                          <p className="truncate text-xs text-meta">
                            {m.family} · <code>{m.id}</code>
                          </p>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {enabled ? (
                              <StatusBadge tone="positive" icon={CircleCheck}>
                                Access enabled
                              </StatusBadge>
                            ) : (
                              <StatusBadge tone="neutral" icon={Lock}>
                                Not enabled on this account
                              </StatusBadge>
                            )}
                            {m.providerStatus === "degraded" ? (
                              <StatusBadge tone="warning" icon={TriangleAlert}>
                                Degraded
                              </StatusBadge>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>

            <div className="space-y-5">
              <section className="card-surface p-4 sm:p-5" aria-labelledby="lab-test">
                <h2 id="lab-test" className="text-lg font-bold text-ink">
                  Test case
                </h2>
                <div className="mt-3">
                  <Label htmlFor="lab-case">Scenario</Label>
                  <Select
                    value={testId}
                    onValueChange={(v) => {
                      setTestId(v);
                      setInput(TEST_CASES[type].find((t) => t.id === v)?.input ?? "");
                      setRuns([]);
                    }}
                  >
                    <SelectTrigger id="lab-case" className="mt-1.5">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TEST_CASES[type].map((t) => (
                        <SelectItem key={t.id} value={t.id}>
                          {t.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="mt-4">
                  <Label htmlFor="lab-input">
                    {type === "embedding" ? "Two texts to compare (separate with ---)" : "Synthetic input"}
                  </Label>
                  <Textarea id="lab-input" rows={5} className="mt-1.5 font-mono text-sm" value={input} onChange={(e) => setInput(e.target.value)} />
                </div>
                <Button className="mt-4" size="lg" disabled={running || selected.length === 0 || !input.trim()} onClick={run}>
                  {running ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Play aria-hidden="true" />}
                  {running ? "Running…" : `Run on ${selected.length} ${selected.length === 1 ? "model" : "models"}`}
                </Button>
                {selected.length === 0 ? (
                  <p className="mt-2 text-sm text-muted-foreground">Choose at least one enabled model.</p>
                ) : null}
              </section>

              {runs.length > 0 ? (
                <section aria-labelledby="lab-results">
                  <h2 id="lab-results" className="mb-3 text-lg font-bold text-ink">
                    Results
                  </h2>
                  <ul className="grid gap-3 md:grid-cols-2">
                    {runs.map((r) => {
                      const model = ofType.find((m) => m.id === r.modelId);
                      return (
                        <li key={r.modelId} className="card-surface p-4">
                          <h3 className="font-bold text-ink">{model?.name ?? r.modelId}</h3>
                          {r.status === "running" ? (
                            <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground" role="status">
                              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                              Running…
                            </p>
                          ) : null}
                          {r.status === "error" ? (
                            <p className="mt-3 text-sm text-destructive" role="alert">
                              {r.error}
                            </p>
                          ) : null}
                          {r.result ? (
                            <>
                              <dl className="tabular mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-soft">
                                <div className="flex gap-1">
                                  <dt>Latency</dt>
                                  <dd className="font-semibold text-ink">{r.result.latencyMs} ms</dd>
                                </div>
                                <div className="flex gap-1">
                                  <dt>Tokens in</dt>
                                  <dd className="font-semibold text-ink">{r.result.inputTokens}</dd>
                                </div>
                                <div className="flex gap-1">
                                  <dt>Tokens out</dt>
                                  <dd className="font-semibold text-ink">{r.result.outputTokens}</dd>
                                </div>
                              </dl>
                              <pre className="mt-3 overflow-x-auto rounded-lg bg-surface-warm p-3 font-mono text-sm whitespace-pre-wrap text-ink">
                                {r.result.output}
                              </pre>
                              {DEMO_MODE ? <p className="mt-2 text-xs text-meta">Sample output</p> : null}
                            </>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
