import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Room, RoomEvent, Track, type RemoteParticipant, type RemoteTrack, type RemoteTrackPublication } from "livekit-client";
import { Mic, MicOff, PhoneCall, PhoneOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useActiveCircle } from "@/hooks/use-circle";
import { friendlyError } from "@/lib/api/client";
import { service } from "@/services";
import { callRoomsQuery } from "@/services/queries";
import type { CallRoom } from "@/types";

export interface RemoteTileInfo {
  identity: string;
  name: string;
  micMuted: boolean;
  camOn: boolean;
}

interface ActiveCallContextValue {
  activeRoom: CallRoom | null;
  status: "idle" | "connecting" | "connected" | "error";
  errorMsg: string | null;
  micOn: boolean;
  camOn: boolean;
  audioBlocked: boolean;
  remoteTiles: RemoteTileInfo[];
  startCallMedia: (room: CallRoom) => void;
  retryMedia: () => void;
  leaveCall: (skipServer?: boolean) => Promise<void>;
  endCall: () => Promise<CallRoom | null>;
  toggleMic: () => Promise<void>;
  toggleCam: () => Promise<void>;
  enableAudio: () => Promise<void>;
  localVideoRef: React.RefObject<HTMLVideoElement | null>;
  remoteContainerRef: React.RefObject<HTMLDivElement | null>;
}

const ActiveCallContext = createContext<ActiveCallContextValue | null>(null);

