import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Bot, Mic, Phone, PhoneForwarded, Trash2, XCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { MODE_META, STATUS_META, TRANSFER_META, formatCallDuration } from "@/components/calling/call-labels";
import { FamilyAvatar } from "@/components/family/FamilyAvatar";
import { ConfirmDialog } from "@/components/feedback/ConfirmDialog";
import { RouteError, RoutePending } from "@/components/feedback/RouteStates";
import { StatusBadge } from "@/components/feedback/StatusBadge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { friendlyError } from "@/lib/api/client";
import { formatWhen } from "@/lib/format";
import { languageName } from "@/lib/languages";
import { pageMeta } from "@/lib/seo";
import { cn } from "@/lib/utils";
import { service } from "@/services";
import { voiceCallQuery } from "@/services/queries";

export const Route = createFileRoute("/app/calls/$callId")({
  loader: ({ context, params }) => context.queryClient.ensureQueryData(voiceCallQuery(params.callId)),
  head: () => ({ meta: pageMeta("Call Status", "View your AI Family Connect call outcome, summary and transfer status.") }),
  component: CallStatusPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
});

function CallStatusPage() {
  const { callId } = Route.useParams();
  const queryClient = useQueryClient();
  const { data: call } = useSuspenseQuery(voiceCallQuery(callId));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);

  const cancelCall = useMutation({
    mutationFn: () => service.cancelVoiceCall(call.id),
    onSuccess: (next) => {
      queryClient.setQueryData(voiceCallQuery(call.id).queryKey, next);
      toast.success("Call cancelled");
    },
    onError: (err) => toast.error("Could not cancel call", { description: friendlyError(err) }),
  });

  const deleteContent = useMutation({
    mutationFn: () => service.deleteVoiceCallContent(call.id),
    onSuccess: (next) => {
      queryClient.setQueryData(voiceCallQuery(call.id).queryKey, next);
      toast.success("Transcript and summary deleted");
    },
    onError: (err) => toast.error("Could not delete content", { description: friendlyError(err) }),
  });

  const st = STATUS_META[call.status];
  const tx = TRANSFER_META[call.transferStatus];
  const ModeIcon = call.callMode === "connect_me" ? PhoneForwarded : Bot;
  const active = !st.terminal;
  const canDelete = Boolean(call.summary || call.transcriptAvailable);

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="flex items-center gap-2">
        <Button asChild variant="ghost" className="-ml-3 text-ink">
          <Link to="/app/family">
            <ArrowLeft aria-hidden="true" />
            Back to family
          </Link>
        </Button>
      </div>

      <section className="card-surface p-6 text-center sm:p-8" aria-live="polite">
        <div className="relative mx-auto flex size-24 items-center justify-center">
          {active ? (
            <span
              className="absolute inset-0 rounded-full border-2 border-terracotta/40 motion-safe:animate-ping"
              aria-hidden="true"
            />
          ) : null}
          <FamilyAvatar name={call.recipientName} size="lg" className="size-20 text-2xl" />
        </div>

        <h1 className="mt-4 text-2xl font-extrabold text-ink">{call.recipientName}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {call.recipientPhoneMasked ? `${call.recipientPhoneMasked} · ` : ""}
          {languageName(call.preferredLanguage)} · {call.callPurpose}
        </p>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <StatusBadge tone={st.tone} icon={Phone}>
            {st.label}
          </StatusBadge>
          <StatusBadge tone={call.callMode === "connect_me" ? "brand" : "info"} icon={ModeIcon}>
            {MODE_META[call.callMode].label}
          </StatusBadge>
        </div>

        {active ? (
          <div className="mx-auto mt-5 flex h-8 items-end justify-center gap-1" aria-hidden="true">
            {[0.4, 0.75, 1, 0.65, 0.9, 0.5, 0.8].map((h, i) => (
              <span
                key={i}
                className={cn(
                  "w-1.5 rounded-full bg-terracotta/70 motion-safe:animate-pulse",
                )}
                style={{ height: `${Math.round(h * 100)}%`, animationDelay: `${i * 120}ms` }}
              />
            ))}
          </div>
        ) : null}

        {call.callMode === "connect_me" ? (
          <div className="mt-5 rounded-xl bg-surface-warm p-3.5 text-sm">
            <p className="text-xs font-semibold tracking-wide text-ink-soft uppercase">Human transfer outcome</p>
            <div className="mt-2 flex justify-center">
              <StatusBadge tone={tx.tone}>{tx.label}</StatusBadge>
            </div>
            {call.callerPhoneMasked ? (
              <p className="mt-1.5 text-xs text-meta">Transfer destination: {call.callerPhoneMasked}</p>
            ) : null}
          </div>
        ) : null}

        <dl className="tabular mt-5 grid grid-cols-2 gap-3 rounded-xl bg-surface-warm p-3.5 text-left text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs text-meta">Duration</dt>
            <dd className="mt-0.5 font-semibold text-ink">{formatCallDuration(call.durationSeconds)}</dd>
          </div>
          <div>
            <dt className="text-xs text-meta">Started</dt>
            <dd className="mt-0.5 font-semibold text-ink">{formatWhen(call.initiatedAt)}</dd>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <dt className="text-xs text-meta">Transcript saved</dt>
            <dd className="mt-0.5 font-semibold text-ink">{call.transcriptAvailable ? "Yes (consented)" : "No"}</dd>
          </div>
        </dl>

        {call.failureReason ? (
          <p className="mt-4 rounded-xl bg-danger-soft p-3 text-sm text-ink" role="alert">
            {call.failureReason}
          </p>
        ) : null}

        {call.summary ? (
          <div className="mt-4 rounded-xl border border-sage/40 bg-sage-soft p-4 text-left">
            <p className="text-xs font-semibold tracking-wide text-sage-deep uppercase">Call summary · AI-generated</p>
            <p className="mt-1.5 text-sm leading-relaxed text-ink">{call.summary}</p>
          </div>
        ) : null}

        {call.transcriptAvailable && call.transcript ? (
          <div className="mt-4 text-left">
            <Collapsible open={showTranscript} onOpenChange={setShowTranscript}>
              <CollapsibleTrigger asChild>
                <Button type="button" variant="outline" className="w-full">
                  {showTranscript ? "Hide transcript" : "Show saved transcript"}
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent className="mt-2 space-y-2 rounded-xl border border-border bg-card p-3.5">
                {call.transcript.map((turn, idx) => (
                  <p key={idx} className="text-sm text-ink">
                    <span className="font-semibold capitalize text-ink-soft">{turn.role}: </span>
                    {turn.text}
                  </p>
                ))}
              </CollapsibleContent>
            </Collapsible>
          </div>
        ) : null}

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:justify-center">
          {call.status === "preparing" ? (
            <Button variant="outline" disabled={cancelCall.isPending} onClick={() => cancelCall.mutate()}>
              <XCircle aria-hidden="true" />
              Cancel call
            </Button>
          ) : null}
          <Button asChild size="lg">
            <Link to="/app/record">
              <Mic aria-hidden="true" />
              Send a follow-up voice message
            </Link>
          </Button>
          <Button asChild variant="outline" size="lg">
            <Link to="/app/family">
              <Phone aria-hidden="true" />
              Call again
            </Link>
          </Button>
        </div>

        {canDelete ? (
          <div className="mt-4">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-destructive"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 aria-hidden="true" />
              Delete transcript & summary
            </Button>
          </div>
        ) : null}
      </section>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete call transcript and summary?"
        description="This permanently removes the stored call text while keeping the call metadata in your history."
        confirmLabel="Delete content"
        onConfirm={() => deleteContent.mutate()}
      />
    </div>
  );
}
