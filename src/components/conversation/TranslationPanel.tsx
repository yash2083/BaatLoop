import { Languages } from "lucide-react";
import type { ReactNode } from "react";

/** Translated words always sit in their own labelled block — never styled as the original. */
export function TranslationPanel({
  languageLabel,
  text,
  children,
}: {
  languageLabel: string;
  text: string;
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
      <p className="mt-2 text-xs text-ink-soft">AI translation — check the original for nuance.</p>
    </div>
  );
}
