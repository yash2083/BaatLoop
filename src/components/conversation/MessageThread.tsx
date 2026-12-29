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
  isAdmin = false,
  playbackSpeed,
  onReply,
}: {
  messages: ConversationMessage[];
  viewerId: string;
  viewerLanguage: LanguageCode;
  isAdmin?: boolean;
  playbackSpeed: number;
  onReply: (message: ConversationMessage) => void;
}) {
  const queryClient = useQueryClient();
  const retry = useMutation({
    mutationFn: (message: ConversationMessage) => service.retryMessage(message.id),
    onSuccess: (message) => queryClient.invalidateQueries({ queryKey: ["messages", message.conversationId] }),
    onError: (error) => toast.error("Couldn't retry", { description: friendlyError(error) }),
  });
  const del = useMutation({
    mutationFn: (message: ConversationMessage) => service.deleteMessage(message.id),
    onSuccess: (_res, message) => {
      void queryClient.invalidateQueries({ queryKey: ["messages", message.conversationId] });
      void queryClient.invalidateQueries({ queryKey: ["conversations"] });
      toast.success("Message deleted");
    },
    onError: (error) => toast.error("Couldn't delete message", { description: friendlyError(error) }),
  });
  const refreshAudio = (conversationId: string) => {
    void queryClient.invalidateQueries({ queryKey: ["messages", conversationId] });
  };

  return (
    <ol className="space-y-3" aria-label="Messages">
      {messages.map((message) => {
        const isOwn = message.sender.id === viewerId;
        const canDelete = (isOwn || isAdmin) && message.type !== "system";
        return (
          <li key={message.id}>
            {message.type === "voice" ? (
              <VoiceMessageCard
                message={message}
                viewerLanguage={viewerLanguage}
                isOwn={isOwn}
                canDelete={canDelete}
                playbackSpeed={playbackSpeed}
                retrying={retry.isPending && retry.variables?.id === message.id}
                onReply={onReply}
                onRetry={(m) => retry.mutate(m)}
                onDelete={(m) => del.mutate(m)}
                onAudioExpired={() => refreshAudio(message.conversationId)}
              />
            ) : (
              <TextMessageCard
                message={message}
                viewerLanguage={viewerLanguage}
                isOwn={isOwn}
                canDelete={canDelete}
                playbackSpeed={playbackSpeed}
                onReply={onReply}
                onDelete={(m) => del.mutate(m)}
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}
