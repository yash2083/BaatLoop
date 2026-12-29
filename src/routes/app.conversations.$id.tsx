import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, notFound, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Info, Mic, MoreHorizontal, Users } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { MessageComposer } from "@/components/conversation/MessageComposer";
import { MessageThread } from "@/components/conversation/MessageThread";
import { RelayAssistBar } from "@/components/conversation/RelayAssistBar";
import { FamilyAvatar, FamilyAvatarGroup } from "@/components/family/FamilyAvatar";
import { EmptyState } from "@/components/feedback/EmptyState";
import { RouteError, RouteNotFound, RoutePending } from "@/components/feedback/RouteStates";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { languageName } from "@/lib/languages";
import { pageMeta } from "@/lib/seo";
import { DEMO_MODE, service } from "@/services";
import { friendlyError } from "@/lib/api/client";
import { conversationQuery, membersQuery, messagesQuery, profileQuery, settingsQuery } from "@/services/queries";
import type { ConversationMessage, FamilyMember } from "@/types";

export const Route = createFileRoute("/app/conversations/$id")({
  loader: async ({ context, params }) => {
    const conversation = await context.queryClient.ensureQueryData(conversationQuery(params.id));
    if (!conversation) throw notFound();
    await Promise.all([
      context.queryClient.ensureQueryData(messagesQuery(params.id)),
      context.queryClient.ensureQueryData(membersQuery(conversation.circleId)),
      context.queryClient.ensureQueryData(profileQuery()),
      context.queryClient.ensureQueryData(settingsQuery()),
    ]);
    void context.queryClient.invalidateQueries({ queryKey: ["conversations"] });
  },
  head: () => ({ meta: pageMeta("Conversation", "Listen to the original voice, read the transcript and the translation.") }),
  component: ConversationPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

function MemberList({ members }: { members: FamilyMember[] }) {
  return (
    <ul className="space-y-3">
      {members.map((m) => (
        <li key={m.id} className="flex items-center gap-3">
          <FamilyAvatar name={m.displayName} />
          <span className="min-w-0">
            <span className="block truncate font-semibold text-ink">
              {m.displayName}
              {m.isYou ? " (you)" : ""}
            </span>
            <span className="block truncate text-sm text-muted-foreground">
              Prefers {languageName(m.preferredLanguage)}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function ConversationPage() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: conversation } = useSuspenseQuery(conversationQuery(id));
  const { data: messages } = useSuspenseQuery(messagesQuery(id));
  const { data: profile } = useSuspenseQuery(profileQuery());
  const { data: settings } = useSuspenseQuery(settingsQuery());
  const { data: allMembers } = useSuspenseQuery(membersQuery(conversation?.circleId ?? ""));
  const [replyTo, setReplyTo] = useState<ConversationMessage | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [olderMessages, setOlderMessages] = useState<ConversationMessage[]>([]);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMoreOlder, setHasMoreOlder] = useState(true);
  const endRef = useRef<HTMLDivElement | null>(null);
  const allShownMessages =
    olderMessages.length > 0
      ? [
          ...olderMessages.filter((o) => !messages.some((m) => m.id === o.id)),
          ...messages,
        ]
      : messages;
  const count = allShownMessages.length;

  useEffect(() => {
    setOlderMessages([]);
    setHasMoreOlder(messages.length >= 100);
  }, [id, messages.length]);

  const loadOlder = async () => {
    const first = allShownMessages[0];
    if (!first) return;
    setLoadingOlder(true);
    try {
      const batch = await service.listMessages(id, { before: first.id });
      if (batch.length === 0) {
        setHasMoreOlder(false);
      } else {
        setOlderMessages((prev) => [...batch, ...prev]);
        if (batch.length < 50) setHasMoreOlder(false);
      }
    } catch (err) {
      toast.error("Could not load older messages", { description: friendlyError(err) });
    } finally {
      setLoadingOlder(false);
    }
  };

  // Record thread as read locally so unread badge clears immediately after opening.
  useEffect(() => {
    if (typeof window === "undefined" || messages.length === 0) return;
    const latest = messages[messages.length - 1];
    if (latest) {
      window.localStorage.setItem(`baatloop.read.${profile.id}.${id}`, latest.createdAt);
    }
  }, [id, messages, profile.id]);

  const startThreeGen = useMutation({
    mutationFn: () =>
      service.createThreeGenActivity(conversation?.circleId ?? "", {
        question: `What does “${conversation?.title ?? "this memory"}” mean to you?`,
        category: "custom",
        sourceConversationId: id,
        allowPartialComparison: true,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["three-generations"] });
      toast.success("Created Three Generations activity from this conversation");
      void navigate({ to: "/app/three-generations" });
    },
    onError: (err) => toast.error("Could not create activity", { description: friendlyError(err) }),
  });

  // Keep the newest message in view when the thread opens or grows.
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [count]);

  if (!conversation) return <RouteNotFound />;

  const myMember = allMembers.find((m) => m.isYou);
  const isAdmin = myMember?.role === "owner" || myMember?.role === "admin";
  const members = allMembers.filter((m) => conversation.memberIds.includes(m.id));
  const others = members.filter((m) => !m.isYou).map((m) => m.displayName);
  const lastFromOther = [...messages].reverse().find((m) => m.sender.id !== profile.id) ?? null;
  const suggestTarget =
    lastFromOther ??
    [...messages].reverse().find((m) => Boolean((m.originalTranscript || m.textBody || "").trim())) ??
    null;

  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_280px] lg:gap-8">
      <div className="mx-auto flex min-h-dvh w-full max-w-[760px] flex-col lg:min-h-[calc(100dvh-68px)]">
        <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-border bg-background/95 px-2 py-2 backdrop-blur-sm lg:top-[68px] lg:px-0">
          <Button asChild variant="ghost" size="icon" className="shrink-0 text-ink">
            <Link to="/app/conversations" aria-label="Back to conversations">
              <ArrowLeft className="size-5!" aria-hidden="true" />
            </Link>
          </Button>
          <FamilyAvatarGroup names={others.length > 0 ? others : ["You"]} max={3} />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-bold text-ink">{conversation.title}</h1>
            <p className="truncate text-xs text-meta">
              {others.length > 0 ? `You, ${others.join(", ")}` : "Visible to your family circle"}
            </p>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="shrink-0 text-ink" aria-label="More options">
                <MoreHorizontal className="size-5!" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem className="min-h-11 text-[15px]" onSelect={() => setDetailsOpen(true)}>
                <Info aria-hidden="true" />
                Conversation details
              </DropdownMenuItem>
              <DropdownMenuItem asChild className="min-h-11 text-[15px]">
                <Link to="/app/family">
                  <Users aria-hidden="true" />
                  See the family
                </Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>

        <div className="flex-1 px-4 py-4 lg:px-0">
          <RelayAssistBar
            conversationId={conversation.id}
            conversationTitle={conversation.title}
            onStartThreeGen={() => startThreeGen.mutate()}
          />
          {DEMO_MODE ? (
            <p className="mb-3 rounded-xl bg-ochre-soft px-3.5 py-2.5 text-sm text-ink" role="note">
              Sample conversation. Audio is silent and new messages get sample transcripts and translations.
            </p>
          ) : null}
          {allShownMessages.length === 0 ? (
            <EmptyState
              icon={Mic}
              title="Send the first voice note"
              description="Say hello in the language you love. Everyone can read it in theirs."
            />
          ) : (
            <>
              {hasMoreOlder ? (
                <div className="mb-3 flex justify-center">
                  <Button variant="outline" size="sm" disabled={loadingOlder} onClick={() => void loadOlder()}>
                    {loadingOlder ? "Loading…" : "Load older messages"}
                  </Button>
                </div>
              ) : null}
              <MessageThread
                messages={allShownMessages}
                viewerId={profile.id}
                viewerLanguage={profile.preferredSpokenLanguage}
                isAdmin={isAdmin}
                playbackSpeed={settings.playbackSpeed}
                onReply={setReplyTo}
              />
            </>
          )}
          <div ref={endRef} className="h-2" />
        </div>

        <div className="sticky bottom-0 z-10">
          <MessageComposer
            conversation={conversation}
            replyTo={replyTo}
            onClearReply={() => setReplyTo(null)}
            suggestForMessageId={suggestTarget?.id ?? null}
          />
        </div>
      </div>

      <aside className="hidden pt-6 lg:block" aria-label="Conversation details">
        <div className="card-surface sticky top-[92px] p-5">
          <h2 className="text-lg font-bold text-ink">In this conversation</h2>
          <div className="mt-4">
            <MemberList members={members} />
          </div>
          <p className="mt-5 border-t border-border pt-4 text-sm text-muted-foreground">
            Each person sees translations in the language they prefer. The original voice is always kept.
          </p>
        </div>
      </aside>

      <Sheet open={detailsOpen} onOpenChange={setDetailsOpen}>
        <SheetContent side="right" className="w-[min(22rem,100vw)]">
          <SheetHeader>
            <SheetTitle>{conversation.title}</SheetTitle>
            <SheetDescription>
              {members.length} {members.length === 1 ? "person" : "people"} · {messages.length} messages
            </SheetDescription>
          </SheetHeader>
          <div className="px-4 pb-6">
            <MemberList members={members} />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
