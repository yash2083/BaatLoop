import { ChevronDown, FileText } from "lucide-react";
import { useState } from "react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

export function TranscriptDisclosure({ transcript, languageName }: { transcript: string; languageName: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="-ml-2 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 text-sm font-semibold text-ink hover:bg-secondary">
        <FileText className="size-4" aria-hidden="true" />
        {open ? "Hide transcript" : "View transcript"}
        <ChevronDown className={cn("size-4 transition-transform duration-200", open && "rotate-180")} aria-hidden="true" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="mt-1 rounded-xl border border-border bg-surface-warm p-3.5">
          <p className="text-xs font-semibold tracking-wide text-ink-soft uppercase">
            Transcript · {languageName} (original words)
          </p>
          <p className="mt-1.5 text-base leading-relaxed text-ink">
            {transcript}
          </p>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
