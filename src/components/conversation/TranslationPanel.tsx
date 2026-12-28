import { Flag, Languages } from "lucide-react";
import type { ReactNode } from "react";

/** Translated words always sit in their own labelled block — never styled as the original. */
export function TranslationPanel({
  languageLabel,
  text,
  flagged = false,
  onFlag,
  children,
}: {
  languageLabel: string;
  text: string;
  flagged?: boolean;
  onFlag?: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-sage/40 bg-sage-soft p-3.5">
      <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-sage-deep uppercase">
        <Languages className="size-3.5" aria-hidden="true" />
        {languageLabel} translation
      </p>
      <p className="mt-1.5 text-base leading-relaxed text-ink">{text}</p>
      {children}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-ink-soft">AI translation — check the original for nuance.</p>
        {onFlag ? (
          <button
            type="button"
            disabled={flagged}
            onClick={onFlag}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-md px-2 text-xs font-medium text-ink-soft transition-colors hover:bg-card/60 hover:text-ink disabled:cursor-default disabled:opacity-70"
          >
            <Flag className="size-3.5" aria-hidden="true" />
            {flagged ? "Flagged for review" : "Flag translation"}
          </button>
        ) : null}
      </div>
    </div>
  );
}
