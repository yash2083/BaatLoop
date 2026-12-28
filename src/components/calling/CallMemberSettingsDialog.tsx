import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { friendlyError } from "@/lib/api/client";
import { service } from "@/services";
import type { FamilyMember } from "@/types";

export function CallMemberSettingsDialog({
  circleId,
  member,
  open,
  onOpenChange,
}: {
  circleId: string;
  member: FamilyMember | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const cs = member?.callSettings;
  const [phone, setPhone] = useState("");
  const [timezone, setTimezone] = useState(cs?.timezone ?? "Asia/Kolkata");
  const [start, setStart] = useState(cs?.callingHoursStart ?? "09:00");
  const [end, setEnd] = useState(cs?.callingHoursEnd ?? "20:00");
  const [dnc, setDnc] = useState(Boolean(cs?.doNotCall));
  const [retention, setRetention] = useState(Boolean(cs?.allowTranscriptRetention));

  const save = useMutation({
    mutationFn: () => {
      const targetId = member?.memberRecordId ?? member?.id ?? "";
      return service.updateMemberCallSettings(targetId, {
        ...(phone.trim() ? { phone: phone.trim() } : {}),
        timezone: timezone.trim() || "Asia/Kolkata",
        callingHoursStart: start,
        callingHoursEnd: end,
        doNotCall: dnc,
        allowTranscriptRetention: retention,
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["members", circleId] });
      toast.success("Calling settings saved");
      setPhone("");
      onOpenChange(false);
    },
    onError: (err) => toast.error("Couldn't save calling settings", { description: friendlyError(err) }),
  });

  if (!member) return null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Calling settings — {member.displayName}</DialogTitle>
          <DialogDescription>
            Phone numbers are stored server-side and always masked in the app. Calls respect local calling hours and Do
            Not Call preferences.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4 pt-2" onSubmit={submit}>
          <div>
            <Label htmlFor="call-member-phone">
              Phone number (E.164){cs?.phoneMasked ? ` · current: ${cs.phoneMasked}` : ""}
            </Label>
            <Input
              id="call-member-phone"
              type="tel"
              inputMode="tel"
              placeholder={cs?.phoneMasked ? "Enter new number to replace" : "+91 98765 43210"}
              className="mt-1.5"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="call-member-tz">Local timezone</Label>
            <Input
              id="call-member-tz"
              className="mt-1.5"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              placeholder="Asia/Kolkata"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="call-hours-start">Allowed from</Label>
              <Input id="call-hours-start" type="time" className="mt-1.5" value={start} onChange={(e) => setStart(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="call-hours-end">Until</Label>
              <Input id="call-hours-end" type="time" className="mt-1.5" value={end} onChange={(e) => setEnd(e.target.value)} />
            </div>
          </div>
          <div className="grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-center gap-4 rounded-xl bg-surface-warm p-3">
            <div>
              <Label htmlFor="call-dnc" className="text-[15px]">
                Do Not Call
              </Label>
              <p className="text-xs text-muted-foreground">Immediately blocks all outbound AI calls to this member.</p>
            </div>
            <Switch id="call-dnc" checked={dnc} onCheckedChange={setDnc} />
          </div>
          <div className="grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-center gap-4 rounded-xl bg-surface-warm p-3">
            <div>
              <Label htmlFor="call-retention" className="text-[15px]">
                Allow transcript retention
              </Label>
              <p className="text-xs text-muted-foreground">
                Off by default. When enabled, transcripts can be saved and deleted anytime.
              </p>
            </div>
            <Switch id="call-retention" checked={retention} onCheckedChange={setRetention} />
          </div>
          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              Save settings
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
