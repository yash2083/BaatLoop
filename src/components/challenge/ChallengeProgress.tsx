import { Check, SkipForward } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ChallengeDay } from "@/types";

const LABEL = { completed: "done", skipped: "skipped", today: "today", upcoming: "upcoming" } as const;

export function ChallengeProgress({ days, compact = false }: { days: ChallengeDay[]; compact?: boolean }) {
  const done = days.filter((d) => d.status === "completed").length;
  return (
    <div>
      <ol className="flex items-center justify-between gap-1" aria-label={`${done} of ${days.length} days completed`}>
        {days.map((d) => (
          <li key={d.day} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
            <span
              className={cn(
                "tabular flex items-center justify-center rounded-full border-2 font-bold",
                compact ? "size-8 text-xs" : "size-9 text-sm sm:size-11",
                d.status === "completed" && "border-sage-deep bg-sage-deep text-primary-foreground",
                d.status === "skipped" && "border-dashed border-ink-soft bg-secondary text-ink-soft",
                d.status === "today" && "border-primary bg-terracotta-soft text-terracotta-dark",
                d.status === "upcoming" && "border-border bg-card text-ink-soft",
              )}
            >
              {d.status === "completed" ? (
                <Check className="size-4" aria-hidden="true" />
              ) : d.status === "skipped" ? (
                <SkipForward className="size-4" aria-hidden="true" />
              ) : (
                d.day
              )}
              <span className="sr-only">
                Day {d.day}: {LABEL[d.status]}
              </span>
            </span>
            {!compact ? (
              <span className={cn("text-[11px] font-semibold", d.status === "today" ? "text-terracotta-dark" : "text-meta")} aria-hidden="true">
                {d.status === "today" ? "Today" : `Day ${d.day}`}
              </span>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  );
}
