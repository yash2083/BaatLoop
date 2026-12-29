import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { friendlyError } from "@/lib/api/client";
import { cn } from "@/lib/utils";
import { service } from "@/services";
import type { MessageReaction } from "@/types";

const EMOJIS = ["❤️", "😊", "🙏", "👍"] as const;

export function ReactionBar({
  messageId,
  conversationId,
  reactions = [],
}: {
  messageId: string;
  conversationId: string;
  reactions?: MessageReaction[];
}) {
  const queryClient = useQueryClient();
  const toggle = useMutation({
    mutationFn: (emoji: string) => service.toggleReaction(messageId, emoji),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["messages", conversationId] }),
    onError: (err) => toast.error("Could not react", { description: friendlyError(err) }),
  });

  return (
    <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Reactions">
      {EMOJIS.map((emoji) => {
        const entry = reactions.find((r) => r.emoji === emoji);
        const count = entry?.count ?? 0;
        const active = Boolean(entry?.reactedByMe);
        return (
          <button
            key={emoji}
            type="button"
            aria-pressed={active}
            aria-label={`React with ${emoji}${count > 0 ? ` (${count})` : ""}`}
            disabled={toggle.isPending}
            onClick={() => toggle.mutate(emoji)}
            className={cn(
              "inline-flex min-h-10 min-w-10 cursor-pointer items-center justify-center gap-1 rounded-full border px-3 text-sm transition-colors",
              active
                ? "border-terracotta/50 bg-terracotta-soft text-terracotta-dark font-semibold"
                : "border-transparent bg-secondary/70 text-ink-soft hover:border-border hover:text-ink",
            )}
          >
            <span>{emoji}</span>
            {count > 0 ? <span className="tabular">{count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
