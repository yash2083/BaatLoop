import { Check, Circle, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { MessageProcessingStatus } from "@/types";

const STEPS: { status: MessageProcessingStatus; label: string }[] = [
  { status: "queued", label: "Waiting to start" },
  { status: "transcribing", label: "Transcribing" },
  { status: "translating", label: "Translating" },
  { status: "generating_audio", label: "Creating audio" },
];

export function ProcessingStatus({ status }: { status: MessageProcessingStatus }) {
  const current = STEPS.findIndex((s) => s.status === status);
  const active = STEPS[current];
  return (
    <div className="rounded-xl bg-info-soft p-3.5" role="status" aria-live="polite">
      <p className="text-sm font-semibold text-ink">
        Preparing your message… <span className="font-normal">{active ? active.label : ""}</span>
      </p>
      <ol className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5">
        {STEPS.slice(1).map((step, i) => {
          const index = i + 1;
          const done = index < current;
          const now = index === current;
          return (
            <li
              key={step.status}
              className={cn("flex items-center gap-1.5 text-xs", now ? "font-semibold text-ink" : "text-ink-soft")}
            >
              {done ? (
                <Check className="size-3.5 text-sage-deep" aria-hidden="true" />
              ) : now ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Circle className="size-3.5 opacity-50" aria-hidden="true" />
              )}
              {step.label}
              <span className="sr-only">{done ? " — done" : now ? " — in progress" : " — not started"}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
