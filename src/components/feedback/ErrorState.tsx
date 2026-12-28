import { CloudOff, RefreshCw, TriangleAlert } from "lucide-react";
import { ApiError, friendlyError } from "@/lib/api/client";
import { Button } from "@/components/ui/button";

/** Distinguishes "can't reach us" from "language service failed" (design.md §9). */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const network = error instanceof ApiError && error.kind === "network";
  const Icon = network ? CloudOff : TriangleAlert;
  return (
    <div role="alert" className="card-surface flex flex-col items-center px-6 py-12 text-center">
      <span className="flex size-14 items-center justify-center rounded-full bg-danger-soft text-destructive">
        <Icon className="size-6" aria-hidden="true" />
      </span>
      <h2 className="mt-4 text-lg font-bold">{network ? "You seem to be offline" : "This didn't load"}</h2>
      <p className="mt-1.5 max-w-sm text-muted-foreground">{friendlyError(error)}</p>
      {onRetry ? (
        <Button variant="outline" className="mt-5" onClick={onRetry}>
          <RefreshCw aria-hidden="true" />
          Try again
        </Button>
      ) : null}
    </div>
  );
}
