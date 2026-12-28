import { cn } from "@/lib/utils";

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={cn("size-8 shrink-0", className)} aria-hidden="true">
      <rect width="64" height="64" rx="16" className="fill-primary" />
      <path
        d="M32 14c-11 0-20 7.6-20 17 0 5 2.6 9.5 6.700 12.6L17 51l8.800-3.800c2 .5 4 .8 6.200.8 11 0 20-7.6 20-17S43 14 32 14z"
        className="fill-primary-foreground"
      />
      <g className="stroke-primary" strokeWidth="3.6" strokeLinecap="round">
        <path d="M24 28v6M32 24v14M40 28v6" />
      </g>
    </svg>
  );
}

export function Logo({ className, tone = "ink" }: { className?: string; tone?: "ink" | "light" }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span
        className={cn(
          "font-display text-xl font-extrabold tracking-tight",
          tone === "light" ? "text-sidebar-foreground" : "text-ink",
        )}
      >
        BaatLoop
      </span>
    </span>
  );
}
