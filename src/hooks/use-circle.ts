import { useQuery } from "@tanstack/react-query";
import { useSession } from "@/features/session/session";
import { circlesQuery } from "@/services/queries";

/** The family circle the person is currently looking at. */
export function useActiveCircle() {
  const session = useSession();
  const circleId = session?.circleId ?? "";
  const circles = useQuery(circlesQuery());
  const circle = circles.data?.find((c) => c.id === circleId) ?? null;
  const canAdmin = circle?.role === "owner" || circle?.role === "admin";
  return { circleId, circle, circles: circles.data ?? [], canAdmin };
}
