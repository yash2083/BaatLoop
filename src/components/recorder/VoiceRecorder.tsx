import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Mic, RotateCcw, Send, Square, Trash2, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AudioPlayer } from "@/components/conversation/AudioPlayer";
import { ConfirmDialog } from "@/components/feedback/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { friendlyError } from "@/lib/api/client";
import { formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";
import { service } from "@/services";
import type { Conversation } from "@/types";
import { AudioPermissionHelp } from "./AudioPermissionHelp";
import { useVoiceRecorder } from "./useVoiceRecorder";

export function VoiceRecorder({
  conversations,
  defaultConversationId,
  lockConversation = false,
  onSent,
  onUseText,
}: {
  conversations: Conversation[];
  defaultConversationId: string | null;
  lockConversation?: boolean;
  onSent: (conversationId: string) => void;
  onUseText: () => void;
}) {
  const recorder = useVoiceRecorder();
  const queryClient = useQueryClient();
  const [conversationId, setConversationId] = useState(defaultConversationId ?? conversations[0]?.id ?? "");
  const [caption, setCaption] = useState("");
  const [progress, setProgress] = useState(0);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const idempotencyKeyRef = useRef<string | null>(null);
  const target = conversations.find((c) => c.id === conversationId);

  // Assign a single idempotency key per recorded take so retries never create duplicates.
  useEffect(() => {
    if (recorder.recording) {
      idempotencyKeyRef.current =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    } else {
      idempotencyKeyRef.current = null;
    }
  }, [recorder.recording]);

  // Warn before accidentally closing/leaving the page with an unsent take.
  useEffect(() => {
    if (recorder.phase !== "preview" && recorder.phase !== "recording") return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [recorder.phase]);

  const send = useMutation({
    mutationFn: async () => {
      if (!recorder.recording || !conversationId) throw new Error("Nothing to send");
      setProgress(0);
      return service.sendVoiceMessage(
        conversationId,
        {
          blob: recorder.recording.blob,
          durationSec: recorder.recording.durationSec,
          caption,
          ...(idempotencyKeyRef.current ? { idempotencyKey: idempotencyKeyRef.current } : {}),
        },
        setProgress,
      );
    },
    onSuccess: async (message) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["messages", message.conversationId] }),
        queryClient.invalidateQueries({ queryKey: ["conversations"] }),
      ]);
      toast.success("Voice message sent", { description: "We're preparing the transcript and translation." });
      recorder.release();
      setCaption("");
      onSent(message.conversationId);
    },
  });

  const { phase } = recorder;

  return (
    <div className="flex flex-col items-center text-center">
      {!lockConversation && conversations.length > 0 ? (
        <div className="mb-6 w-full max-w-sm text-left">
          <Label htmlFor="record-target">Send to</Label>
          <Select value={conversationId} onValueChange={setConversationId} disabled={send.isPending}>
            <SelectTrigger id="record-target" className="mt-1.5">
              <SelectValue placeholder="Choose a conversation" />
            </SelectTrigger>
            <SelectContent>
              {conversations.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}

      {phase === "idle" || phase === "requesting" ? (
        <>
          <button
            type="button"
            onClick={() => void recorder.start()}
            disabled={phase === "requesting" || !conversationId}
            aria-label="Start recording"
            className="flex size-28 cursor-pointer items-center justify-center rounded-full bg-primary text-primary-foreground shadow-(--shadow-raised) transition-colors duration-150 hover:bg-terracotta-dark disabled:cursor-not-allowed disabled:opacity-60 sm:size-32"
          >
            {phase === "requesting" ? (
              <Loader2 className="size-10 animate-spin" aria-hidden="true" />
            ) : (
              <Mic className="size-12" aria-hidden="true" />
            )}
          </button>
          <p className="mt-5 text-lg font-bold text-ink" role="status">
            {phase === "requesting" ? "Waiting for microphone permission…" : "Tap to start recording"}
          </p>
          <p className="mt-1 max-w-xs text-muted-foreground">
            Speak in the language you love. Up to {Math.round(recorder.maxSeconds / 60)} minutes.
          </p>
        </>
      ) : null}

      {phase === "recording" ? (
        <>
          <p className="inline-flex items-center gap-2 rounded-full bg-danger-soft px-3.5 py-1.5 text-sm font-bold text-destructive" role="status">
            <Mic className="size-4" aria-hidden="true" />
            Recording
          </p>
          <p className="tabular mt-4 font-display text-5xl font-extrabold text-ink" aria-label="Recording time">
            {formatDuration(recorder.seconds)}
          </p>
          <div className="mt-5 flex h-14 w-full max-w-xs items-center justify-center gap-1" aria-hidden="true">
            {recorder.levels.map((level, i) => (
              <span
                key={i}
                className="w-1.5 rounded-full bg-primary transition-[height] duration-100"
                style={{ height: `${Math.max(8, Math.round(level * 100))}%` }}
              />
            ))}
          </div>
          <div className="mt-6 flex items-center gap-4">
            <Button variant="outline" size="lg" onClick={recorder.discard}>
              <Trash2 aria-hidden="true" />
              Cancel
            </Button>
            <Button size="lg" onClick={recorder.stop} className="min-w-36">
              <Square className="fill-current" aria-hidden="true" />
              Stop
            </Button>
          </div>
        </>
      ) : null}

      {phase === "preview" && recorder.recording ? (
        <div className="w-full max-w-md text-left">
          <p className="text-center text-lg font-bold text-ink" role="status">
            {send.isPending ? "Sending your message…" : "Recording stopped — listen before you send"}
          </p>
          <div className="mt-4 rounded-2xl bg-surface-warm p-4">
            <AudioPlayer
              src={recorder.recording.url}
              durationSec={recorder.recording.durationSec}
              label="Your recording preview"
              seed="preview"
            />
          </div>
          <div className="mt-4">
            <Label htmlFor="record-caption">Add a note (optional)</Label>
            <Input
              id="record-caption"
              className="mt-1.5"
              value={caption}
              maxLength={140}
              disabled={send.isPending}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="e.g. For Amma"
            />
          </div>
          {target ? (
            <p className="mt-3 text-sm text-muted-foreground">
              Sending to <strong className="text-ink">{target.title}</strong>
            </p>
          ) : null}

          {send.isPending ? (
            <div className="mt-4" role="status" aria-live="polite">
              <Progress value={Math.round(progress * 100)} aria-label="Upload progress" />
              <p className="tabular mt-2 text-sm text-muted-foreground">
                Uploading… {Math.round(progress * 100)}%. Please keep this screen open.
              </p>
            </div>
          ) : null}

          {send.isError ? (
            <p className="mt-4 flex items-start gap-2 rounded-xl bg-danger-soft p-3 text-sm font-semibold text-ink" role="alert">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
              Your recording wasn't sent. {friendlyError(send.error)} It's still here — try again.
            </p>
          ) : null}

          <div className={cn("mt-5 grid gap-3", "grid-cols-2")}>
            <Button variant="outline" size="lg" disabled={send.isPending} onClick={() => setConfirmDiscard(true)}>
              <RotateCcw aria-hidden="true" />
              Re-record
            </Button>
            <Button size="lg" disabled={send.isPending || !conversationId} onClick={() => send.mutate()}>
              {send.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send aria-hidden="true" />}
              {send.isError ? "Try again" : "Send"}
            </Button>
          </div>
          <ConfirmDialog
            open={confirmDiscard}
            onOpenChange={setConfirmDiscard}
            title="Discard this recording?"
            description="Your recording will be deleted and you can start a new one."
            confirmLabel="Discard"
            onConfirm={() => {
              send.reset();
              recorder.discard();
            }}
          />
        </div>
      ) : null}

      {phase === "denied" || phase === "unsupported" ? (
        <div className="w-full max-w-md">
          <AudioPermissionHelp unsupported={phase === "unsupported"}>
            {phase === "denied" ? (
              <Button onClick={() => void recorder.start()}>
                <Mic aria-hidden="true" />
                Try again
              </Button>
            ) : null}
            <Button variant="outline" onClick={onUseText}>
              Write a message instead
            </Button>
          </AudioPermissionHelp>
        </div>
      ) : null}
    </div>
  );
}
