import { Link, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { SearchX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "./EmptyState";
import { ErrorState } from "./ErrorState";
import { PageSkeleton } from "./SkeletonCard";

export function RouteError({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <ErrorState
      error={error}
      onRetry={() => {
        void router.invalidate();
        reset();
      }}
    />
  );
}

export function RoutePending() {
  return <PageSkeleton />;
}

export function RouteNotFound() {
  return (
    <EmptyState
      icon={SearchX}
      title="We couldn't find that"
      description="It may have been removed, or the link is incomplete."
      action={
        <Button asChild>
          <Link to="/app/home">Back to home</Link>
        </Button>
      }
    />
  );
}
