import { useCallback, useEffect, useRef, useState } from "react";

export type RecorderPhase = "idle" | "requesting" | "recording" | "preview" | "denied" | "unsupported";

export interface Recording {
  blob: Blob;
  url: string;
  durationSec: number;
}

const LEVEL_COUNT = 28;
const MAX_SECONDS = 180;

/** Real microphone recording. Temporary recording state lives here, not in server state. */
export function useVoiceRecorder() {
  const [phase, setPhase] = useState<RecorderPhase>("idle");
  const [seconds, setSeconds] = useState(0);
  const [levels, setLevels] = useState<number[]>(() => Array.from({ length: LEVEL_COUNT }, () => 0));
  const [recording, setRecording] = useState<Recording | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const frameRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);
  const discardRef = useRef(false);
  const mountedRef = useRef(true);

  const cleanup = useCallback(() => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    frameRef.current = null;
    timerRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    void contextRef.current?.close().catch(() => undefined);
    contextRef.current = null;
  }, []);

  const stop = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  }, []);

  const start = useCallback(async () => {
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setPhase("unsupported");
      return;
    }
    setPhase("requesting");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      if (mountedRef.current) setPhase("denied");
      return;
    }
    // If the dialog closed while waiting for mic permission, stop the stream immediately.
    if (!mountedRef.current) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    streamRef.current = stream;
    discardRef.current = false;
    const chunks: Blob[] = [];
    const recorder = new MediaRecorder(stream);
    recorderRef.current = recorder;
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.onstop = () => {
      const durationSec = Math.min(MAX_SECONDS, Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000)));
      cleanup();
      if (discardRef.current || !mountedRef.current) {
        if (mountedRef.current) setPhase("idle");
        return;
      }
      const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
      setRecording({ blob, url: URL.createObjectURL(blob), durationSec });
      setPhase("preview");
    };

    // Live level meter driven by actual microphone data.
    const context = new AudioContext();
    contextRef.current = context;
    const analyser = context.createAnalyser();
    analyser.fftSize = 256;
    context.createMediaStreamSource(stream).connect(analyser);
    const data = new Uint8Array(analyser.fftSize);
    let last = 0;
    const draw = (now: number) => {
      frameRef.current = requestAnimationFrame(draw);
      if (now - last < 90) return;
      last = now;
      analyser.getByteTimeDomainData(data);
      let peak = 0;
      for (const v of data) peak = Math.max(peak, Math.abs(v - 128) / 128);
      setLevels((prev) => [...prev.slice(1), Math.min(1, peak * 1.8)]);
    };
    frameRef.current = requestAnimationFrame(draw);

    startedAtRef.current = Date.now();
    setSeconds(0);
    setLevels(Array.from({ length: LEVEL_COUNT }, () => 0));
    timerRef.current = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedAtRef.current) / 1000);
      setSeconds(elapsed);
      if (elapsed >= MAX_SECONDS) stop();
    }, 250);
    recorder.start();
    setPhase("recording");
  }, [cleanup, stop]);

  const discard = useCallback(() => {
    discardRef.current = true;
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    setRecording((current) => {
      if (current) URL.revokeObjectURL(current.url);
      return null;
    });
    setSeconds(0);
    setPhase("idle");
  }, []);

  /** After a successful send: forget the take without revoking the audio the thread now plays. */
  const release = useCallback(() => {
    setRecording(null);
    setSeconds(0);
    setPhase("idle");
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      discardRef.current = true;
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== "inactive") recorder.stop();
      cleanup();
    };
  }, [cleanup]);

  return { phase, seconds, levels, recording, start, stop, discard, release, maxSeconds: MAX_SECONDS };
}
