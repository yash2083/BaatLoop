import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const TONES = {
  neutral: "bg-secondary text-ink",
  positive: "bg-sage-soft text-sage-deep",
  info: "bg-info-soft text-ink",
  warning: "bg-ochre-soft text-ink",
  danger: "bg-danger-soft text-destructive",
  brand: "bg-terracotta-soft text-terracotta-dark",
} as const;

/** Status is always icon/text plus colour, never colour alone. */
export function StatusBadge({
  tone = "neutral",
  icon: Icon,
  children,
  className,
}: {
  tone?: keyof typeof TONES;
  icon?: LucideIcon;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap",
        TONES[tone],
        className,
      )}
    >
      {Icon ? <Icon className="size-3.5 shrink-0" aria-hidden="true" /> : null}
      {children}
    </span>
  );
}
