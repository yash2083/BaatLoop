import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Award,
  CalendarClock,
  Circle,
  HeartHandshake,
  Info,
  Loader2,
  Mic,
  MicOff,
  NotebookPen,
  Phone,
  PhoneCall,
  PhoneIncoming,
  PhoneOff,
  ShieldCheck,
  Sparkles,
  Users,
  Video,
  VideoOff,
  X,
} from "lucide-react";
import { Room, RoomEvent, Track, type RemoteParticipant, type RemoteTrack, type RemoteTrackPublication } from "livekit-client";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { FamilyAvatar } from "@/components/family/FamilyAvatar";
import { EmptyState } from "@/components/feedback/EmptyState";
import { RouteError, RoutePending } from "@/components/feedback/RouteStates";
import { StatusBadge } from "@/components/feedback/StatusBadge";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useActiveCircle } from "@/hooks/use-circle";
import { friendlyError } from "@/lib/api/client";
import { formatDuration, formatWhen } from "@/lib/format";
import { pageMeta } from "@/lib/seo";
import { cn } from "@/lib/utils";
import { service } from "@/services";
import {
  callCapabilitiesQuery,
  callRoomsQuery,
  connectionScoreQuery,
  membersQuery,
  profileQuery,
} from "@/services/queries";
import type { CallCompanionResult, CallRoom, CallRoomType, ConnectionScore } from "@/types";

export const Route = createFileRoute("/app/connect")({
  validateSearch: (search: Record<string, unknown>): { targetMemberId?: string; callType?: CallRoomType } => ({
    ...(typeof search["targetMemberId"] === "string" ? { targetMemberId: search["targetMemberId"] } : {}),
    ...(search["callType"] === "audio" || search["callType"] === "video" || search["callType"] === "group"
      ? { callType: search["callType"] }
      : {}),
  }),
  head: () => ({
    meta: pageMeta("Connect", "In-app family audio/video calls, AI Call Companion, and Family Connection Score."),
  }),
  component: ConnectPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
});

const STATUS_TONE: Record<CallRoom["status"], "positive" | "brand" | "warning" | "neutral" | "danger"> = {
  active: "positive",
  ringing: "brand",
  scheduled: "warning",
  ended: "neutral",
  missed: "danger",
  declined: "danger",
  cancelled: "neutral",
};

const BREAKDOWN_ROWS: { key: keyof ConnectionScore["breakdown"]; label: string; max: number }[] = [
  { key: "membersBreadth", label: "Participating members", max: 25 },
  { key: "completedCalls", label: "Completed calls (count, not duration)", max: 25 },
  { key: "voiceMessages", label: "Voice messages exchanged", max: 20 },
  { key: "activitiesCompleted", label: "Quests & Ask Grandma activities", max: 15 },
  { key: "memoriesContributed", label: "Approved memories saved", max: 15 },
];

