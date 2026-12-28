import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { friendlyError } from "@/lib/api/client";
import { service } from "@/services";
import type { ConversationMessage, LanguageCode } from "@/types";
import { TextMessageCard } from "./TextMessageCard";
import { VoiceMessageCard } from "./VoiceMessageCard";

export function MessageThread({
  messages,
  viewerId,
  viewerLanguage,
  playbackSpeed,
  onReply,
}: {
  messages: ConversationMessage[];
  viewerId: string;
  viewerLanguage: LanguageCode;
  playbackSpeed: number;
  onReply: (message: ConversationMessage) => void;
}) {
  const queryClient = useQueryClient();
  const retry = useMutation({
    mutationFn: (message: ConversationMessage) => service.retryMessage(message.id),
    onSuccess: (message) => queryClient.invalidateQueries({ queryKey: ["messages", message.conversationId] }),
    onError: (error) => toast.error("Couldn't retry", { description: friendlyError(error) }),
  });

  return (
    <ol className="space-y-3" aria-label="Messages">
      {messages.map((message) => {
        const isOwn = message.sender.id === viewerId;
        return (
          <li key={message.id}>
            {message.type === "voice" ? (
              <VoiceMessageCard
                message={message}
                viewerLanguage={viewerLanguage}
                isOwn={isOwn}
                playbackSpeed={playbackSpeed}
                retrying={retry.isPending && retry.variables?.id === message.id}
                onReply={onReply}
                onRetry={(m) => retry.mutate(m)}
              />
            ) : (
              <TextMessageCard
                message={message}
                viewerLanguage={viewerLanguage}
                isOwn={isOwn}
                playbackSpeed={playbackSpeed}
                onReply={onReply}
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}
