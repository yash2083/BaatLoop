import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { RouteError, RouteNotFound } from "@/components/feedback/RouteStates";
import { AppShell } from "@/components/layout/AppShell";
import { getSession } from "@/features/session/session";
import { circlesQuery } from "@/services/queries";

/**
 * Signed-in area. Rendered in the browser only because the demo session lives there;
 * the redirect below is a UI guard — the backend must check access on every request.
 */
export const Route = createFileRoute("/app")({
  ssr: false,
  beforeLoad: () => {
    const session = getSession();
    if (!session) throw redirect({ to: "/auth", search: { mode: "login" } });
    if (!session.onboarded) throw redirect({ to: "/onboarding" });
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(circlesQuery()),
  head: () => ({ meta: [{ name: "robots", content: "noindex" }] }),
  component: AppLayout,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

function AppLayout() {
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}

