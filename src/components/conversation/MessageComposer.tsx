import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AudioLines, Lightbulb, Loader2, Mic, Send, Square, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { VoiceRecorder } from "@/components/recorder/VoiceRecorder";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useSession } from "@/features/session/session";
import { friendlyError } from "@/lib/api/client";
import { service } from "@/services";
import type { Conversation, ConversationMessage, DictateResult } from "@/types";
import { ReplySuggestionPanel } from "./ReplySuggestionPanel";

export function MessageComposer({
  conversation,
  replyTo,
  onClearReply,
  suggestForMessageId,
}: {
  conversation: Conversation;
  replyTo: ConversationMessage | null;
  onClearReply: () => void;
  /** Latest message from someone else, used for "Suggest a reply". */
  suggestForMessageId: string | null;
}) {
  const queryClient = useQueryClient();
  const session = useSession();
  const [text, setText] = useState("");
  const [recording, setRecording] = useState(false);
  const [dictateOpen, setDictateOpen] = useState(false);
  const [dictating, setDictating] = useState(false);
  const [dictateBusy, setDictateBusy] = useState(false);
  const [dictateResult, setDictateResult] = useState<DictateResult | null>(null);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const textRef = useRef<HTMLTextAreaElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const dictateCancelledRef = useRef(false);

  const startDictation = async () => {
    setDictateResult(null);
    dictateCancelledRef.current = false;
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      toast.error("Dictation isn't supported in this browser");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (dictateCancelledRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (dictateCancelledRef.current) return;
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        if (blob.size === 0) return;
        setDictateBusy(true);
        service
          .dictateAudio(blob, session?.preferredSpokenLanguage ?? "en-IN")
          .then((res) => {
            if (!dictateCancelledRef.current) setDictateResult(res);
          })
          .catch((error: unknown) => {
            if (!dictateCancelledRef.current) {
              toast.error("Couldn't transcribe dictation", { description: friendlyError(error) });
            }
          })
          .finally(() => setDictateBusy(false));
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setDictating(true);
    } catch {
      toast.error("Microphone permission is needed for dictation");
    }
  };

  const stopDictation = (discard = false) => {
    if (discard) dictateCancelledRef.current = true;
    setDictating(false);
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== "inactive") rec.stop();
  };

  const insertDictation = (inserted: string) => {
    setText((prev) => {
      const base = prev.trimEnd();
      return base ? `${base} ${inserted}` : inserted;
    });
    setDictateOpen(false);
    textRef.current?.focus();
  };

  // Grow with the text, up to a comfortable limit.
  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  useEffect(() => {
    if (replyTo) textRef.current?.focus();
  }, [replyTo]);

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["messages", conversation.id] }),
      queryClient.invalidateQueries({ queryKey: ["conversations"] }),
    ]);

  const send = useMutation({
    mutationFn: () => service.sendTextMessage(conversation.id, text.trim(), undefined, replyTo?.id),
    onSuccess: async () => {
      setText("");
      onClearReply();
      await refresh();
    },
    onError: (error) => toast.error("Message not sent", { description: friendlyError(error) }),
  });

  const suggest = useMutation({
    mutationFn: (messageId: string) => service.suggestReplies(messageId),
  });

  const canSend = text.trim().length > 0 && !send.isPending;

  return (
    <div className="border-t border-border bg-background/95 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] backdrop-blur-sm sm:px-0">
      {showSuggestions ? (
        <ReplySuggestionPanel
          loading={suggest.isPending}
          error={suggest.isError}
          suggestions={suggest.data ?? []}
          onClose={() => setShowSuggestions(false)}
          onPick={(s) => {
            setText(s);
            setShowSuggestions(false);
            textRef.current?.focus();
          }}
        />
      ) : null}

      {replyTo ? (
        <p className="mb-2 flex items-center justify-between gap-2 rounded-lg bg-secondary py-1 pr-1 pl-3 text-sm text-ink">
          <span className="truncate">
            Replying to <strong>{replyTo.sender.displayName}</strong>
          </span>
          <Button variant="ghost" size="icon" aria-label="Cancel reply" onClick={onClearReply}>
            <X aria-hidden="true" />
          </Button>
        </p>
      ) : null}

      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!canSend) return;
          setShowSuggestions(false);
          send.mutate();
        }}
      >
        <div className="min-w-0 flex-1 rounded-xl border border-input bg-card focus-within:outline-2 focus-within:outline-ring">
          <label htmlFor="composer-text" className="sr-only">
            Write a message
          </label>
          <textarea
            id="composer-text"
            ref={textRef}
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (canSend) send.mutate();
              }
            }}
            placeholder="Write a message…"
            className="block max-h-40 min-h-12 w-full resize-none bg-transparent px-3.5 py-3 text-base text-ink outline-hidden placeholder:text-meta"
          />
          <div className="flex flex-wrap items-center justify-between gap-1 px-1.5 pb-1.5">
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-10 text-ink-soft"
                disabled={!suggestForMessageId}
                onClick={() => {
                  if (!suggestForMessageId) return;
                  setShowSuggestions(true);
                  suggest.mutate(suggestForMessageId);
                }}
              >
                <Lightbulb aria-hidden="true" />
                Suggest a reply
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-10 text-ink-soft"
                onClick={() => {
                  setDictateResult(null);
                  setDictateOpen(true);
                }}
              >
                <AudioLines aria-hidden="true" />
                Dictate
              </Button>
            </div>
          </div>
        </div>

        {text.trim().length > 0 ? (
          <Button type="submit" size="icon-lg" className="shrink-0 rounded-full" aria-label="Send message" disabled={!canSend}>
            {send.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send aria-hidden="true" />}
          </Button>
        ) : (
          <Button
            type="button"
            size="icon-lg"
            className="shrink-0 rounded-full"
            aria-label="Record a voice message"
            onClick={() => setRecording(true)}
          >
            <Mic aria-hidden="true" />
          </Button>
        )}
      </form>

      <Dialog open={recording} onOpenChange={setRecording}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record a voice message</DialogTitle>
            <DialogDescription>For “{conversation.title}”. Nothing is sent until you press Send.</DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <VoiceRecorder
              conversations={[conversation]}
              defaultConversationId={conversation.id}
              lockConversation
              onSent={() => setRecording(false)}
              onUseText={() => {
                setRecording(false);
                textRef.current?.focus();
              }}
            />
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={dictateOpen}
        onOpenChange={(open) => {
          if (!open) {
            stopDictation(true);
            setDictateResult(null);
            setDictateBusy(false);
          }
          setDictateOpen(open);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Dictate a message</DialogTitle>
            <DialogDescription>
              Speak naturally — you'll see both the raw transcript and polished text before adding it to your message.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="flex justify-center">
              {dictating ? (
                <Button type="button" size="lg" variant="destructive" onClick={() => stopDictation(false)}>
                  <Square aria-hidden="true" />
                  Stop dictating
                </Button>
              ) : (
                <Button type="button" size="lg" disabled={dictateBusy} onClick={() => void startDictation()}>
                  {dictateBusy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <AudioLines aria-hidden="true" />}
                  {dictateBusy ? "Transcribing…" : "Start dictation"}
                </Button>
              )}
            </div>
            {dictateResult ? (
              <div className="space-y-3">
                <div className="rounded-xl border border-border bg-surface-warm p-3">
                  <p className="text-xs font-semibold tracking-wide text-ink-soft uppercase">Raw transcript</p>
                  <p className="mt-1 text-sm text-ink">{dictateResult.rawTranscript}</p>
                </div>
                <div className="rounded-xl border border-sage/40 bg-sage-soft p-3">
                  <p className="text-xs font-semibold tracking-wide text-sage-deep uppercase">Polished text</p>
                  <p className="mt-1 text-base text-ink">{dictateResult.polishedText}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" onClick={() => insertDictation(dictateResult.polishedText)}>
                    Add polished text
                  </Button>
                  <Button type="button" variant="outline" onClick={() => insertDictation(dictateResult.rawTranscript)}>
                    Add raw transcript
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
