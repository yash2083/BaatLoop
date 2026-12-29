import { createFileRoute, Outlet, redirect, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { RouteError, RouteNotFound } from "@/components/feedback/RouteStates";
import { AppShell } from "@/components/layout/AppShell";
import { getSession, updateSession, useSession } from "@/features/session/session";
import { circlesQuery } from "@/services/queries";

/**
 * Signed-in area. Rendered in the browser only because the session lives there;
 * the redirect below is a UI guard — the backend must check access on every request.
 */
export const Route = createFileRoute("/app")({
  ssr: false,
  beforeLoad: ({ location }) => {
    const session = getSession();
    if (!session) {
      throw redirect({
        to: "/auth",
        search: { mode: "login", redirect_to: `${location.pathname}${location.searchStr ?? ""}` },
      });
    }
    if (!session.onboarded) throw redirect({ to: "/onboarding" });
  },
  loader: async ({ context, location }) => {
    if (!getSession()) {
      throw redirect({
        to: "/auth",
        search: { mode: "login", redirect_to: `${location.pathname}${location.searchStr ?? ""}` },
      });
    }
    const circles = await context.queryClient.ensureQueryData(circlesQuery());
    const session = getSession();
    if (circles.length === 0) {
      updateSession({ onboarded: false, circleId: "" });
      throw redirect({ to: "/onboarding" });
    }
    if (session && !circles.some((c) => c.id === session.circleId)) {
      updateSession({ circleId: circles[0]!.id });
    }
    return circles;
  },
  head: () => ({ meta: [{ name: "robots", content: "noindex" }] }),
  component: AppLayout,
  errorComponent: RouteError,
  notFoundComponent: AppNotFoundGuard,
});

function AppNotFoundGuard() {
  const session = useSession();
  const navigate = useNavigate();
  useEffect(() => {
    if (!session) void navigate({ to: "/auth", search: { mode: "login" }, replace: true });
  }, [session, navigate]);
  if (!session) return null;
  return <RouteNotFound />;
}

function AppLayout() {
  const session = useSession();
  const navigate = useNavigate();
  useEffect(() => {
    if (!session) void navigate({ to: "/auth", search: { mode: "login" }, replace: true });
  }, [session, navigate]);
  if (!session) return null;
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}

