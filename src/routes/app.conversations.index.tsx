import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Loader2, MessageCircle, Mic, Plus, Search, SearchX } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { ConversationListItem } from "@/components/conversation/ConversationListItem";
import { EmptyState } from "@/components/feedback/EmptyState";
import { RouteError, RoutePending } from "@/components/feedback/RouteStates";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getSession } from "@/features/session/session";
import { useActiveCircle } from "@/hooks/use-circle";
import { friendlyError } from "@/lib/api/client";
import { pageMeta } from "@/lib/seo";
import { cn } from "@/lib/utils";
import { service } from "@/services";
import { conversationsQuery, membersQuery } from "@/services/queries";

const FILTERS = ["all", "unanswered", "mine", "grandparents", "voice", "text"] as const;
type Filter = (typeof FILTERS)[number];
const FILTER_LABEL: Record<Filter, string> = {
  all: "All",
  unanswered: "Unanswered",
  mine: "Involving me",
  grandparents: "Grandparents",
  voice: "Voice",
  text: "Text",
};

interface ListSearch {
  q?: string;
  filter?: Filter;
}

export const Route = createFileRoute("/app/conversations/")({
  validateSearch: (search: Record<string, unknown>): ListSearch => {
    const result: ListSearch = {};
    const q = search["q"];
    const filter = search["filter"];
    if (typeof q === "string" && q) result.q = q;
    if (typeof filter === "string" && (FILTERS as readonly string[]).includes(filter) && filter !== "all") {
      result.filter = filter as Filter;
    }
    return result;
  },
  loader: async ({ context }) => {
    const circleId = getSession()?.circleId ?? "";
    await Promise.all([
      context.queryClient.ensureQueryData(conversationsQuery(circleId)),
      context.queryClient.ensureQueryData(membersQuery(circleId)),
    ]);
  },
  head: () => ({ meta: pageMeta("Conversations", "Find and continue your family's conversations.") }),
  component: ConversationsPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
});

function ConversationsPage() {
  const { q = "", filter = "all" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const go = useNavigate();
  const queryClient = useQueryClient();
  const { circleId } = useActiveCircle();
  const { data: conversations } = useSuspenseQuery(conversationsQuery(circleId));
  const { data: members } = useSuspenseQuery(membersQuery(circleId));
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");

  const create = useMutation({
    mutationFn: () => service.createConversation(circleId, title.trim()),
    onSuccess: async (conversation) => {
      await queryClient.invalidateQueries({ queryKey: ["conversations"] });
      setCreating(false);
      setTitle("");
      void go({ to: "/app/conversations/$id", params: { id: conversation.id } });
    },
    onError: (error) => toast.error("Couldn't start the conversation", { description: friendlyError(error) }),
  });

  const needle = q.trim().toLowerCase();
  const grandparentIds = new Set(
    members
      .filter((m) => m.generationLabel === "grandparent" || (m.relationship ?? "").toLowerCase().includes("grand"))
      .map((m) => m.id),
  );
  const shown = conversations.filter((c) => {
    if (filter === "unanswered" && !c.unanswered && c.unreadCount === 0) return false;
    if (filter === "mine" && !c.memberIds.some((id) => members.find((m) => m.id === id)?.isYou)) return false;
    if (filter === "grandparents" && !c.memberIds.some((id) => grandparentIds.has(id))) return false;
    if ((filter === "voice" || filter === "text") && c.lastMessage?.type !== filter) return false;
    if (!needle) return true;
    return (
      c.title.toLowerCase().includes(needle) ||
      (c.lastMessage?.snippet.toLowerCase().includes(needle) ?? false) ||
      (c.lastMessage?.senderName.toLowerCase().includes(needle) ?? false)
    );
  });

  const setSearch = (patch: ListSearch) =>
    void navigate({
      to: ".",
      replace: true,
      search: (prev) => {
        const next: ListSearch = { ...prev, ...patch };
        if (!next.q) delete next.q;
        if (!next.filter || next.filter === "all") delete next.filter;
        return next;
      },
    });

  const newButton = (
    <div className="flex items-center gap-2">
      <Button asChild variant="outline" className="lg:hidden">
        <Link to="/app/record">
          <Mic aria-hidden="true" />
          Record
        </Link>
      </Button>
      <Button onClick={() => setCreating(true)}>
        <Plus aria-hidden="true" />
        New conversation
      </Button>
    </div>
  );

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Conversations" action={newButton} />

      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-meta" aria-hidden="true" />
        <Input
          type="search"
          aria-label="Search conversations"
          placeholder="Search conversations"
          className="pl-11"
          value={q}
          onChange={(e) => setSearch({ q: e.target.value })}
        />
      </div>

      <div className="-mx-4 mt-3 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <div className="flex w-max gap-2 py-1" role="group" aria-label="Filter conversations">
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setSearch({ filter: f })}
              className={cn(
                "min-h-11 cursor-pointer rounded-full border px-4 text-sm font-semibold transition-colors duration-150",
                filter === f ? "border-ink bg-ink text-background" : "border-border bg-card text-ink hover:bg-secondary",
              )}
            >
              {FILTER_LABEL[f]}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4">
        {conversations.length === 0 ? (
          <EmptyState
            icon={MessageCircle}
            title="Your next family conversation starts here."
            action={<Button onClick={() => setCreating(true)}>Start a conversation</Button>}
          />
        ) : shown.length === 0 ? (
          <EmptyState
            icon={SearchX}
            title="Nothing matches"
            description="Try a different word or filter."
            action={
              <Button variant="outline" onClick={() => void navigate({ to: ".", replace: true, search: {} })}>
                Clear search and filters
              </Button>
            }
          />
        ) : (
          <ul className="space-y-3">
            {shown.map((c) => (
              <li key={c.id}>
                <ConversationListItem
                  conversation={c}
                  memberNames={members.filter((m) => !m.isYou && c.memberIds.includes(m.id)).map((m) => m.displayName)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (title.trim().length >= 2) create.mutate();
            }}
          >
            <DialogHeader>
              <DialogTitle>Start a conversation</DialogTitle>
              <DialogDescription>Everyone in this circle will be able to join in.</DialogDescription>
            </DialogHeader>
            <div className="py-4">
              <Label htmlFor="conversation-title">What is it about?</Label>
              <Input
                id="conversation-title"
                className="mt-1.5"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Sankranti plans"
              />
            </div>
            <DialogFooter>
              <Button type="submit" disabled={title.trim().length < 2 || create.isPending}>
                {create.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                Start conversation
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