function ScoreCard({ score }: { score: ConnectionScore }) {
  const deltaText =
    score.delta > 0 ? `+${score.delta} vs last week` : score.delta < 0 ? `${score.delta} vs last week` : "Same as last week";
  return (
    <section className="card-surface p-4 sm:p-5" aria-labelledby="conn-score-title">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold tracking-wide text-meta uppercase">This week · {score.weekKey}</p>
          <h2 id="conn-score-title" className="mt-0.5 flex items-center gap-2 text-xl font-bold text-ink">
            <HeartHandshake className="size-5 shrink-0 text-terracotta-dark" aria-hidden="true" />
            <span>Family Connection Score</span>
          </h2>
        </div>
        <div className="shrink-0 text-left sm:text-right">
          <p className="tabular whitespace-nowrap text-3xl font-extrabold text-ink">
            {score.score}
            <span className="text-base font-semibold text-meta"> / 100</span>
          </p>
          <p className={cn("tabular text-xs font-semibold", score.delta > 0 ? "text-sage-deep" : "text-ink-soft")}>
            {deltaText}
          </p>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        <div className="flex flex-col justify-between rounded-xl bg-surface-warm p-3">
          <p className="text-xs text-meta">Completed calls</p>
          <p className="tabular mt-0.5 text-lg font-extrabold text-ink">{score.metrics.completedCalls}</p>
        </div>
        <div className="flex flex-col justify-between rounded-xl bg-surface-warm p-3">
          <p className="text-xs text-meta">Voice messages</p>
          <p className="tabular mt-0.5 text-lg font-extrabold text-ink">{score.metrics.voiceMessagesExchanged}</p>
        </div>
        <div className="flex flex-col justify-between rounded-xl bg-surface-warm p-3">
          <p className="text-xs text-meta">Members active</p>
          <p className="tabular mt-0.5 text-lg font-extrabold text-ink">
            {score.metrics.membersParticipated} / {score.totalMembers}
          </p>
        </div>
        <div className="flex flex-col justify-between rounded-xl bg-surface-warm p-3">
          <p className="text-xs text-meta">Activities done</p>
          <p className="tabular mt-0.5 text-lg font-extrabold text-ink">{score.metrics.activitiesCompleted}</p>
        </div>
        <div className="flex flex-col justify-between rounded-xl bg-surface-warm p-3">
          <p className="text-xs text-meta">Memories saved</p>
          <p className="tabular mt-0.5 text-lg font-extrabold text-ink">{score.metrics.memoriesContributed}</p>
        </div>
        <div className="flex flex-col justify-between rounded-xl bg-surface-warm p-3">
          <p className="text-xs text-meta">Voice chains</p>
          <p className="tabular mt-0.5 text-lg font-extrabold text-ink">{score.metrics.chainsForwarded}</p>
        </div>
      </div>

      <div className="mt-4 space-y-2.5">
        {BREAKDOWN_ROWS.map((row) => {
          const val = score.breakdown[row.key];
          const pct = Math.min(100, Math.round((val / row.max) * 100));
          return (
            <div key={row.key}>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-ink-soft">{row.label}</span>
                <span className="tabular font-semibold text-ink">
                  {val} / {row.max}
                </span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface-warm">
                <div className="h-full rounded-full bg-terracotta transition-all" style={{ width: `${pct}%` }} />
              </div>
            </div>
          );
        })}
      </div>

      <p className="mt-3 flex items-start gap-2 rounded-xl bg-sage-soft p-3 text-xs leading-relaxed text-ink">
        <Info className="mt-0.5 size-3.5 shrink-0 text-sage-deep" aria-hidden="true" />
        {score.explanation}
      </p>

      {score.milestones.length > 0 ? (
        <div className="mt-4">
          <p className="mb-2 text-xs font-semibold tracking-wide text-meta uppercase">Family milestones</p>
          <div className="flex flex-wrap gap-2">
            {score.milestones.map((m) => (
              <StatusBadge
                key={m.key}
                tone={m.achieved ? "positive" : "neutral"}
                icon={m.achieved ? Award : Circle}
                className={m.achieved ? "" : "border border-dashed border-border bg-background text-meta"}
              >
                {m.label}
              </StatusBadge>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function LiveMediaStage({
  room,
  onLeave,
  onEnd,
}: {
  room: CallRoom;
  onLeave: () => void;
  onEnd: () => void;
}) {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteContainerRef = useRef<HTMLDivElement | null>(null);
  const remoteAudioRef = useRef<HTMLDivElement | null>(null);
  const lkRoomRef = useRef<Room | null>(null);
  const [status, setStatus] = useState<"connecting" | "connected" | "error">("connecting");
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [micOn, setMicOn] = useState(false);
  const [camOn, setCamOn] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [remoteCount, setRemoteCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const lkRoom = new Room({ adaptiveStream: true, dynacast: true });
    lkRoomRef.current = lkRoom;

    const attachTrack = (track: RemoteTrack, pub: RemoteTrackPublication, _p: RemoteParticipant) => {
      if (track.kind === Track.Kind.Audio) {
        if (!remoteAudioRef.current) return;
        remoteAudioRef.current.querySelector(`[data-track-sid="${pub.trackSid}"]`)?.remove();
        const el = track.attach() as HTMLAudioElement;
        el.dataset["trackSid"] = pub.trackSid;
        el.autoplay = true;
        el.muted = false;
        remoteAudioRef.current.appendChild(el);
        void el.play().catch(() => setAudioBlocked(true));
        return;
      }
      if (!remoteContainerRef.current) return;
      remoteContainerRef.current.querySelector(`[data-track-sid="${pub.trackSid}"]`)?.remove();
      const el = track.attach() as HTMLVideoElement;
      el.dataset["trackSid"] = pub.trackSid;
      el.autoplay = true;
      el.playsInline = true;
      el.muted = true; // Audio plays through its dedicated <audio> track element above.
      el.className = "h-44 w-full rounded-xl bg-ink object-cover";
      remoteContainerRef.current.appendChild(el);
    };

    const detachTrack = (track: RemoteTrack, pub: RemoteTrackPublication) => {
      track.detach().forEach((el) => el.remove());
      remoteContainerRef.current?.querySelector(`[data-track-sid="${pub.trackSid}"]`)?.remove();
      remoteAudioRef.current?.querySelector(`[data-track-sid="${pub.trackSid}"]`)?.remove();
    };

    lkRoom.on(RoomEvent.TrackSubscribed, attachTrack);
    lkRoom.on(RoomEvent.TrackUnsubscribed, detachTrack);
    lkRoom.on(RoomEvent.AudioPlaybackStatusChanged, () => {
      setAudioBlocked(!lkRoom.canPlaybackAudio);
    });
    lkRoom.on(RoomEvent.ParticipantConnected, () => setRemoteCount(lkRoom.remoteParticipants.size));
    lkRoom.on(RoomEvent.ParticipantDisconnected, () => setRemoteCount(lkRoom.remoteParticipants.size));
    lkRoom.on(RoomEvent.Disconnected, () => {
      if (!cancelled) onLeave();
    });

    (async () => {
      try {
        const creds = await service.getCallRoomToken(room.id);
        if (cancelled) return;
        await lkRoom.connect(creds.url, creds.token);
        if (cancelled) {
          await lkRoom.disconnect();
          return;
        }
        // Explicitly unlock browser audio playback for remote participants.
        await lkRoom.startAudio().catch(() => {});
        setAudioBlocked(!lkRoom.canPlaybackAudio);

        // Attach any tracks that were already subscribed before mount finished.
        lkRoom.remoteParticipants.forEach((p) => {
          p.trackPublications.forEach((pub) => {
            if (pub.isSubscribed && pub.track) {
              attachTrack(pub.track as RemoteTrack, pub as RemoteTrackPublication, p);
            }
          });
        });

        // Enable mic and camera independently so one permission issue doesn't block the other.
        try {
          await lkRoom.localParticipant.setMicrophoneEnabled(true);
          if (!cancelled) setMicOn(true);
        } catch {
          if (!cancelled) {
            setMicOn(false);
            toast.error("Microphone access blocked", {
              description: "Allow microphone permission in your browser address bar, then click Unmute.",
            });
          }
        }

        if (room.callType !== "audio") {
          try {
            await lkRoom.localParticipant.setCameraEnabled(true);
            const camPub = lkRoom.localParticipant.getTrackPublication(Track.Source.Camera);
            if (camPub?.videoTrack && localVideoRef.current) {
              camPub.videoTrack.attach(localVideoRef.current);
            }
            if (!cancelled) setCamOn(true);
          } catch {
            if (!cancelled) {
              setCamOn(false);
              toast.error("Camera unavailable", {
                description: "You can still talk with audio or allow camera permission and click Camera on.",
              });
            }
          }
        }

        setRemoteCount(lkRoom.remoteParticipants.size);
        setStatus("connected");
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error && !("kind" in err) ? err.message : friendlyError(err);
          setErrMsg(msg);
          setStatus("error");
        }
      }
    })();

    return () => {
      cancelled = true;
      lkRoom.removeAllListeners();
      void lkRoom.disconnect();
      lkRoomRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.id, room.callType]);

  const enableAudio = async () => {
    try {
      await lkRoomRef.current?.startAudio();
      remoteAudioRef.current?.querySelectorAll("audio").forEach((el) => {
        el.muted = false;
        void el.play().catch(() => {});
      });
      setAudioBlocked(false);
      toast.success("Audio enabled");
    } catch {
      toast.error("Could not start audio — click anywhere on the page and try again.");
    }
  };

  const toggleMic = async () => {
    const next = !micOn;
    try {
      await lkRoomRef.current?.localParticipant.setMicrophoneEnabled(next);
      setMicOn(next);
    } catch (err) {
      toast.error("Could not toggle microphone", {
        description: err instanceof Error ? err.message : friendlyError(err),
      });
    }
  };

  const toggleCam = async () => {
    const next = !camOn;
    try {
      await lkRoomRef.current?.localParticipant.setCameraEnabled(next);
      if (next && localVideoRef.current) {
        const camPub = lkRoomRef.current?.localParticipant.getTrackPublication(Track.Source.Camera);
        camPub?.videoTrack?.attach(localVideoRef.current);
      }
      setCamOn(next);
    } catch (err) {
      toast.error("Could not toggle camera", {
        description: err instanceof Error ? err.message : friendlyError(err),
      });
    }
  };

  return (
    <section className="card-surface overflow-hidden border-terracotta/50 p-4 sm:p-5" aria-label="Active WebRTC family call">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold tracking-wide text-terracotta-dark uppercase">Live Call</p>
          <h2 className="text-lg font-bold text-ink">{room.title}</h2>
        </div>
        <StatusBadge tone={status === "connected" ? "positive" : status === "error" ? "danger" : "warning"}>
          {status === "connected"
            ? `Connected · ${remoteCount} remote`
            : status === "error"
              ? "Media unavailable"
              : "Connecting…"}
        </StatusBadge>
      </div>

      {/* Dedicated hidden audio container so remote <audio> tracks never collide with video layout */}
      <div ref={remoteAudioRef} className="sr-only" aria-hidden="true" />

      {audioBlocked ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ochre bg-ochre-soft p-3 text-sm text-ink" role="alert">
          <span>Your browser paused incoming audio. Click to hear family members.</span>
          <Button type="button" size="sm" onClick={() => void enableAudio()}>
            Enable sound
          </Button>
        </div>
      ) : null}

      {status === "error" ? (
        <p className="mt-3 rounded-xl bg-danger-soft p-3 text-sm text-ink" role="alert">
          {errMsg ?? "Could not connect to LiveKit media server. Check camera/mic permissions and LIVEKIT_* configuration."}
        </p>
      ) : (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="flex min-h-44 flex-col items-center justify-center gap-2 rounded-xl bg-surface-warm p-2 text-center text-sm text-muted-foreground">
            {remoteCount === 0 ? <p>Waiting for family members to join…</p> : null}
            <div ref={remoteContainerRef} className="flex w-full flex-col gap-2" />
          </div>
          {room.callType !== "audio" ? (
            <div className="relative overflow-hidden rounded-xl bg-ink">
              <video ref={localVideoRef} autoPlay muted playsInline className="h-44 w-full object-cover" />
              <span className="absolute bottom-2 left-2 rounded-full bg-ink/70 px-2 py-0.5 text-xs font-semibold text-background">
                You
              </span>
            </div>
          ) : (
            <div className="flex min-h-44 flex-col items-center justify-center gap-2 rounded-xl bg-sage-soft p-4 text-center">
              <PhoneCall className="size-8 text-sage-deep" aria-hidden="true" />
              <p className="text-sm font-semibold text-ink">Audio call active</p>
              <p className="text-xs text-ink-soft">BaatLoop never listens to or records your call audio.</p>
            </div>
          )}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
        <Button type="button" variant={micOn ? "outline" : "destructive"} size="lg" onClick={() => void toggleMic()}>
          {micOn ? <Mic aria-hidden="true" /> : <MicOff aria-hidden="true" />}
          {micOn ? "Mute" : "Unmute"}
        </Button>
        {room.callType !== "audio" ? (
          <Button type="button" variant={camOn ? "outline" : "destructive"} size="lg" onClick={() => void toggleCam()}>
            {camOn ? <Video aria-hidden="true" /> : <VideoOff aria-hidden="true" />}
            {camOn ? "Camera off" : "Camera on"}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="outline"
          size="lg"
          onClick={() => {
            void lkRoomRef.current?.disconnect();
            onLeave();
          }}
        >
          Leave
        </Button>
        <Button
          type="button"
          variant="destructive"
          size="lg"
          onClick={() => {
            void lkRoomRef.current?.disconnect();
            onEnd();
          }}
        >
          <PhoneOff aria-hidden="true" />
          End call
        </Button>
      </div>
    </section>
  );
}

function ConnectPage() {
  const search = Route.useSearch();
  const { circleId } = useActiveCircle();
  const queryClient = useQueryClient();

  const caps = useQuery(callCapabilitiesQuery());
  const roomsQ = useQuery({ ...callRoomsQuery(circleId), enabled: Boolean(circleId) });
  const membersQ = useQuery({ ...membersQuery(circleId), enabled: Boolean(circleId) });
  const profileQ = useQuery(profileQuery());
  const scoreQ = useQuery({ ...connectionScoreQuery(circleId), enabled: Boolean(circleId) });

  const [createOpen, setCreateOpen] = useState(Boolean(search.targetMemberId));
  const [title, setTitle] = useState("");
  const [callType, setCallType] = useState<CallRoomType>(search.callType ?? "audio");
  const [selectedIds, setSelectedIds] = useState<string[]>(search.targetMemberId ? [search.targetMemberId] : []);
  const [scheduledFor, setScheduledFor] = useState("");

  const [activeMediaRoom, setActiveMediaRoom] = useState<CallRoom | null>(null);
  const [companionRoom, setCompanionRoom] = useState<CallRoom | null>(null);
  const [companionPhase, setCompanionPhase] = useState<"before" | "during" | "after">("before");
  const [companionData, setCompanionData] = useState<CallCompanionResult | null>(null);

  const [noteRoom, setNoteRoom] = useState<CallRoom | null>(null);
  const [noteText, setNoteText] = useState("");
  const [noteTitle, setNoteTitle] = useState("");
  const [proposeMem, setProposeMem] = useState(true);

  const myId = profileQ.data?.id ?? "";
  const otherMembers = (membersQ.data ?? []).filter((m) => !m.isYou);
  const rooms = roomsQ.data ?? [];

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["call-rooms", circleId] }),
      queryClient.invalidateQueries({ queryKey: ["connection-score", circleId] }),
    ]);
  };

  const createRoom = useMutation({
    mutationFn: () =>
      service.createCallRoom({
        circleId,
        ...(title.trim() ? { title: title.trim() } : {}),
        callType,
        participantUserIds: selectedIds,
        ...(scheduledFor ? { scheduledFor: new Date(scheduledFor).toISOString() } : {}),
      }),
    onSuccess: async (room) => {
      await invalidateAll();
      setCreateOpen(false);
      setTitle("");
      setScheduledFor("");
      toast.success(room.status === "scheduled" ? "Family call scheduled" : "Call room created");
      if (room.status === "ringing" && caps.data?.configured) {
        setActiveMediaRoom(room);
      } else {
        setCompanionRoom(room);
        setCompanionPhase("before");
      }
    },
    onError: (err) => toast.error("Could not create call", { description: friendlyError(err) }),
  });

  const respond = useMutation({
    mutationFn: ({ roomId, action }: { roomId: string; action: "accept" | "decline" | "join" | "leave" | "end" | "cancel" | "mark_missed" }) =>
      service.respondToCallRoom(roomId, action),
    onSuccess: async (updated, vars) => {
      await invalidateAll();
      if (vars.action === "end") {
        setActiveMediaRoom(null);
        setNoteRoom(updated);
        toast.success("Call ended — you can optionally save a note below");
      } else if (vars.action === "leave") {
        setActiveMediaRoom(null);
      } else if ((vars.action === "accept" || vars.action === "join") && caps.data?.configured) {
        setActiveMediaRoom(updated);
      }
    },
    onError: (err) => toast.error("Could not update call", { description: friendlyError(err) }),
  });

  const loadCompanion = useMutation({
    mutationFn: ({ roomId, phase }: { roomId: string; phase: "before" | "during" | "after" }) =>
      service.getCallCompanion(roomId, phase),
    onSuccess: (data) => setCompanionData(data),
    onError: (err) => toast.error("Could not load AI Call Companion", { description: friendlyError(err) }),
  });

  const saveNote = useMutation({
    mutationFn: () =>
      service.savePostCallNote(noteRoom!.id, {
        note: noteText.trim(),
        proposeMemory: proposeMem,
        ...(noteTitle.trim() ? { memoryTitle: noteTitle.trim() } : {}),
      }),
    onSuccess: async (res) => {
      await invalidateAll();
      await queryClient.invalidateQueries({ queryKey: ["memories", circleId] });
      setNoteRoom(null);
      setNoteText("");
      setNoteTitle("");
      toast.success(
        res.proposedMemoryId
          ? "Note saved & pending memory sent for review in Family Memories"
          : "Post-call note saved",
      );
    },
    onError: (err) => toast.error("Could not save note", { description: friendlyError(err) }),
  });

  const incoming = rooms.filter(
    (r) => r.status === "ringing" && r.createdBy !== myId && r.participants.some((p) => p.userId === myId),
  );
  const scheduled = rooms.filter((r) => r.status === "scheduled");
  const activeOrRinging = rooms.filter((r) => r.status === "active" || r.status === "ringing");
  const history = rooms.filter((r) => r.status === "ended" || r.status === "missed" || r.status === "declined" || r.status === "cancelled");

  const openQuickStart = (type: CallRoomType) => {
    setCallType(type);
    setSelectedIds(type === "group" ? otherMembers.map((m) => m.id) : otherMembers[0] ? [otherMembers[0].id] : []);
    setCreateOpen(true);
  };

  const toggleParticipant = (uid: string) => {
    setSelectedIds((prev) => (prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]));
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Connect"
        description="In-app audio & video calls, scheduled family calls, AI Call Companion, and your weekly Family Connection Score."
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => openQuickStart("audio")} disabled={!circleId}>
              <Phone aria-hidden="true" />
              Audio call
            </Button>
            <Button variant="outline" onClick={() => openQuickStart("video")} disabled={!circleId}>
              <Video aria-hidden="true" />
              Video call
            </Button>
            <Button onClick={() => openQuickStart("group")} disabled={!circleId}>
              <Users aria-hidden="true" />
              Group call
            </Button>
          </div>
        }
      />

      {/* Honest LiveKit configuration banner */}
      {caps.data && !caps.data.configured ? (
        <div
          className="flex items-start gap-3 rounded-2xl border border-ochre/70 bg-ochre-soft p-4 text-sm text-ink"
          role="note"
        >
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-terracotta-dark" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-bold">Live media requires LiveKit credentials</p>
            <p className="leading-relaxed text-ink-soft">{caps.data.message}</p>
            {caps.data.missingEnvVars.length > 0 ? (
              <p className="font-mono text-xs text-ink">
                Missing in backend/.env: {caps.data.missingEnvVars.join(", ")}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Active LiveKit WebRTC stage */}
      {activeMediaRoom ? (
        <LiveMediaStage
          room={activeMediaRoom}
          onLeave={() => respond.mutate({ roomId: activeMediaRoom.id, action: "leave" })}
          onEnd={() => respond.mutate({ roomId: activeMediaRoom.id, action: "end" })}
        />
      ) : null}

      {/* Incoming calls */}
      {incoming.length > 0 ? (
        <section className="space-y-2.5" aria-label="Incoming family calls">
          {incoming.map((room) => (
            <div key={room.id} className="card-surface flex flex-wrap items-center justify-between gap-3 border-terracotta bg-terracotta-soft/60 p-4">
              <div className="flex items-center gap-3">
                <PhoneIncoming className="size-6 animate-pulse text-terracotta-dark" aria-hidden="true" />
                <div>
                  <p className="font-bold text-ink">Incoming {room.callType} call: {room.title}</p>
                  <p className="text-xs text-ink-soft">{room.participants.map((p) => p.displayName).join(", ")}</p>
                </div>
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => respond.mutate({ roomId: room.id, action: "accept" })}>
                  Accept
                </Button>
                <Button variant="outline" size="sm" onClick={() => respond.mutate({ roomId: room.id, action: "decline" })}>
                  Decline
                </Button>
              </div>
            </div>
          ))}
        </section>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-7">
          {/* Active & scheduled rooms */}
          <section className="card-surface p-4 sm:p-5" aria-labelledby="active-calls-title">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 id="active-calls-title" className="text-lg font-bold text-ink">
                Active & scheduled calls
              </h2>
              <Button variant="ghost" size="sm" onClick={() => openQuickStart("group")}>
                <CalendarClock aria-hidden="true" />
                Schedule
              </Button>
            </div>
            {activeOrRinging.length === 0 && scheduled.length === 0 ? (
              <EmptyState
                icon={PhoneCall}
                title="No calls scheduled yet"
                description="Start a 1:1 audio/video call or schedule Sunday Family Hour with your circle."
              />
            ) : (
              <ul className="space-y-3">
                {[...activeOrRinging, ...scheduled].map((room) => (
                  <li key={room.id} className="rounded-xl border border-border bg-surface-warm p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-bold text-ink">{room.title}</p>
                        <p className="text-xs text-meta">
                          <span className="capitalize">{room.callType}</span> call
                          {room.scheduledFor ? ` · ${formatWhen(room.scheduledFor)}` : ""}
                        </p>
                      </div>
                      <StatusBadge
                        tone={STATUS_TONE[room.status]}
                        className={STATUS_TONE[room.status] === "neutral" ? "border border-border bg-card text-ink-soft" : ""}
                      >
                        {room.status}
                      </StatusBadge>
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {room.participants.map((p) => (
                        <span key={p.userId} className="inline-flex items-center gap-1.5 rounded-full bg-card px-2.5 py-1 text-xs font-medium text-ink">
                          <FamilyAvatar name={p.displayName} size="sm" />
                          {p.displayName}
                        </span>
                      ))}
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {caps.data?.configured &&
                      (room.callType === "group" ||
                        room.createdBy === myId ||
                        room.participants.some((p) => p.userId === myId)) ? (
                        <Button size="sm" onClick={() => setActiveMediaRoom(room)}>
                          Join live
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setCompanionRoom(room);
                          setCompanionPhase(room.status === "active" ? "during" : "before");
                          loadCompanion.mutate({ roomId: room.id, phase: room.status === "active" ? "during" : "before" });
                        }}
                      >
                        <Sparkles aria-hidden="true" />
                        AI Companion
                      </Button>
                      {room.status !== "ended" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => respond.mutate({ roomId: room.id, action: "end" })}
                        >
                          Mark ended
                        </Button>
                      ) : null}
                      {room.createdBy === myId && (room.status === "scheduled" || room.status === "ringing") ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => respond.mutate({ roomId: room.id, action: "cancel" })}
                        >
                          Cancel
                        </Button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Optional non-listening AI Call Companion */}
          {companionRoom ? (
            <section className="card-surface border-sage-deep/30 p-4 sm:p-5" aria-label="AI Call Companion">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="flex items-center gap-1.5 text-lg font-bold text-ink">
                      <Sparkles className="size-4 text-sage-deep" aria-hidden="true" />
                      AI Call Companion
                    </h2>
                    <StatusBadge tone="positive" icon={ShieldCheck}>
                      Not listening to call audio
                    </StatusBadge>
                  </div>
                  <p className="mt-0.5 text-xs text-meta">For: {companionRoom.title}</p>
                </div>
                <Button variant="ghost" size="icon" aria-label="Close companion" onClick={() => setCompanionRoom(null)}>
                  <X className="size-4" />
                </Button>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {(["before", "during", "after"] as const).map((ph) => (
                  <button
                    key={ph}
                    type="button"
                    aria-pressed={companionPhase === ph}
                    onClick={() => {
                      setCompanionPhase(ph);
                      loadCompanion.mutate({ roomId: companionRoom.id, phase: ph });
                    }}
                    className={cn(
                      "min-h-9 cursor-pointer rounded-full border px-3 text-xs font-semibold capitalize",
                      companionPhase === ph ? "border-ink bg-ink text-background" : "border-border bg-card text-ink",
                    )}
                  >
                    {ph} call
                  </button>
                ))}
              </div>
              {loadCompanion.isPending ? (
                <div className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" /> Preparing grounded starters…
                </div>
              ) : companionData ? (
                <div className="mt-4 space-y-3 text-sm text-ink">
                  <div className="rounded-xl bg-sage-soft p-3.5">
                    <p className="text-xs font-semibold tracking-wide text-sage-deep uppercase">Conversation starters</p>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4">
                      {companionData.starters.map((s, idx) => (
                        <li key={idx}>{s}</li>
                      ))}
                    </ul>
                  </div>
                  {companionData.followUpIdeas.length > 0 ? (
                    <div className="rounded-xl bg-surface-warm p-3.5">
                      <p className="text-xs font-semibold tracking-wide text-ink-soft uppercase">Follow-up ideas</p>
                      <ul className="mt-1.5 list-disc space-y-1 pl-4">
                        {companionData.followUpIdeas.map((s, idx) => (
                          <li key={idx}>{s}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {companionData.relatedMemories.length > 0 ? (
                    <div>
                      <p className="mb-1.5 text-xs font-semibold tracking-wide text-meta uppercase">Grounded memories</p>
                      <ul className="space-y-1.5">
                        {companionData.relatedMemories.map((m) => (
                          <li key={m.id} className="rounded-lg border border-border p-2.5 text-xs">
                            <p className="font-semibold text-ink">{m.title}</p>
                            <p className="mt-0.5 text-muted-foreground">{m.snippet}</p>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setNoteRoom(companionRoom);
                      setNoteTitle(`Notes from ${companionRoom.title}`);
                    }}
                  >
                    <NotebookPen aria-hidden="true" />
                    Save post-call note
                  </Button>
                </div>
              ) : (
                <Button
                  size="sm"
                  className="mt-3"
                  onClick={() => loadCompanion.mutate({ roomId: companionRoom.id, phase: companionPhase })}
                >
                  Load grounded starters
                </Button>
              )}
            </section>
          ) : null}

          {/* Call history */}
          <section className="card-surface p-4 sm:p-5" aria-labelledby="call-history-title">
            <h2 id="call-history-title" className="mb-3 text-lg font-bold text-ink">
              Call history
            </h2>
            {history.length === 0 ? (
              <p className="text-sm text-muted-foreground">Completed, missed, and declined calls will appear here.</p>
            ) : (
              <ul className="space-y-2.5">
                {history.map((room) => (
                  <li key={room.id} className="rounded-xl bg-surface-warm p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-ink">{room.title}</p>
                        <p className="text-xs text-meta">
                          <span className="capitalize">{room.callType}</span> · {formatWhen(room.endedAt ?? room.createdAt)}
                          {room.durationSeconds != null ? ` · ${formatDuration(room.durationSeconds)}` : ""}
                        </p>
                      </div>
                      <StatusBadge
                        tone={STATUS_TONE[room.status]}
                        className={STATUS_TONE[room.status] === "neutral" ? "border border-border bg-card text-ink-soft" : ""}
                      >
                        {room.status}
                      </StatusBadge>
                    </div>
                    {room.aiCompanionNotes ? (
                      <p className="mt-2 rounded-lg bg-card p-2 text-xs text-ink">{room.aiCompanionNotes}</p>
                    ) : null}
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 px-2.5 text-xs"
                        onClick={() => {
                          setNoteRoom(room);
                          setNoteText(room.aiCompanionNotes ?? "");
                          setNoteTitle(`Notes from ${room.title}`);
                        }}
                      >
                        <NotebookPen className="size-3.5" aria-hidden="true" />
                        {room.aiCompanionNotes ? "Edit note" : "Add note"}
                      </Button>
                      <Button asChild variant="ghost" size="sm" className="h-8 px-2.5 text-xs">
                        <Link to="/app/chains">Continue in Voice Chains</Link>
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-border bg-surface-warm p-4 text-sm text-ink sm:p-5">
            <h2 className="font-bold">Keep the loop going</h2>
            <p className="mt-1 text-muted-foreground">
              Missed someone live? Pass a voice message forward in Voice Chains, or save a family story for review.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/app/chains">Voice Chains</Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link to="/app/memories">Family Memories</Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link to="/app/quests">Call Challenges</Link>
              </Button>
            </div>
          </section>
        </div>

        <div className="space-y-5 lg:col-span-5">
          {scoreQ.data ? <ScoreCard score={scoreQ.data} /> : null}
        </div>
      </div>

      {/* Start / Schedule Call Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              createRoom.mutate();
            }}
          >
            <DialogHeader>
              <DialogTitle>{scheduledFor ? "Schedule a family call" : "Start a family call"}</DialogTitle>
              <DialogDescription>
                WebRTC in-app call for BaatLoop circle members. Never dials phone numbers automatically.
              </DialogDescription>
            </DialogHeader>
            <div>
              <Label htmlFor="call-title">Call title</Label>
              <Input
                id="call-title"
                className="mt-1.5"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={callType === "group" ? "Sunday Family Hour" : "Quick catch-up"}
              />
            </div>
            <div>
              <Label htmlFor="call-type">Type</Label>
              <Select value={callType} onValueChange={(v) => setCallType(v as CallRoomType)}>
                <SelectTrigger id="call-type" className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="audio">1:1 Audio call</SelectItem>
                  <SelectItem value="video">1:1 Video call</SelectItem>
                  <SelectItem value="group">Group family call</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Invite family members</Label>
              {otherMembers.length === 0 ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  You're the only active member in this circle so far — you can still create or schedule a call room now and invite family from Family Circle.
                </p>
              ) : (
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {otherMembers.map((m) => {
                    const active = selectedIds.includes(m.id);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleParticipant(m.id)}
                        className={cn(
                          "min-h-9 cursor-pointer rounded-full border px-3 text-xs font-semibold",
                          active ? "border-terracotta bg-terracotta-soft text-terracotta-dark" : "border-border bg-card text-ink",
                        )}
                      >
                        {m.displayName}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <div>
              <Label htmlFor="call-when">Schedule for later (optional)</Label>
              <Input
                id="call-when"
                type="datetime-local"
                className="mt-1.5"
                value={scheduledFor}
                onChange={(e) => setScheduledFor(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="submit" disabled={createRoom.isPending}>
                {createRoom.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                {scheduledFor ? "Schedule call" : "Create call room"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Post-call note & optional pending memory proposal */}
      <Dialog open={noteRoom !== null} onOpenChange={(o) => !o && setNoteRoom(null)}>
        <DialogContent>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (noteText.trim().length >= 2) saveNote.mutate();
            }}
          >
            <DialogHeader>
              <DialogTitle>Post-call note</DialogTitle>
              <DialogDescription>
                Optionally capture a story or detail from {noteRoom?.title ?? "this call"}. Saved memories start as{" "}
                <strong>pending</strong> until you approve them.
              </DialogDescription>
            </DialogHeader>
            <div>
              <Label htmlFor="pc-title">Memory title (optional)</Label>
              <Input id="pc-title" className="mt-1.5" value={noteTitle} onChange={(e) => setNoteTitle(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="pc-note">What would you like to remember?</Label>
              <Textarea
                id="pc-note"
                rows={4}
                className="mt-1.5"
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder="e.g. Grandma shared that she grew up near the river and loved mango pickle in summer."
              />
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-ink">
              <input type="checkbox" checked={proposeMem} onChange={(e) => setProposeMem(e.target.checked)} />
              Propose this as a pending Family Memory for review
            </label>
            <DialogFooter>
              <Button type="submit" disabled={noteText.trim().length < 2 || saveNote.isPending}>
                {saveNote.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                Save note
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