export function ActiveCallProvider({ children }: { children: ReactNode }) {
  const { circleId } = useActiveCircle();
  const qc = useQueryClient();
  const pathname = useLocation({ select: (l) => l.pathname });
  const roomsQ = useQuery({ ...callRoomsQuery(circleId), enabled: Boolean(circleId) });

  const [activeRoom, setActiveRoom] = useState<CallRoom | null>(null);
  const [connectSeq, setConnectSeq] = useState(0);
  const [status, setStatus] = useState<"idle" | "connecting" | "connected" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [micOn, setMicOn] = useState(false);
  const [camOn, setCamOn] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [remoteTiles, setRemoteTiles] = useState<RemoteTileInfo[]>([]);

  const lkRoomRef = useRef<Room | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteContainerRef = useRef<HTMLDivElement | null>(null);
  const remoteAudioRef = useRef<HTMLDivElement | null>(null);
  const activeCircleRef = useRef<string>(circleId);

  const teardownMedia = useCallback(() => {
    const lk = lkRoomRef.current;
    lkRoomRef.current = null;
    if (lk) {
      lk.removeAllListeners();
      void lk.disconnect();
    }
    if (remoteAudioRef.current) remoteAudioRef.current.innerHTML = "";
    if (remoteContainerRef.current) remoteContainerRef.current.innerHTML = "";
    setRemoteTiles([]);
    setMicOn(false);
    setCamOn(false);
    setAudioBlocked(false);
  }, []);

  // Guard circle switch: cleanly disconnect active call when switching to another family circle.
  useEffect(() => {
    if (activeRoom && circleId && activeRoom.circleId !== circleId) {
      teardownMedia();
      void service.respondToCallRoom(activeRoom.id, "leave").catch(() => {});
      setActiveRoom(null);
      setStatus("idle");
      toast.info("Left your active call when switching family circles.");
    }
    activeCircleRef.current = circleId;
  }, [activeRoom, circleId, teardownMedia]);

  // Close call stage & toast when the other participant declines, cancels, or ends the call.
  useEffect(() => {
    if (!activeRoom || !roomsQ.data) return;
    const latest = roomsQ.data.find((r) => r.id === activeRoom.id);
    if (!latest) return;
    if (["declined", "ended", "missed", "cancelled"].includes(latest.status)) {
      const msg =
        latest.status === "declined"
          ? "Call declined"
          : latest.status === "cancelled"
            ? "Call cancelled"
            : latest.status === "missed"
              ? "No answer — call timed out"
              : "Call ended";
      teardownMedia();
      setActiveRoom(null);
      setStatus("idle");
      setErrorMsg(null);
      toast.info(msg);
    }
  }, [activeRoom, roomsQ.data, teardownMedia]);

  useEffect(() => {
    if (!activeRoom) {
      teardownMedia();
      setStatus("idle");
      setErrorMsg(null);
      return;
    }

    let cancelled = false;
    setStatus("connecting");
    setErrorMsg(null);
    const lkRoom = new Room({ adaptiveStream: true, dynacast: true });
    lkRoomRef.current = lkRoom;

    const syncRemoteTiles = () => {
      const next: RemoteTileInfo[] = [];
      lkRoom.remoteParticipants.forEach((p) => {
        const micPub = p.getTrackPublication(Track.Source.Microphone);
        const camPub = p.getTrackPublication(Track.Source.Camera);
        next.push({
          identity: p.identity,
          name: p.name || "Family member",
          micMuted: micPub ? micPub.isMuted : true,
          camOn: Boolean(camPub?.isSubscribed && camPub.track && !camPub.isMuted),
        });
      });
      setRemoteTiles(next);
    };

    const attachTrack = (track: RemoteTrack, pub: RemoteTrackPublication, p: RemoteParticipant) => {
      if (track.kind === Track.Kind.Audio) {
        if (!remoteAudioRef.current) return;
        remoteAudioRef.current.querySelector(`[data-track-sid="${pub.trackSid}"]`)?.remove();
        const el = track.attach() as HTMLAudioElement;
        el.dataset["trackSid"] = pub.trackSid;
        el.autoplay = true;
        el.muted = false;
        remoteAudioRef.current.appendChild(el);
        void el.play().catch(() => setAudioBlocked(true));
        syncRemoteTiles();
        return;
      }
      if (remoteContainerRef.current) {
        remoteContainerRef.current.querySelector(`[data-track-sid="${pub.trackSid}"]`)?.remove();
        const wrapper = document.createElement("div");
        wrapper.dataset["trackSid"] = pub.trackSid;
        wrapper.className = "relative overflow-hidden rounded-xl bg-ink";
        const el = track.attach() as HTMLVideoElement;
        el.autoplay = true;
        el.playsInline = true;
        el.muted = true;
        el.className = "h-44 w-full bg-ink object-cover";
        const label = document.createElement("span");
        label.className = "absolute bottom-2 left-2 rounded-full bg-ink/75 px-2.5 py-0.5 text-xs font-semibold text-background";
        label.textContent = p.name || "Family member";
        wrapper.appendChild(el);
        wrapper.appendChild(label);
        remoteContainerRef.current.appendChild(wrapper);
      }
      syncRemoteTiles();
    };

    const detachTrack = (track: RemoteTrack, pub: RemoteTrackPublication) => {
      track.detach().forEach((el) => el.remove());
      remoteContainerRef.current?.querySelector(`[data-track-sid="${pub.trackSid}"]`)?.remove();
      remoteAudioRef.current?.querySelector(`[data-track-sid="${pub.trackSid}"]`)?.remove();
      syncRemoteTiles();
    };

    lkRoom.on(RoomEvent.TrackSubscribed, attachTrack);
    lkRoom.on(RoomEvent.TrackUnsubscribed, detachTrack);
    lkRoom.on(RoomEvent.TrackMuted, syncRemoteTiles);
    lkRoom.on(RoomEvent.TrackUnmuted, syncRemoteTiles);
    lkRoom.on(RoomEvent.ParticipantConnected, syncRemoteTiles);
    lkRoom.on(RoomEvent.ParticipantDisconnected, syncRemoteTiles);
    lkRoom.on(RoomEvent.AudioPlaybackStatusChanged, () => setAudioBlocked(!lkRoom.canPlaybackAudio));
    lkRoom.on(RoomEvent.Disconnected, () => {
      if (!cancelled) {
        setStatus("error");
        setErrorMsg("You were disconnected from the call. Check your connection and tap Retry.");
      }
    });

    (async () => {
      try {
        const creds = await service.getCallRoomToken(activeRoom.id);
        if (cancelled) return;
        await lkRoom.connect(creds.url, creds.token);
        if (cancelled) {
          await lkRoom.disconnect();
          return;
        }
        await lkRoom.startAudio().catch(() => {});
        setAudioBlocked(!lkRoom.canPlaybackAudio);

        lkRoom.remoteParticipants.forEach((p) => {
          p.trackPublications.forEach((pub) => {
            if (pub.isSubscribed && pub.track) {
              attachTrack(pub.track as RemoteTrack, pub as RemoteTrackPublication, p);
            }
          });
        });

        try {
          await lkRoom.localParticipant.setMicrophoneEnabled(true);
          if (!cancelled) setMicOn(true);
        } catch {
          if (!cancelled) {
            setMicOn(false);
            toast.error("Microphone access blocked", {
              description: "Allow microphone access in your browser bar, then tap Unmute.",
            });
          }
        }

        if (activeRoom.callType !== "audio") {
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
                description: "You can still talk with audio or allow camera permission and tap Camera on.",
              });
            }
          }
        }

        syncRemoteTiles();
        if (!cancelled) setStatus("connected");
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error && !("kind" in err) ? err.message : friendlyError(err);
          setErrorMsg(msg || "Could not connect to the call right now. Please try again.");
          setStatus("error");
        }
      }
    })();

    return () => {
      cancelled = true;
      lkRoom.removeAllListeners();
      void lkRoom.disconnect();
      if (lkRoomRef.current === lkRoom) lkRoomRef.current = null;
    };
    // Reconnect only when room changes or user taps Retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRoom?.id, connectSeq]);

  // Re-attach local camera element when user navigates back to /app/connect mid-call.
  useEffect(() => {
    if (!pathname.startsWith("/app/connect") || !camOn || !localVideoRef.current || !lkRoomRef.current) return;
    const camPub = lkRoomRef.current.localParticipant.getTrackPublication(Track.Source.Camera);
    if (camPub?.videoTrack) camPub.videoTrack.attach(localVideoRef.current);
  }, [pathname, camOn]);

  const startCallMedia = useCallback((room: CallRoom) => {
    setActiveRoom(room);
    setConnectSeq((s) => s + 1);
  }, []);

  const retryMedia = useCallback(() => {
    if (activeRoom) setConnectSeq((s) => s + 1);
  }, [activeRoom]);

  const leaveCall = useCallback(
    async (skipServer = false) => {
      const room = activeRoom;
      teardownMedia();
      setActiveRoom(null);
      setStatus("idle");
      setErrorMsg(null);
      if (room && !skipServer) {
        await service.respondToCallRoom(room.id, "leave").catch(() => {});
        await qc.invalidateQueries({ queryKey: ["call-rooms", activeCircleRef.current] });
      }
    },
    [activeRoom, qc, teardownMedia],
  );

  const endCall = useCallback(async () => {
    const room = activeRoom;
    teardownMedia();
    setActiveRoom(null);
    setStatus("idle");
    setErrorMsg(null);
    if (!room) return null;
    try {
      const updated = await service.respondToCallRoom(room.id, "end");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["call-rooms", activeCircleRef.current] }),
        qc.invalidateQueries({ queryKey: ["connection-score", activeCircleRef.current] }),
      ]);
      return updated;
    } catch (err) {
      toast.error("Could not end call", { description: friendlyError(err) });
      return null;
    }
  }, [activeRoom, qc, teardownMedia]);

  const toggleMic = useCallback(async () => {
    const next = !micOn;
    try {
      await lkRoomRef.current?.localParticipant.setMicrophoneEnabled(next);
      setMicOn(next);
    } catch (err) {
      toast.error("Could not toggle microphone", {
        description: err instanceof Error ? err.message : friendlyError(err),
      });
    }
  }, [micOn]);

  const toggleCam = useCallback(async () => {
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
  }, [camOn]);

  const enableAudio = useCallback(async () => {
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
  }, []);

  const value = useMemo<ActiveCallContextValue>(
    () => ({
      activeRoom,
      status,
      errorMsg,
      micOn,
      camOn,
      audioBlocked,
      remoteTiles,
      startCallMedia,
      retryMedia,
      leaveCall,
      endCall,
      toggleMic,
      toggleCam,
      enableAudio,
      localVideoRef,
      remoteContainerRef,
    }),
    [activeRoom, status, errorMsg, micOn, camOn, audioBlocked, remoteTiles, startCallMedia, retryMedia, leaveCall, endCall, toggleMic, toggleCam, enableAudio],
  );

  return (
    <ActiveCallContext.Provider value={value}>
      {/* Persistent hidden remote audio container lives above all routes so navigation never cuts audio */}
      <div ref={remoteAudioRef} className="sr-only" aria-hidden="true" />
      {activeRoom && !pathname.startsWith("/app/connect") ? (
        <div
          role="region"
          aria-label="Ongoing family call"
          className="fixed inset-x-3 bottom-20 z-50 mx-auto flex max-w-md items-center gap-2 rounded-2xl border border-sage-deep/40 bg-card p-3 shadow-lg lg:right-6 lg:bottom-6 lg:left-auto"
        >
          <PhoneCall className="size-5 shrink-0 animate-pulse text-sage-deep" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-ink">{activeRoom.title}</p>
            <p className="text-xs text-muted-foreground">{status === "connected" ? "Call ongoing" : "Connecting…"}</p>
          </div>
          <Button size="sm" variant={micOn ? "outline" : "destructive"} onClick={() => void toggleMic()} aria-label={micOn ? "Mute" : "Unmute"}>
            {micOn ? <Mic className="size-4" /> : <MicOff className="size-4" />}
          </Button>
          <Button asChild size="sm">
            <Link to="/app/connect">Return</Link>
          </Button>
          <Button size="sm" variant="destructive" onClick={() => void endCall()} aria-label="End call">
            <PhoneOff className="size-4" />
          </Button>
        </div>
      ) : null}
      {children}
    </ActiveCallContext.Provider>
  );
}

export function useActiveCall() {
  const ctx = useContext(ActiveCallContext);
  if (!ctx) throw new Error("useActiveCall must be used inside ActiveCallProvider");
  return ctx;
}
