import { useRouter } from "@tanstack/react-router";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { updateSession } from "@/features/session/session";
import { useActiveCircle } from "@/hooks/use-circle";
import { cn } from "@/lib/utils";

export function CircleSwitcher({ className }: { className?: string }) {
  const { circleId, circles } = useActiveCircle();
  const router = useRouter();
  if (circles.length === 0) return null;
  return (
    <Select
      value={circleId}
      onValueChange={(value) => {
        updateSession({ circleId: value });
        void router.invalidate();
      }}
    >
      <SelectTrigger aria-label="Family circle" className={cn("min-w-0 font-semibold", className)}>
        <SelectValue placeholder="Choose a circle" />
      </SelectTrigger>
      <SelectContent>
        {circles.map((c) => (
          <SelectItem key={c.id} value={c.id}>
            {c.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
