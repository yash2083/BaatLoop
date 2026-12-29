import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  BookHeart,
  CheckCircle2,
  Compass,
  FileText,
  History,
  Loader2,
  Mic,
  Paperclip,
  Plus,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { AudioPlayer } from "@/components/conversation/AudioPlayer";
import { ConfirmDialog } from "@/components/feedback/ConfirmDialog";
import { RouteError, RoutePending } from "@/components/feedback/RouteStates";
import { StatusBadge } from "@/components/feedback/StatusBadge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useActiveCircle } from "@/hooks/use-circle";
import { friendlyError } from "@/lib/api/client";
import { pageMeta } from "@/lib/seo";
import { cn } from "@/lib/utils";
import { service } from "@/services";
import { chatSessionQuery, chatSessionsQuery, documentsQuery, profileQuery } from "@/services/queries";
import type { ChatActionPreview, ChatMessage } from "@/types";

interface AskSearch {
  documentId?: string;
  q?: string;
}

export const Route = createFileRoute("/app/ask")({
  validateSearch: (search: Record<string, unknown>): AskSearch => {
    const out: AskSearch = {};
    if (typeof search["documentId"] === "string" && search["documentId"]) out.documentId = search["documentId"];
    if (typeof search["q"] === "string" && search["q"]) out.q = search["q"];
    return out;
  },
  head: () => ({ meta: pageMeta("Ask BaatLoop", "Your family's memories. One intelligent conversation.") }),
  component: AskBaatLoopPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
});

const LANG_OPTIONS = [
  { code: "en-IN", label: "English" },
  { code: "hi-IN", label: "Hindi" },
  { code: "kn-IN", label: "Kannada" },
  { code: "bn-IN", label: "Bengali" },
  { code: "ta-IN", label: "Tamil" },
  { code: "te-IN", label: "Telugu" },
  { code: "mr-IN", label: "Marathi" },
  { code: "gu-IN", label: "Gujarati" },
  { code: "ml-IN", label: "Malayalam" },
  { code: "pa-IN", label: "Punjabi" },
  { code: "od-IN", label: "Odia" },
];

const SUGGESTED_STARTERS = [
  "What recipes has our family saved?",
  "Tell me about our family traditions and festivals.",
  "Create a Family Quest from one of our saved memories.",
  "What childhood stories have been shared so far?",
];

function EvidenceBadge({ status }: { status: string }) {
  if (status === "grounded") return <StatusBadge tone="positive">Grounded in family memories</StatusBadge>;
  if (status === "document_grounded") return <StatusBadge tone="info">Document Q&A · cited</StatusBadge>;
  if (status === "action_preview") return <StatusBadge tone="brand">Action preview · review first</StatusBadge>;
  return <StatusBadge tone="warning">Not found in saved memories</StatusBadge>;
}

