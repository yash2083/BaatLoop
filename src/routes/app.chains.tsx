import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowDown,
  Forward,
  Loader2,
  Mic,
  PhoneCall,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AudioPlayer } from "@/components/conversation/AudioPlayer";
import { FamilyAvatar } from "@/components/family/FamilyAvatar";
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
import { formatWhen } from "@/lib/format";
import { languageName } from "@/lib/languages";
import { pageMeta } from "@/lib/seo";
import { cn } from "@/lib/utils";
import { service } from "@/services";
import { conversationsQuery, membersQuery, voiceChainQuery } from "@/services/queries";
import type { VoiceChainItem, VoiceChainSummary } from "@/types";

export const Route = createFileRoute("/app/chains")({
  validateSearch: (search: Record<string, unknown>): { conversationId?: string } => ({
    ...(typeof search["conversationId"] === "string" ? { conversationId: search["conversationId"] } : {}),
  }),
  head: () => ({
    meta: pageMeta("Voice Chains", "Pass a family story forward with connected voice notes and personal questions."),
  }),
  component: ChainsPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
});

function ChainsPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const { circleId } = useActiveCircle();
  const queryClient = useQueryClient();

  const convsQ = useQuery({ ...conversationsQuery(circleId), enabled: Boolean(circleId) });
  const membersQ = useQuery({ ...membersQuery(circleId), enabled: Boolean(circleId) });

  const convs = convsQ.data ?? [];
  const defaultConvId =
    convs.find((c) => c.conversationType !== "quest" && c.lastMessage && !c.lastMessage.snippet.startsWith("[Family Quest]"))
      ?.id ??
    convs[0]?.id ??
    "";
  const activeConvId = search.conversationId || defaultConvId;
  const chainQ = useQuery({ ...voiceChainQuery(activeConvId), enabled: Boolean(activeConvId) });

  const [summary, setSummary] = useState<VoiceChainSummary | null>(null);
  const [forwardItem, setForwardItem] = useState<VoiceChainItem | null>(null);
  const [forwardTargets, setForwardTargets] = useState<string[]>([]);
  const [forwardNote, setForwardNote] = useState("");
  const [forwardTitle, setForwardTitle] = useState("");

  // Quick reply composer (text or voice)
  const [replyText, setReplyText] = useState("");
  const [recording, setRecording] = useState(false);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [recordedSec, setRecordedSec] = useState(0);
  const recRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const startRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const rec = recRef.current;
      if (rec && rec.state !== "inactive") rec.stop();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, []);

  const discardVoiceReply = () => {
    if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    setRecordedUrl(null);
    setRecordedBlob(null);
    setRecordedSec(0);
  };

  const otherMembers = (membersQ.data ?? []).filter((m) => !m.isYou);

  const summarize = useMutation({
    mutationFn: () => service.summarizeVoiceChain(activeConvId),
    onSuccess: (res) => setSummary(res),
    onError: (err) => toast.error("Could not summarize chain", { description: friendlyError(err) }),
  });

  const forward = useMutation({
    mutationFn: () =>
      service.forwardMessageInChain(forwardItem!.id, {
        targetUserIds: forwardTargets,
        noteQuestion: forwardNote.trim(),
        ...(forwardTitle.trim() ? { title: forwardTitle.trim() } : {}),
      }),
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({ queryKey: ["conversations"] });
      await queryClient.invalidateQueries({ queryKey: ["voice-chain"] });
      await queryClient.invalidateQueries({ queryKey: ["connection-score", circleId] });
      setForwardItem(null);
      setForwardNote("");
      setForwardTitle("");
      setForwardTargets([]);
      toast.success("Forwarded this message into a new connected chain");
      void navigate({ to: "/app/chains", search: { conversationId: res.conversationId } });
    },
    onError: (err) => toast.error("Could not forward message", { description: friendlyError(err) }),
  });

  const sendReply = useMutation({
    mutationFn: async () => {
      if (recordedBlob) {
        return service.sendVoiceMessage(activeConvId, {
          blob: recordedBlob,
          durationSec: recordedSec,
          ...(replyText.trim() ? { caption: replyText.trim() } : {}),
        });
      }
      return service.sendTextMessage(activeConvId, replyText.trim());
    },
    onSuccess: async () => {
      setReplyText("");
      discardVoiceReply();
      await queryClient.invalidateQueries({ queryKey: ["voice-chain", activeConvId] });
      await queryClient.invalidateQueries({ queryKey: ["messages", activeConvId] });
      await queryClient.invalidateQueries({ queryKey: ["connection-score", circleId] });
      toast.success("Added to the voice chain");
    },
    onError: (err) => toast.error("Could not send reply", { description: friendlyError(err) }),
  });

  const toggleRecording = async () => {
    if (recording) {
      recRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        if (!mountedRef.current) return;
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || "audio/webm" });
        setRecordedBlob(blob);
        setRecordedUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return URL.createObjectURL(blob);
        });
        setRecordedSec(Math.min(180, Math.max(1, Math.round((Date.now() - startRef.current) / 1000))));
      };
      startRef.current = Date.now();
      recRef.current = mr;
      mr.start();
      setRecording(true);
    } catch {
      toast.error("Microphone permission is needed to record a voice reply");
    }
  };

  const chain = chainQ.data;
  const items = chain?.items ?? [];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Voice Chains"
        description="Pass a family story forward with your own voice reply or question — without exposing unrelated private messages."
        action={
          <Button asChild variant="outline">
            <Link to="/app/connect">
              <PhoneCall aria-hidden="true" />
              Family calls
            </Link>
          </Button>
        }
      />

      {/* Chain picker + summarize */}
      <section className="card-surface flex flex-col gap-3 p-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 flex-1">
          <Label htmlFor="chain-conv-select">Choose a conversation chain</Label>
          <Select
            value={activeConvId}
            onValueChange={(v) => {
              setSummary(null);
              void navigate({ to: "/app/chains", search: { conversationId: v } });
            }}
          >
            <SelectTrigger id="chain-conv-select" className="mt-1.5 bg-card">
              <SelectValue placeholder="Select a conversation" />
            </SelectTrigger>
            <SelectContent>
              {convs.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={!activeConvId || summarize.isPending}
            onClick={() => summarize.mutate()}
          >
            {summarize.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
            Summarize chain
          </Button>
          {activeConvId ? (
            <Button asChild variant="outline">
              <Link to="/app/conversations/$id" params={{ id: activeConvId }}>
                Full thread
              </Link>
            </Button>
          ) : null}
        </div>
      </section>

      {/* AI Summary & optional group call suggestion */}
      {summary ? (
        <section className="rounded-2xl border border-sage-deep/30 bg-sage-soft p-4 sm:p-5" aria-label="Chain summary">
          <p className="text-xs font-semibold tracking-wide text-sage-deep uppercase">Chain summary</p>
          <p className="mt-1.5 text-sm leading-relaxed text-ink">{summary.summary}</p>
          <p className="mt-2 text-sm font-semibold text-ink">Next question: {summary.followUpQuestion}</p>
          {summary.suggestGroupCall ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-card p-3">
              <p className="text-sm text-ink">{summary.groupCallReason ?? "Multiple relatives contributed — consider a group call together."}</p>
              <Button asChild size="sm">
                <Link to="/app/connect" search={{ callType: "group" }}>
                  <PhoneCall aria-hidden="true" />
                  Start a group call
                </Link>
              </Button>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Chronological connected timeline */}
      {convs.length === 0 ? (
        <EmptyState
          icon={Mic}
          title="Start your first conversation"
          description="Once a conversation has voice notes or text replies, you can connect and forward stories here."
          action={
            <Button asChild>
              <Link to="/app/conversations">Go to Conversations</Link>
            </Button>
          }
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Mic}
          title="No messages in this chain yet"
          description="Record a short voice note or write a story starter below."
        />
      ) : (
        <ol className="space-y-1">
          {items.map((item, idx) => (
            <li key={item.id} className="space-y-1">
              <article className="card-surface p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <FamilyAvatar name={item.senderName} />
                    <div>
                      <p className="font-bold text-ink">{item.senderName}</p>
                      <p className="text-xs text-meta">
                        {formatWhen(item.createdAt)} · {languageName(item.sourceLanguage)}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.forwardedFromMessageId ? <StatusBadge tone="brand">Forwarded link</StatusBadge> : null}
                    {item.addressedToName ? <StatusBadge tone="neutral">To {item.addressedToName}</StatusBadge> : null}
                  </div>
                </div>

                {item.chainNote ? (
                  <p className="mt-3 rounded-xl bg-ochre-soft px-3.5 py-2 text-sm font-medium text-ink">
                    “{item.chainNote}”
                  </p>
                ) : null}

                {item.audioUrl ? (
                  <div className="mt-3 rounded-xl bg-surface-warm p-3">
                    <AudioPlayer
                      src={item.audioUrl}
                      durationSec={item.durationSec ?? 5}
                      label={`Voice note from ${item.senderName}`}
                      seed={item.id}
                    />
                  </div>
                ) : null}

                {item.textBody ? <p className="mt-3 text-sm leading-relaxed text-ink">{item.textBody}</p> : null}
                {item.transcript && item.transcript !== item.textBody ? (
                  <p className="mt-2 rounded-lg bg-surface-warm p-2.5 text-xs text-ink-soft">
                    <span className="font-semibold text-ink">Transcript:</span> {item.transcript}
                  </p>
                ) : null}
                {item.translatedText ? (
                  <p className="mt-2 rounded-lg bg-sage-soft p-2.5 text-xs text-ink">
                    <span className="font-semibold text-sage-deep">Translation:</span> {item.translatedText}
                  </p>
                ) : null}

                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setForwardItem(item);
                      setForwardTargets(otherMembers[0] ? [otherMembers[0].id] : []);
                      setForwardNote("");
                      setForwardTitle(`Chain: ${chain?.title ?? "Family story"}`);
                    }}
                  >
                    <Forward aria-hidden="true" />
                    Forward with question
                  </Button>
                </div>
              </article>
              {idx < items.length - 1 ? (
                <div className="flex justify-center py-0.5 text-meta" aria-hidden="true">
                  <ArrowDown className="size-4" />
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      )}

      {/* Reply directly to the chain */}
      {activeConvId ? (
        <form
          className="card-surface space-y-3 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!replyText.trim() && !recordedBlob) return;
            sendReply.mutate();
          }}
        >
          <Label htmlFor="chain-reply">Add the next link to this chain</Label>
          <Textarea
            id="chain-reply"
            rows={2}
            placeholder="Write a reply or caption for your voice note…"
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
          />
          {recordedUrl && recordedBlob ? (
            <div className="space-y-2 rounded-xl bg-surface-warm p-3">
              <AudioPlayer src={recordedUrl} durationSec={recordedSec} label="Preview your voice reply" seed="chain-preview" />
              <Button type="button" variant="ghost" size="sm" onClick={discardVoiceReply}>
                Discard recording
              </Button>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant={recording ? "destructive" : "outline"} size="sm" onClick={() => void toggleRecording()}>
              {recording ? <Square aria-hidden="true" /> : <Mic aria-hidden="true" />}
              {recording ? "Stop recording" : recordedBlob ? `Re-record (${recordedSec}s)` : "Record voice"}
            </Button>
            <Button type="submit" size="sm" disabled={sendReply.isPending || (!replyText.trim() && !recordedBlob)}>
              {sendReply.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send aria-hidden="true" />}
              Send to chain
            </Button>
          </div>
        </form>
      ) : null}

      {/* Forward single message modal */}
      <Dialog open={forwardItem !== null} onOpenChange={(o) => !o && setForwardItem(null)}>
        <DialogContent>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (forwardTargets.length > 0) forward.mutate();
            }}
          >
            <DialogHeader>
              <DialogTitle>Pass this message forward</DialogTitle>
              <DialogDescription>
                <span className="mt-1 flex items-start gap-1.5 text-xs">
                  <ShieldCheck className="mt-0.5 size-4 shrink-0 text-sage-deep" aria-hidden="true" />
                  Only this single message and your personal question are shared — never unrelated private messages from this thread.
                </span>
              </DialogDescription>
            </DialogHeader>
            <div>
              <Label>Send to</Label>
              {otherMembers.length === 0 ? (
                <p className="mt-1 text-xs text-muted-foreground">Invite another family member in Family Circle to forward stories to them.</p>
              ) : (
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {otherMembers.map((m) => {
                    const active = forwardTargets.includes(m.id);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          setForwardTargets((prev) => (prev.includes(m.id) ? prev.filter((id) => id !== m.id) : [...prev, m.id]))
                        }
                        className={cn(
                          "min-h-9 cursor-pointer rounded-full border px-3 text-xs font-semibold",
                          active ? "border-terracotta bg-terracotta-soft text-terracotta-dark" : "border-border bg-card text-ink",
                        )}
                      >
                        {m.displayName}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <div>
              <Label htmlFor="fwd-title">New chain title (optional)</Label>
              <Input id="fwd-title" className="mt-1.5" value={forwardTitle} onChange={(e) => setForwardTitle(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="fwd-note">Your question or note</Label>
              <Textarea
                id="fwd-note"
                rows={3}
                className="mt-1.5"
                value={forwardNote}
                onChange={(e) => setForwardNote(e.target.value)}
                placeholder="e.g. Mom, do you remember this story from Nani's village?"
              />
            </div>
            <DialogFooter>
              <Button type="submit" disabled={forwardTargets.length === 0 || forward.isPending}>
                {forward.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Forward aria-hidden="true" />}
                Forward message
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
