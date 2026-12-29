import { Pause, Play } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Only one player may play at a time, and nothing ever starts on its own. */
let stopCurrent: (() => void) | null = null;

function bars(seed: string, count: number): number[] {
  let h = 7;
  for (let i = 0; i < seed.length; i += 1) h = (h * 31 + seed.charCodeAt(i)) % 104729;
  return Array.from({ length: count }, (_, i) => {
    h = (h * 1103515245 + 12345 + i) % 2147483648;
    return 0.25 + ((h % 1000) / 1000) * 0.75;
  });
}

function stableMediaKey(url: string): string {
  // Ignore rotating signed URL query tokens so background polling never interrupts playback.
  if (url.startsWith("demo:") || url.startsWith("blob:")) return url;
  const qIdx = url.indexOf("?");
  if (qIdx >= 0) return url.slice(0, qIdx);
  const signedIdx = url.indexOf("/media/signed/");
  return signedIdx >= 0 ? url.slice(0, signedIdx + 14) : url;
}

export function AudioPlayer({
  src,
  durationSec,
  label,
  seed,
  speed = 1,
  tone = "brand",
  onExpired,
}: {
  /** A real audio URL, or a "demo:" marker for a silent sample in demo mode. */
  src: string;
  durationSec: number;
  /** Describes what is being played, e.g. "Original audio in Kannada from Meera". */
  label: string;
  seed: string;
  speed?: number;
  tone?: "brand" | "sage";
  onExpired?: () => void;
}) {
  const isSample = src.startsWith("demo:");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const refreshedRef = useRef(false);
  const total = Math.max(1, durationSec);
  const shape = useMemo(() => bars(seed, 40), [seed]);
  const mediaKey = stableMediaKey(src);

  useEffect(() => {
    setPlaying(false);
    setPosition(0);
    setLoadFailed(false);
    refreshedRef.current = false;
  }, [mediaKey]);

  // Silent sample: advance a clock so the controls behave like the real thing.
  useEffect(() => {
    if (!playing || !isSample) return;
    const timer = window.setInterval(() => {
      setPosition((p) => {
        const next = p + 0.1 * speed;
        if (next >= total) {
          setPlaying(false);
          return 0;
        }
        return next;
      });
    }, 100);
    return () => window.clearInterval(timer);
  }, [playing, isSample, total, speed]);

  useEffect(() => {
    const audio = audioRef.current;
    if (audio) audio.playbackRate = speed;
  }, [speed, mediaKey]);

  useEffect(
    () => () => {
      audioRef.current?.pause();
    },
    [],
  );

  const pause = () => {
    setPlaying(false);
    audioRef.current?.pause();
  };

  const toggle = () => {
    if (playing) {
      pause();
      return;
    }
    stopCurrent?.();
    stopCurrent = pause;
    setPlaying(true);
    setLoadFailed(false);
    if (!isSample) {
      void audioRef.current?.play().catch(() => {
        setPlaying(false);
        if (!refreshedRef.current && onExpired) {
          refreshedRef.current = true;
          onExpired();
        }
      });
    }
  };

  const seek = (value: number) => {
    setPosition(value);
    if (!isSample && audioRef.current) audioRef.current.currentTime = value;
  };

  const fraction = Math.min(1, position / total);

  return (
    <div className="flex items-center gap-3">
      {!isSample ? (
        <audio
          ref={audioRef}
          src={src}
          preload="metadata"
          onTimeUpdate={(e) => setPosition(e.currentTarget.currentTime)}
          onError={() => {
            setPlaying(false);
            if (!refreshedRef.current && onExpired) {
              refreshedRef.current = true;
              onExpired();
            } else {
              setLoadFailed(true);
            }
          }}
          onEnded={() => {
            setPlaying(false);
            setPosition(0);
          }}
        />
      ) : null}
      <button
        type="button"
        onClick={toggle}
        aria-label={`${playing ? "Pause" : "Play"}: ${label}`}
        className={cn(
          "flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-full text-primary-foreground transition-colors duration-150",
          tone === "brand" ? "bg-primary hover:bg-terracotta-dark" : "bg-sage-deep hover:bg-ink",
        )}
      >
        {playing ? (
          <Pause className="size-5" aria-hidden="true" />
        ) : (
          <Play className="size-5 translate-x-px" aria-hidden="true" />
        )}
      </button>
      <div className="min-w-0 flex-1">
        <div className="relative flex h-10 items-center gap-[2px] rounded-md has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring">
          {shape.map((height, i) => (
            <span
              key={i}
              aria-hidden="true"
              className={cn(
                "min-w-0 flex-1 rounded-full transition-colors duration-150",
                i / shape.length < fraction
                  ? tone === "brand"
                    ? "bg-primary"
                    : "bg-sage-deep"
                  : "bg-ink/20",
              )}
              style={{ height: `${Math.round(height * 100)}%` }}
            />
          ))}
          <input
            id={`seek-${seed}`}
            name={`seek-${seed}`}
            type="range"
            min={0}
            max={total}
            step={0.1}
            value={position}
            onChange={(e) => seek(Number(e.target.value))}
            aria-label={`Seek: ${label}`}
            aria-valuetext={`${formatDuration(position)} of ${formatDuration(total)}`}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
          />
        </div>
        <div className="mt-0.5 flex items-center justify-between gap-2 text-xs text-meta">
          <span className="tabular">
            {formatDuration(position)} / {formatDuration(total)}
          </span>
          {isSample ? <span>Sample audio · silent in demo</span> : loadFailed ? <span className="text-destructive">Audio link expired — refresh to retry</span> : null}
        </div>
      </div>
    </div>
  );
}