function AskBaatLoopPage() {
  const { documentId: initialDocId, q: initialQ } = Route.useSearch();
  const { circleId } = useActiveCircle();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [activeSessionId, setActiveSessionId] = useState<string>("");
  const [language, setLanguage] = useState("en-IN");
  const [langInitialized, setLangInitialized] = useState(false);
  const [selectedDocId, setSelectedDocId] = useState<string>(initialDocId ?? "__all__");
  const [speakReply, setSpeakReply] = useState(false);
  const [input, setInput] = useState(initialQ ?? "");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [dismissedActions, setDismissedActions] = useState<string[]>([]);
  const [localMessages, setLocalMessages] = useState<ChatMessage[]>([]);
  const [deleteSessionTarget, setDeleteSessionTarget] = useState<{ id: string; title: string } | null>(null);

  const [recording, setRecording] = useState(false);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const sessions = useQuery({ ...chatSessionsQuery(circleId), enabled: Boolean(circleId) });
  const docs = useQuery({ ...documentsQuery(circleId), enabled: Boolean(circleId) });
  const profile = useQuery(profileQuery());
  const readyDocs = (docs.data ?? []).filter((d) => d.status === "ready");
  const sessionDetail = useQuery({ ...chatSessionQuery(activeSessionId), enabled: Boolean(activeSessionId), retry: false });

  useEffect(() => {
    if (!langInitialized && profile.data?.preferredSpokenLanguage) {
      setLanguage(profile.data.preferredSpokenLanguage);
      setLangInitialized(true);
    }
  }, [langInitialized, profile.data?.preferredSpokenLanguage]);

  // Keep selectedDocId aligned if the user opens /app/ask?documentId=... while already on this route.
  useEffect(() => {
    if (initialDocId) {
      setSelectedDocId(initialDocId);
      setActiveSessionId("");
      setLocalMessages([]);
    }
  }, [initialDocId]);

  useEffect(() => {
    if (!activeSessionId && sessions.data && sessions.data.length > 0 && !initialDocId && selectedDocId === "__all__") {
      setActiveSessionId(sessions.data[0]!.id);
    }
  }, [activeSessionId, sessions.data, initialDocId, selectedDocId]);

  useEffect(() => {
    if (sessionDetail.data?.messages) {
      setLocalMessages(sessionDetail.data.messages);
    }
    if (sessionDetail.data?.selectedLanguage && !initialDocId) {
      setLanguage(sessionDetail.data.selectedLanguage);
      setLangInitialized(true);
    }
  }, [sessionDetail.data?.messages, sessionDetail.data?.selectedLanguage, initialDocId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [localMessages.length]);

  const ensureSession = async (): Promise<string> => {
    if (activeSessionId) return activeSessionId;
    const s = await service.createChatSession({
      circleId,
      selectedLanguage: language,
      ...(selectedDocId !== "__all__" ? { documentId: selectedDocId } : {}),
    });
    setActiveSessionId(s.id);
    await queryClient.invalidateQueries({ queryKey: ["chat-sessions", circleId] });
    return s.id;
  };

  const newSession = useMutation({
    mutationFn: () =>
      service.createChatSession({
        circleId,
        selectedLanguage: language,
        ...(selectedDocId !== "__all__" ? { documentId: selectedDocId } : {}),
      }),
    onSuccess: async (s) => {
      setActiveSessionId(s.id);
      setLocalMessages([]);
      setHistoryOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["chat-sessions", circleId] });
    },
    onError: (err) => toast.error("Could not start chat", { description: friendlyError(err) }),
  });

  const removeSession = useMutation({
    mutationFn: (sid: string) => service.deleteChatSession(sid),
    onMutate: async (sid: string) => {
      await queryClient.cancelQueries({ queryKey: ["chat-session", sid] });
      await queryClient.cancelQueries({ queryKey: ["chat-sessions", circleId] });
      queryClient.removeQueries({ queryKey: ["chat-session", sid] });
      const prevList = queryClient.getQueryData<typeof sessions.data>(["chat-sessions", circleId]);
      queryClient.setQueryData<typeof sessions.data>(["chat-sessions", circleId], (old) =>
        old ? old.filter((s) => s.id !== sid) : old,
      );
      const wasActive = activeSessionId === sid;
      if (wasActive) {
        setActiveSessionId("");
        setLocalMessages([]);
      }
      return { wasActive, sid, prevList };
    },
    onSuccess: async (_r, sid) => {
      queryClient.removeQueries({ queryKey: ["chat-session", sid] });
      await queryClient.invalidateQueries({ queryKey: ["chat-sessions", circleId] });
    },
    onError: (err, _sid, ctx) => {
      if (ctx?.prevList) queryClient.setQueryData(["chat-sessions", circleId], ctx.prevList);
      if (ctx?.wasActive) setActiveSessionId(ctx.sid);
      toast.error("Could not delete chat", { description: friendlyError(err) });
    },
  });

  const sendText = useMutation({
    mutationFn: async (text: string) => {
      const sid = await ensureSession();
      const tmpId = `tmp-${Date.now()}`;
      const optimistic: ChatMessage = {
        id: tmpId,
        sessionId: sid,
        role: "user",
        content: text,
        responseLanguage: language,
        evidenceStatus: "grounded",
        sourceMemories: [],
        supportingDocuments: [],
        suggestedQuestions: [],
        suggestedActions: [],
        createdAt: new Date().toISOString(),
      };
      setLocalMessages((prev) => [...prev, optimistic]);
      try {
        const reply = await service.sendChatMessage(sid, {
          text,
          languageCode: language,
          speakReply,
          allowGeneralFallback: false,
        });
        return { sid, reply };
      } catch (err) {
        setLocalMessages((prev) => prev.filter((m) => m.id !== tmpId));
        throw err;
      }
    },
    onSuccess: async ({ sid, reply }) => {
      setInput("");
      setLocalMessages((prev) => [...prev, reply]);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["chat-sessions", circleId] }),
        queryClient.invalidateQueries({ queryKey: ["chat-session", sid] }),
      ]);
    },
    onError: (err) => toast.error("Could not get an answer", { description: friendlyError(err) }),
  });

  const sendVoice = useMutation({
    mutationFn: async (blob: Blob) => {
      const sid = await ensureSession();
      const reply = await service.sendVoiceChatQuery({
        sessionId: sid,
        audio: blob,
        languageCode: language,
        speakReply: true,
      });
      return { sid, reply };
    },
    onSuccess: async ({ sid }) => {
      setRecordedBlob(null);
      const fresh = await service.getChatSession(sid);
      setLocalMessages(fresh.messages);
      await queryClient.invalidateQueries({ queryKey: ["chat-sessions", circleId] });
      await queryClient.invalidateQueries({ queryKey: ["chat-session", sid] });
    },
    onError: (err) => toast.error("Could not process voice query", { description: friendlyError(err) }),
  });

  const confirmAction = useMutation({
    mutationFn: ({ messageId, preview }: { messageId: string; preview: ChatActionPreview }) =>
      service.confirmChatAction({
        circleId,
        actionType: preview.actionType,
        payload: preview.payload,
        messageId,
        actionId: preview.actionId,
      }),
    onSuccess: async (res, { messageId, preview }) => {
      setLocalMessages((prev) =>
        prev.map((m) =>
          m.id !== messageId
            ? m
            : {
                ...m,
                suggestedActions: m.suggestedActions.map((a) =>
                  a.actionId === preview.actionId
                    ? { ...a, status: "approved" as const, createdId: res.createdId, redirectTo: res.redirectTo }
                    : a,
                ),
              },
        ),
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["quests", circleId] }),
        queryClient.invalidateQueries({ queryKey: ["memories", circleId] }),
        queryClient.invalidateQueries({ queryKey: ["three-generations", circleId] }),
        queryClient.invalidateQueries({ queryKey: ["chat-session", activeSessionId] }),
      ]);
      toast.success(`Created: ${res.title}`, {
        action: { label: "Open", onClick: () => void navigate({ to: res.redirectTo as never }) },
      });
    },
    onError: (err) => toast.error("Could not complete action", { description: friendlyError(err) }),
  });

  const dismissAction = useMutation({
    mutationFn: ({ messageId, actionId }: { messageId: string; actionId: string }) =>
      service.dismissChatAction({ messageId, actionId }),
    onSuccess: (_r, { messageId, actionId }) => {
      setDismissedActions((prev) => [...prev, actionId]);
      setLocalMessages((prev) =>
        prev.map((m) =>
          m.id !== messageId
            ? m
            : {
                ...m,
                suggestedActions: m.suggestedActions.map((a) =>
                  a.actionId === actionId ? { ...a, status: "dismissed" as const } : a,
                ),
              },
        ),
      );
    },
    onError: (err) => toast.error("Could not dismiss action", { description: friendlyError(err) }),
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
        setRecordedBlob(new Blob(chunksRef.current, { type: mr.mimeType || "audio/webm" }));
      };
      recRef.current = mr;
      mr.start();
      setRecording(true);
    } catch {
      toast.error("Microphone permission is needed to ask by voice");
    }
  };

  const sessionListUI = (
    <div className="flex h-full flex-col gap-3">
      <Button
        className="w-full"
        disabled={newSession.isPending || !circleId}
        onClick={() => {
          // Reuse current empty session instead of spawning duplicate blank chats.
          if (localMessages.length === 0 && activeSessionId) {
            setSelectedDocId("__all__");
            setInput("");
            setHistoryOpen(false);
            return;
          }
          newSession.mutate();
        }}
      >
        <Plus aria-hidden="true" />
        New chat
      </Button>
      <div className="flex-1 space-y-1.5 overflow-y-auto">
        {(sessions.data ?? []).length === 0 ? (
          <p className="px-2 py-4 text-center text-xs text-meta">Your family memory chats appear here.</p>
        ) : (
          (sessions.data ?? []).map((s) => (
            <div
              key={s.id}
              className={cn(
                "group flex items-center gap-1 rounded-lg px-2 py-1.5 transition-colors",
                s.id === activeSessionId ? "bg-terracotta-soft text-ink" : "hover:bg-surface-warm text-ink-soft",
              )}
            >
              <button
                type="button"
                className="line-clamp-2 min-w-0 flex-1 cursor-pointer text-left text-sm leading-snug font-medium break-words"
                onClick={() => {
                  setActiveSessionId(s.id);
                  setSelectedDocId(s.documentId ?? "__all__");
                  setHistoryOpen(false);
                }}
              >
                {s.title}
              </button>
              <Button
                variant="ghost"
                size="icon"
                className="size-10 shrink-0 opacity-70 hover:opacity-100"
                aria-label={`Delete chat ${s.title}`}
                onClick={() => setDeleteSessionTarget({ id: s.id, title: s.title })}
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
              </Button>
            </div>
          ))
        )}
      </div>
    </div>
  );

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!input.trim() || sendText.isPending) return;
    sendText.mutate(input.trim());
  };

  return (
    <div className="mx-auto grid w-full min-w-0 max-w-6xl grid-cols-1 gap-4 lg:grid-cols-[272px_minmax(0,1fr)] lg:gap-5">
      <aside className="card-surface hidden h-[calc(100dvh-116px)] p-4 lg:sticky lg:top-[84px] lg:block" aria-label="Chat history">
        {sessionListUI}
      </aside>

      <div className="flex min-w-0 w-full min-h-[calc(100dvh-150px)] flex-col gap-3 lg:min-h-[calc(100dvh-116px)] lg:gap-4">
        {/* Top Controls */}
        <header className="card-surface flex w-full min-w-0 flex-col gap-2.5 p-3 sm:flex-row sm:flex-wrap sm:items-center sm:p-4">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Button variant="outline" size="icon" className="shrink-0 lg:hidden" aria-label="Chat history" onClick={() => setHistoryOpen(true)}>
              <History aria-hidden="true" />
            </Button>
            <div className="min-w-0 flex-1">
              <h1 className="flex items-center gap-2 text-lg font-extrabold text-ink sm:text-xl">
                <Sparkles className="size-5 shrink-0 text-terracotta-dark" aria-hidden="true" />
                <span>Ask BaatLoop</span>
              </h1>
              <p className="text-xs leading-snug text-meta">Grounded answers from saved family memories & documents</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
            <Select value={language} onValueChange={setLanguage}>
              <SelectTrigger className="h-10 w-full bg-background text-xs sm:w-32" aria-label="Response language">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LANG_OPTIONS.map((l) => (
                  <SelectItem key={l.code} value={l.code}>
                    {l.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={selectedDocId}
              onValueChange={(v) => {
                setSelectedDocId(v);
                setActiveSessionId("");
                setLocalMessages([]);
              }}
            >
              <SelectTrigger className="h-10 w-full bg-background text-xs sm:w-44" aria-label="Memory scope">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">All family memories</SelectItem>
                {readyDocs.map((d) => (
                  <SelectItem key={d.id} value={d.id}>
                    Doc: {d.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </header>

        {/* Messages */}
        <div className="flex min-w-0 flex-1 flex-col gap-4 pb-4">
          {localMessages.length === 0 ? (
            <section className="min-w-0 rounded-2xl border border-ochre/60 bg-ochre-soft p-4 sm:p-7">
              <h2 className="font-display text-xl font-bold text-balance text-ink sm:text-2xl">Your family's memories. One intelligent conversation.</h2>
              <p className="mt-2 max-w-2xl text-sm text-ink-soft">
                Ask in English, Hindi, Kannada, Bengali, or other Indian languages. Answers cite original saved sources — if something hasn't been saved yet, BaatLoop says so honestly instead of guessing.
              </p>
              <div className="mt-4 grid min-w-0 gap-2 sm:grid-cols-2">
                {SUGGESTED_STARTERS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={sendText.isPending || !circleId}
                    onClick={() => sendText.mutate(q)}
                    className="w-full min-w-0 cursor-pointer rounded-xl border border-border bg-card px-3.5 py-2.5 text-left text-sm font-medium whitespace-normal break-words text-ink transition-colors hover:border-terracotta"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </section>
          ) : (
            localMessages.map((m) => (
              <div
                key={m.id}
                className={cn("flex w-full min-w-0", m.role === "user" ? "justify-end" : "justify-start")}
              >
              <article
                className={cn(
                  "min-w-0 rounded-2xl p-4 sm:p-5",
                  m.role === "user"
                    ? "w-fit max-w-[88%] border border-terracotta/30 bg-terracotta-soft/60 sm:max-w-[75%]"
                    : "card-surface w-full max-w-full space-y-3",
                )}
              >
                {m.role === "assistant" ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-ink">Ask BaatLoop</span>
                    <EvidenceBadge status={m.evidenceStatus} />
                  </div>
                ) : null}

                <p className="whitespace-pre-line text-sm leading-relaxed text-ink sm:text-[15px]">{m.content}</p>

                {m.role === "assistant" && m.audioUrl ? (
                  <div className="rounded-xl bg-sage-soft p-3">
                    <p className="mb-1.5 text-[11px] font-semibold tracking-wide text-sage-deep uppercase">
                      AI-generated voice
                    </p>
                    <AudioPlayer
                      src={m.audioUrl}
                      durationSec={m.audioDurationSec ?? 6}
                      label="Ask BaatLoop spoken answer"
                      seed={m.id}
                      tone="sage"
                    />
                  </div>
                ) : null}

                {m.role === "assistant" && m.ttsUnavailableReason ? (
                  <p className="text-xs text-meta">{m.ttsUnavailableReason}</p>
                ) : null}

                {/* Action Preview Cards (require explicit approval; status persists server-side!) */}
                {m.suggestedActions
                  .filter((a) => a.status !== "dismissed" && !dismissedActions.includes(a.actionId))
                  .map((a) => (
                    <div
                      key={a.actionId}
                      className={cn(
                        "rounded-xl border p-3.5",
                        a.status === "approved"
                          ? "border-sage/50 bg-sage-soft/70"
                          : "border-terracotta/40 bg-surface-warm",
                      )}
                    >
                      <div className="flex items-start gap-2">
                        {a.actionType === "create_family_quest" ? (
                          <Compass className="mt-0.5 size-4 shrink-0 text-terracotta-dark" aria-hidden="true" />
                        ) : (
                          <BookHeart className="mt-0.5 size-4 shrink-0 text-sage-deep" aria-hidden="true" />
                        )}
                        <div className="min-w-0 flex-1">
                          <p
                            className={cn(
                              "text-xs font-semibold tracking-wide uppercase",
                              a.status === "approved" ? "text-sage-deep" : "text-terracotta-dark",
                            )}
                          >
                            {a.status === "approved"
                              ? "Approved & created"
                              : "Proposed action · requires your approval"}
                          </p>
                          <p className="mt-0.5 font-bold text-ink">{a.title}</p>
                          <p className="mt-1 text-xs text-ink-soft">{a.summary}</p>
                        </div>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {a.status === "approved" ? (
                          <>
                            <StatusBadge tone="positive" icon={CheckCircle2}>
                              Created
                            </StatusBadge>
                            {a.redirectTo ? (
                              <Button asChild size="sm" variant="outline">
                                <Link to={a.redirectTo as never}>Open</Link>
                              </Button>
                            ) : null}
                          </>
                        ) : (
                          <>
                            <Button
                              size="sm"
                              disabled={confirmAction.isPending}
                              onClick={() => confirmAction.mutate({ messageId: m.id, preview: a })}
                            >
                              <CheckCircle2 aria-hidden="true" />
                              Approve & Create
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={dismissAction.isPending}
                              onClick={() => dismissAction.mutate({ messageId: m.id, actionId: a.actionId })}
                            >
                              Dismiss
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}

                {/* Citations */}
                {(m.sourceMemories.length > 0 || m.supportingDocuments.length > 0) ? (
                  <div className="space-y-1.5 border-t border-border pt-3">
                    <p className="text-[11px] font-semibold tracking-wide text-meta uppercase">Sources cited</p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {[...m.sourceMemories, ...m.supportingDocuments].map((c) => (
                        <Link
                          key={c.chunkId}
                          to={c.documentId && !c.memoryId ? "/app/library" : "/app/memories"}
                          {...(c.documentId && !c.memoryId
                            ? { search: { docId: c.documentId } }
                            : c.memoryId
                              ? { search: { memoryId: c.memoryId } }
                              : {})}
                          className="rounded-lg border border-border bg-background p-2.5 text-xs transition-colors hover:border-terracotta"
                        >
                          <p className="flex items-center gap-1.5 font-bold text-ink">
                            {c.documentId && !c.memoryId ? (
                              <FileText className="size-3.5 shrink-0 text-sage-deep" aria-hidden="true" />
                            ) : (
                              <BookHeart className="size-3.5 shrink-0 text-terracotta-dark" aria-hidden="true" />
                            )}
                            <span className="truncate">{c.title}</span>
                            {c.pageNumber ? <span className="shrink-0 text-meta">p.{c.pageNumber}</span> : null}
                          </p>
                          <p className="mt-1 line-clamp-2 text-ink-soft">{c.snippet}</p>
                          <p className="mt-1 text-[10px] text-meta">
                            by {c.contributorName} · {c.originalLanguage}
                          </p>
                        </Link>
                      ))}
                    </div>
                  </div>
                ) : null}

                {/* Follow-up suggestions */}
                {m.role === "assistant" && m.suggestedQuestions.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {m.suggestedQuestions.map((sq) => (
                      <button
                        key={sq}
                        type="button"
                        disabled={sendText.isPending}
                        onClick={() => sendText.mutate(sq)}
                        className="cursor-pointer rounded-full border border-border bg-background px-3 py-1 text-xs font-medium text-ink transition-colors hover:border-terracotta"
                      >
                        {sq}
                      </button>
                    ))}
                  </div>
                ) : null}
              </article>
              </div>
            ))
          )}
          {sendText.isPending || sendVoice.isPending ? (
            <div className="card-surface inline-flex items-center gap-2 px-4 py-3 text-sm text-ink-soft">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Searching family memories…
            </div>
          ) : null}
          <div ref={bottomRef} />
        </div>

        {/* Voice preview */}
        {recordedBlob ? (
          <div className="card-surface flex flex-wrap items-center justify-between gap-2 p-3">
            <p className="text-sm font-medium text-ink">Voice question recorded — ready to transcribe & ask.</p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setRecordedBlob(null)}>
                Discard
              </Button>
              <Button size="sm" disabled={sendVoice.isPending} onClick={() => sendVoice.mutate(recordedBlob)}>
                <Send aria-hidden="true" />
                Ask by voice
              </Button>
            </div>
          </div>
        ) : null}

        {/* Composer */}
        <form onSubmit={handleSubmit} className="card-surface sticky bottom-[68px] flex w-full min-w-0 items-center gap-1 p-2 sm:gap-2 sm:p-2.5 lg:bottom-4">
          <Button asChild variant="ghost" size="icon" className="size-10 shrink-0" aria-label="Upload family document">
            <Link to="/app/library">
              <Paperclip aria-hidden="true" />
            </Link>
          </Button>
          <Button
            type="button"
            variant={recording ? "destructive" : "outline"}
            size="icon"
            className="size-10 shrink-0"
            aria-label={recording ? "Stop recording" : "Ask by voice"}
            onClick={() => void toggleRecording()}
          >
            {recording ? <Square aria-hidden="true" /> : <Mic aria-hidden="true" />}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={cn("size-10 shrink-0", speakReply && "bg-sage-soft text-sage-deep")}
            aria-label={speakReply ? "Spoken reply enabled" : "Enable spoken reply"}
            aria-pressed={speakReply}
            onClick={() => setSpeakReply((v) => !v)}
          >
            {speakReply ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />}
          </Button>
          <Input
            id="ask-input"
            name="question"
            aria-label="Ask about your family memories"
            placeholder="Ask a memory…"
            maxLength={3000}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            className="min-w-0 flex-1 border-0 bg-transparent px-2 text-sm shadow-none focus-visible:ring-0"
          />
          {input.length >= 2500 ? (
            <span className="tabular shrink-0 text-[11px] text-meta" aria-live="polite">
              {input.length}/3000
            </span>
          ) : null}
          <Button
            type="submit"
            size="sm"
            aria-label="Send question"
            className="h-10 shrink-0 px-3 sm:px-4"
            disabled={!input.trim() || sendText.isPending || !circleId}
          >
            <Send aria-hidden="true" />
            <span className="hidden sm:inline">Ask</span>
          </Button>
        </form>
      </div>

      <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
        <SheetContent side="left" className="w-[min(19rem,90vw)]">
          <SheetHeader>
            <SheetTitle>Chat history</SheetTitle>
          </SheetHeader>
          <div className="mt-4 h-[calc(100%-60px)]">{sessionListUI}</div>
        </SheetContent>
      </Sheet>

      <ConfirmDialog
        open={deleteSessionTarget !== null}
        onOpenChange={(o) => !o && setDeleteSessionTarget(null)}
        title="Delete this chat?"
        description={`“${deleteSessionTarget?.title ?? "This conversation"}” and its messages will be deleted permanently.`}
        confirmLabel="Delete chat"
        onConfirm={() => {
          if (deleteSessionTarget) removeSession.mutate(deleteSessionTarget.id);
        }}
      />
    </div>
  );
}
