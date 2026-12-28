import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DEMO_MODE } from "@/services";

/** Suggestions only ever fill the text box — the person edits and sends them. */
export function ReplySuggestionPanel({
  loading,
  error,
  suggestions,
  onPick,
  onClose,
}: {
  loading: boolean;
  error: boolean;
  suggestions: string[];
  onPick: (text: string) => void;
  onClose: () => void;
}) {
  return (
    <div className="mb-2 rounded-xl border border-border bg-surface-warm p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-ink">Suggested replies — tap one to edit before sending</p>
        <Button variant="ghost" size="icon" className="-my-2 -mr-2" aria-label="Close suggestions" onClick={onClose}>
          <X aria-hidden="true" />
        </Button>
      </div>
      {loading ? (
        <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Thinking of a few ideas…
        </p>
      ) : null}
      {error ? (
        <p className="mt-2 text-sm text-ink" role="alert">
          We couldn't suggest a reply right now. You can still write your own.
        </p>
      ) : null}
      {!loading && !error ? (
        <ul className="mt-2 flex flex-col gap-2">
          {suggestions.map((s) => (
            <li key={s}>
              <button
                type="button"
                onClick={() => onPick(s)}
                className="min-h-11 w-full cursor-pointer rounded-lg border border-border bg-card px-3 py-2 text-left text-[15px] text-ink transition-colors duration-150 hover:border-terracotta/60"
              >
                {s}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="mt-2 text-xs text-ink-soft">
        {DEMO_MODE
          ? "AI suggestions (sample in demo). Nothing is sent until you press Send."
          : "AI-generated suggestions. Nothing is sent until you press Send."}
      </p>
    </div>
  );
}
