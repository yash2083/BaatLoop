import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { Loader2, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { updateSession } from "@/features/session/session";
import { useActiveCircle } from "@/hooks/use-circle";
import { friendlyError } from "@/lib/api/client";
import { cn } from "@/lib/utils";
import { service } from "@/services";

const CREATE_VALUE = "__create_circle__";

export function CircleSwitcher({ className }: { className?: string }) {
  const { circleId, circles } = useActiveCircle();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");

  const createCircle = useMutation({
    mutationFn: () => service.createCircle(name.trim()),
    onSuccess: async (circle) => {
      await queryClient.invalidateQueries({ queryKey: ["circles"] });
      updateSession({ circleId: circle.id });
      setName("");
      setCreateOpen(false);
      toast.success(`${circle.name} created`);
      void router.invalidate();
    },
    onError: (err) => toast.error("Could not create circle", { description: friendlyError(err) }),
  });

  if (circles.length === 0) return null;
  return (
    <>
      <Select
        value={circleId}
        onValueChange={(value) => {
          if (value === CREATE_VALUE) {
            setCreateOpen(true);
            return;
          }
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
          <SelectSeparator />
          <SelectItem value={CREATE_VALUE}>
            <span className="inline-flex items-center gap-1.5 font-semibold text-terracotta-dark">
              <Plus className="size-3.5" aria-hidden="true" />
              Create new circle
            </span>
          </SelectItem>
        </SelectContent>
      </Select>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <form
            className="space-y-4"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (name.trim().length >= 2) createCircle.mutate();
            }}
          >
            <DialogHeader>
              <DialogTitle>Create a family circle</DialogTitle>
              <DialogDescription>Keep separate family groups organized with their own conversations and memories.</DialogDescription>
            </DialogHeader>
            <div>
              <Label htmlFor="new-circle-name">Circle name</Label>
              <Input
                id="new-circle-name"
                className="mt-1.5"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Maternal Grandparents"
              />
            </div>
            <DialogFooter>
              <Button type="submit" disabled={name.trim().length < 2 || createCircle.isPending}>
                {createCircle.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                Create circle
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
