import { Link } from "@tanstack/react-router";
import { Check, Circle, CircleDot, SkipForward } from "lucide-react";
import { StatusBadge } from "@/components/feedback/StatusBadge";
import type { ChallengeDay } from "@/types";

const STATUS = {
  completed: { label: "Completed", icon: Check, tone: "positive" },
  skipped: { label: "Skipped", icon: SkipForward, tone: "neutral" },
  today: { label: "Today", icon: CircleDot, tone: "brand" },
  upcoming: { label: "Upcoming", icon: Circle, tone: "neutral" },
} as const;

export function ChallengeTimeline({ days }: { days: ChallengeDay[] }) {
  return (
    <ol className="space-y-3">
      {days.map((d) => {
        const s = STATUS[d.status];
        return (
          <li key={d.day} className="card-surface grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 p-4 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center">
            <span className="tabular flex size-10 items-center justify-center rounded-full bg-secondary font-display font-extrabold text-ink">
              {d.day}
            </span>
            <div className="min-w-0">
              <p className={d.status === "upcoming" ? "text-ink-soft" : "font-semibold text-ink"}>{d.title}</p>
              {d.linkedConversationId ? (
                <Link
                  to="/app/conversations/$id"
                  params={{ id: d.linkedConversationId }}
                  className="text-sm font-semibold text-terracotta-dark underline underline-offset-4"
                >
                  View the conversation
                </Link>
              ) : null}
            </div>
            <StatusBadge tone={s.tone} icon={s.icon} className="col-start-2 justify-self-start sm:col-start-3">
              {s.label}
            </StatusBadge>
          </li>
        );
      })}
    </ol>
  );
}
