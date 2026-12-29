import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { MessageCircle, Mic } from "lucide-react";
import { FamilyAvatarGroup } from "@/components/family/FamilyAvatar";
import { formatWhen } from "@/lib/format";
import { cn } from "@/lib/utils";
import { profileQuery } from "@/services/queries";
import type { Conversation } from "@/types";

export function ConversationListItem({
  conversation,
  memberNames,
}: {
  conversation: Conversation;
  memberNames: string[];
}) {
  const me = useQuery(profileQuery()).data?.id;
  const last = conversation.lastMessage;
  const lastRead =
    typeof window !== "undefined" && me
      ? window.localStorage.getItem(`baatloop.read.${me}.${conversation.id}`)
      : null;
  const readAlready = Boolean(last && lastRead && new Date(lastRead).getTime() >= new Date(last.createdAt).getTime());
  const unread = conversation.unreadCount > 0 && !readAlready;
  const Icon = last?.type === "voice" ? Mic : MessageCircle;
  return (
    <Link
      to="/app/conversations/$id"
      params={{ id: conversation.id }}
      className="card-surface grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 p-4 transition-colors duration-150 hover:border-terracotta/50"
    >
      <FamilyAvatarGroup names={memberNames.length > 0 ? memberNames : ["You"]} max={2} size="md" />
      <span className="min-w-0">
        <span className={cn("block truncate text-base text-ink", unread ? "font-bold" : "font-semibold")}>
          {conversation.title}
        </span>
        <span className="mt-0.5 flex items-center gap-1.5 text-sm text-muted-foreground">
          <Icon className="size-4 shrink-0" aria-hidden="true" />
          <span className="sr-only">{last?.type === "voice" ? "Voice message." : "Text message."}</span>
          <span className="truncate">{last ? `${last.senderName}: ${last.snippet}` : "No messages yet"}</span>
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1.5">
        <span className="tabular text-xs text-meta">{last ? formatWhen(last.createdAt, false) : ""}</span>
        {unread ? (
          <span className="tabular inline-flex min-w-6 items-center justify-center rounded-full bg-primary px-1.5 py-0.5 text-xs font-bold text-primary-foreground">
            {conversation.unreadCount}
            <span className="sr-only"> unread</span>
          </span>
        ) : null}
      </span>
    </Link>
  );
}
