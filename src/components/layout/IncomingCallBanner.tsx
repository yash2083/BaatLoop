import { Link, useLocation } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PhoneIncoming, PhoneOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useActiveCircle } from "@/hooks/use-circle";
import { friendlyError } from "@/lib/api/client";
import { service } from "@/services";
import { callRoomsQuery, profileQuery } from "@/services/queries";

/** Shows a ringing call on every page except Connect, which has its own Accept / Decline card. */
export function IncomingCallBanner() {
  const pathname = useLocation({ select: (l) => l.pathname });
  const { circleId } = useActiveCircle();
  const qc = useQueryClient();
  const me = useQuery(profileQuery()).data?.id;
  const { data } = useQuery({ ...callRoomsQuery(circleId), enabled: Boolean(circleId) });
  const room = data?.find((r) => {
    if (r.status !== "ringing" || r.createdBy === me) return false;
    const mine = r.participants.find((p) => p.userId === me);
    return Boolean(mine) && mine?.inviteStatus !== "declined";
  });
  const decline = useMutation({
    mutationFn: (roomId: string) => service.respondToCallRoom(roomId, "decline"),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["call-rooms", circleId] });
      toast.success("Call declined");
    },
    onError: (err) => toast.error(friendlyError(err)),
  });
  if (!room || pathname.startsWith("/app/connect")) return null;
  return (
    <div
      role="alert"
      className="fixed inset-x-3 top-3 z-50 mx-auto flex max-w-md items-center gap-2 rounded-2xl border border-terracotta bg-card p-3.5 shadow-lg"
    >
      <PhoneIncoming className="size-5 shrink-0 text-terracotta-dark" aria-hidden="true" />
      <p className="min-w-0 flex-1 truncate font-bold text-ink">Incoming call: {room.title}</p>
      <Button
        size="sm"
        variant="ghost"
        disabled={decline.isPending}
        onClick={() => decline.mutate(room.id)}
        aria-label="Decline incoming call"
      >
        <PhoneOff className="size-4" aria-hidden="true" />
        Decline
      </Button>
      <Button asChild size="sm">
        <Link to="/app/connect">Answer</Link>
      </Button>
    </div>
  );
}
