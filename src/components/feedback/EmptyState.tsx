import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("card-surface flex flex-col items-center px-6 py-12 text-center", className)}>
      <span className="flex size-14 items-center justify-center rounded-full bg-terracotta-soft text-terracotta-dark">
        <Icon className="size-6" aria-hidden="true" />
      </span>
      <h2 className="mt-4 max-w-sm text-lg font-bold text-balance">{title}</h2>
      {description ? <p className="mt-1.5 max-w-sm text-muted-foreground text-pretty">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
