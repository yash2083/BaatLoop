import { FlaskConical } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { DEMO_MODE } from "@/services";

/** Small, non-intrusive reminder that everything shown is sample data. */
export function DemoBadge() {
  if (!DEMO_MODE) return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          className="inline-flex items-center gap-1.5 rounded-full border border-ochre bg-ochre-soft px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-ink"
        >
          <FlaskConical className="size-3.5" aria-hidden="true" />
          Demo data
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-60">
        You're seeing a fictional sample family. Nothing is saved or sent anywhere.
      </TooltipContent>
    </Tooltip>
  );
}
