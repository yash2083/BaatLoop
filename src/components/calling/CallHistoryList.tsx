import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Bot, ChevronRight, Phone, PhoneForwarded } from "lucide-react";
import { StatusBadge } from "@/components/feedback/StatusBadge";
import { formatWhen } from "@/lib/format";
import { languageName } from "@/lib/languages";
import { voiceCallsQuery } from "@/services/queries";
import { MODE_META, STATUS_META, TRANSFER_META, formatCallDuration } from "./call-labels";

export function CallHistoryList({ circleId }: { circleId: string }) {
  const calls = useQuery(voiceCallsQuery(circleId));
  const list = calls.data ?? [];

  return (
    <section className="mt-8" aria-labelledby="call-history-title">
      <h2 id="call-history-title" className="mb-3 text-xl font-bold text-ink">
        Recent calls
      </h2>
      {list.length === 0 ? (
        <p className="rounded-xl bg-surface-warm p-4 text-sm text-ink-soft">
          No AI Family Connect calls yet. Tap <strong>Call Now</strong> on a family member to place your first call.
        </p>
      ) : (
        <ul className="space-y-3">
          {list.map((c) => {
            const st = STATUS_META[c.status];
            const tx = TRANSFER_META[c.transferStatus];
            const ModeIcon = c.callMode === "connect_me" ? PhoneForwarded : Bot;
            return (
              <li key={c.id}>
                <Link
                  to="/app/calls/$callId"
                  params={{ callId: c.id }}
                  className="card-surface flex items-center gap-3 p-4 transition-colors hover:border-terracotta/50"
                >
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-surface-warm text-ink">
                    <Phone className="size-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-bold text-ink">{c.recipientName}</span>
                      <StatusBadge tone={st.tone}>{st.label}</StatusBadge>
                      <StatusBadge tone={c.callMode === "connect_me" ? "brand" : "info"} icon={ModeIcon}>
                        {MODE_META[c.callMode].short}
                      </StatusBadge>
                    </div>
                    <p className="mt-1 text-xs text-meta">
                      {languageName(c.preferredLanguage)} · {c.callPurpose} · {formatCallDuration(c.durationSeconds)} ·{" "}
                      {formatWhen(c.initiatedAt)}
                    </p>
                    {c.callMode === "connect_me" ? (
                      <p className="mt-0.5 text-xs text-ink-soft">{tx.label}</p>
                    ) : null}
                  </div>
                  <ChevronRight className="size-5 shrink-0 text-meta" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
