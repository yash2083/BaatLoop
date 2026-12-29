import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { MessageCircle } from "lucide-react";
import { EmptyState } from "@/components/feedback/EmptyState";
import { RouteError, RoutePending } from "@/components/feedback/RouteStates";
import { PageHeader } from "@/components/layout/PageHeader";
import { VoiceRecorder } from "@/components/recorder/VoiceRecorder";
import { Button } from "@/components/ui/button";
import { getSession } from "@/features/session/session";
import { useActiveCircle } from "@/hooks/use-circle";
import { pageMeta } from "@/lib/seo";
import { conversationsQuery } from "@/services/queries";

export const Route = createFileRoute("/app/record")({
  validateSearch: (search: Record<string, unknown>): { prompt?: string; conversationId?: string } => ({
    ...(typeof search["prompt"] === "string" && search["prompt"].trim() ? { prompt: search["prompt"].trim() } : {}),
    ...(typeof search["conversationId"] === "string" && search["conversationId"].trim()
      ? { conversationId: search["conversationId"].trim() }
      : {}),
  }),
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(conversationsQuery(getSession()?.circleId ?? "")),
  head: () => ({ meta: pageMeta("Record a message", "Record a voice message for your family.") }),
  component: RecordPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
});

function RecordPage() {
  const { circleId } = useActiveCircle();
  const search = Route.useSearch();
  const { data: conversations } = useSuspenseQuery(conversationsQuery(circleId));
  const navigate = useNavigate();
  const preferred =
    (search.conversationId ? conversations.find((c) => c.id === search.conversationId) : undefined) ?? conversations[0];

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Record a message" description="Nothing is sent until you listen back and press Send." />
      {search.prompt ? (
        <div className="mb-4 rounded-2xl border border-ochre/60 bg-ochre-soft p-4">
          <p className="text-xs font-semibold tracking-wide text-ink-soft uppercase">Question to answer</p>
          <p className="mt-1 font-display text-lg font-bold text-ink">“{search.prompt}”</p>
        </div>
      ) : null}
      {!preferred ? (
        <EmptyState
          icon={MessageCircle}
          title="Start a conversation first"
          description="Your voice message needs somewhere to go."
          action={
            <Button asChild>
              <Link to="/app/conversations">Start a conversation</Link>
            </Button>
          }
        />
      ) : (
        <div className="card-surface px-4 py-8 sm:px-8 sm:py-10">
          <VoiceRecorder
            conversations={conversations}
            defaultConversationId={preferred.id}
            onSent={(id) => void navigate({ to: "/app/conversations/$id", params: { id } })}
            onUseText={() => void navigate({ to: "/app/conversations/$id", params: { id: preferred.id } })}
          />
        </div>
      )}
    </div>
  );
}
