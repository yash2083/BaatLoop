import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Loader2, Sparkles, UserPlus, Users, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { friendlyError } from "@/lib/api/client";
import { service } from "@/services";
import type { FollowUpSuggestion, PassSuggestion } from "@/types";

export function RelayAssistBar({
  conversationId,
  conversationTitle,
  onStartThreeGen,
}: {
  conversationId: string;
  conversationTitle: string;
  onStartThreeGen: () => void;
}) {
  const queryClient = useQueryClient();
  const [followUps, setFollowUps] = useState<FollowUpSuggestion | null>(null);
  const [passOpen, setPassOpen] = useState(false);
  const [passData, setPassData] = useState<PassSuggestion | null>(null);

  const fetchFollowUps = useMutation({
    mutationFn: () => service.suggestFollowUps(conversationId),
    onSuccess: (res) => setFollowUps(res),
    onError: (err) => toast.error("Could not suggest follow-ups", { description: friendlyError(err) }),
  });

  const fetchPass = useMutation({
    mutationFn: () => service.suggestPassMember(conversationId),
    onSuccess: (res) => {
      setPassData(res);
      setPassOpen(true);
    },
    onError: (err) => toast.error("Could not suggest member", { description: friendlyError(err) }),
  });

  const approvePass = useMutation({
    mutationFn: ({ userId, note }: { userId: string; note?: string }) =>
      service.addConversationParticipant(conversationId, userId, note),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["conversation", conversationId] }),
        queryClient.invalidateQueries({ queryKey: ["messages", conversationId] }),
        queryClient.invalidateQueries({ queryKey: ["conversations"] }),
      ]);
      setPassOpen(false);
      toast.success("Family member joined the conversation");
    },
    onError: (err) => toast.error("Could not add member", { description: friendlyError(err) }),
  });

  const sendFollowUp = useMutation({
    mutationFn: (text: string) => service.sendTextMessage(conversationId, text),
    onSuccess: async () => {
      setFollowUps(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["messages", conversationId] }),
        queryClient.invalidateQueries({ queryKey: ["conversations"] }),
      ]);
      toast.success("Follow-up sent");
    },
    onError: (err) => toast.error("Could not send follow-up", { description: friendlyError(err) }),
  });

  return (
    <div className="mb-3 space-y-2.5">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-10 bg-card"
          disabled={fetchFollowUps.isPending}
          onClick={() => fetchFollowUps.mutate()}
        >
          {fetchFollowUps.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
          Follow-up ideas
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-10 bg-card"
          disabled={fetchPass.isPending}
          onClick={() => fetchPass.mutate()}
        >
          {fetchPass.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <UserPlus aria-hidden="true" />}
          Pass the Conversation
        </Button>
        <Button type="button" variant="ghost" size="sm" className="h-10 text-ink-soft hover:text-ink" onClick={onStartThreeGen}>
          <Users aria-hidden="true" />
          Turn into 3 Generations
        </Button>
      </div>

      {followUps ? (
        <div className="rounded-xl border border-ochre/60 bg-ochre-soft p-3.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold tracking-wide text-ink uppercase">
                Contextual follow-ups · {followUps.modelId} (ranked with {followUps.rankedBy})
              </p>
              <p className="mt-0.5 text-xs text-ink-soft">Tap a question to send it, or dismiss to write your own.</p>
            </div>
            <Button variant="ghost" size="icon" className="-mt-1 -mr-1 size-8" aria-label="Dismiss follow-ups" onClick={() => setFollowUps(null)}>
              <X className="size-4" aria-hidden="true" />
            </Button>
          </div>
          <ul className="mt-2.5 space-y-2">
            {followUps.suggestions.map((q) => (
              <li key={q}>
                <button
                  type="button"
                  disabled={sendFollowUp.isPending}
                  onClick={() => sendFollowUp.mutate(q)}
                  className="w-full cursor-pointer rounded-lg border border-border bg-card px-3 py-2 text-left text-sm font-medium text-ink transition-colors hover:border-terracotta"
                >
                  {q}
                  {q === followUps.bestPick ? (
                    <span className="ml-2 rounded-full bg-sage-soft px-2 py-0.5 text-[10px] font-bold text-sage-deep">
                      Top pick
                    </span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <Dialog open={passOpen} onOpenChange={setPassOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Pass the Conversation</DialogTitle>
            <DialogDescription>
              Bring another family member into “{conversationTitle}”. Nobody is added without your approval.
            </DialogDescription>
          </DialogHeader>
          {passData ? (
            <div className="space-y-4 pt-2">
              <p className="rounded-xl bg-surface-warm p-3.5 text-sm text-ink">{passData.reason}</p>
              {passData.suggestedMemberId ? (
                <div className="space-y-3">
                  <p className="text-sm font-semibold text-ink">
                    Suggested participant: {passData.suggestedMemberName}
                    {passData.relationship ? ` (${passData.relationship})` : ""}
                  </p>
                  {passData.suggestedMessage ? (
                    <p className="text-xs text-muted-foreground">Invite note: “{passData.suggestedMessage}”</p>
                  ) : null}
                  <div className="flex justify-end gap-2">
                    <Button variant="outline" onClick={() => setPassOpen(false)}>
                      Skip
                    </Button>
                    <Button
                      disabled={approvePass.isPending}
                      onClick={() =>
                        approvePass.mutate({
                          userId: passData.suggestedMemberId!,
                          ...(passData.suggestedMessage ? { note: passData.suggestedMessage } : {}),
                        })
                      }
                    >
                      {approvePass.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <UserPlus aria-hidden="true" />}
                      Approve & invite
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex justify-end gap-2">
                  <Button asChild variant="outline" onClick={() => setPassOpen(false)}>
                    <Link to="/app/family">
                      <UserPlus aria-hidden="true" />
                      Invite family
                    </Link>
                  </Button>
                </div>
              )}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
