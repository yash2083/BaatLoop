import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Bot, Loader2, PhoneCall, PhoneForwarded, ShieldAlert } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { FamilyAvatar } from "@/components/family/FamilyAvatar";
import { LanguageSelect } from "@/components/feedback/LanguageSelect";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { friendlyError } from "@/lib/api/client";
import { cn } from "@/lib/utils";
import { service } from "@/services";
import { callerPhoneQuery, conversationsQuery, voiceCallCapabilitiesQuery } from "@/services/queries";
import type { CallMode, FamilyMember, LanguageCode } from "@/types";
import { CALL_PURPOSES } from "./call-labels";

export function CallConfigDialog({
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
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const caps = useQuery(voiceCallCapabilitiesQuery());
  const callerPhone = useQuery(callerPhoneQuery());
  const convs = useQuery(conversationsQuery(circleId));

  const transferSupported = Boolean(caps.data?.transferSupported);
  const [mode, setMode] = useState<CallMode>(transferSupported ? "connect_me" : "ai_checkin");
  const [modeTouched, setModeTouched] = useState(false);
  const [language, setLanguage] = useState<LanguageCode>(member?.preferredLanguage ?? "hi-IN");
  const [purpose, setPurpose] = useState<string>(CALL_PURPOSES[0]);
  const [context, setContext] = useState("");
  const [conversationId, setConversationId] = useState<string>("");
  const [confirmAuthorized, setConfirmAuthorized] = useState(false);
  const [confirmTransferPhone, setConfirmTransferPhone] = useState(false);
  const [allowRetention, setAllowRetention] = useState(false);

  useEffect(() => {
    if (!open || !member) return;
    setLanguage(member.preferredLanguage);
    setMode(caps.data?.transferSupported ? "connect_me" : "ai_checkin");
    setModeTouched(false);
    setPurpose(CALL_PURPOSES[0]);
    setContext("");
    setConfirmAuthorized(false);
    setConfirmTransferPhone(false);
    setAllowRetention(Boolean(member.callSettings?.allowTranscriptRetention));
    // Reset only when opening for a member, never when background queries resolve.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, member?.id]);

  useEffect(() => {
    if (open && !conversationId && convs.data?.[0]?.id) {
      setConversationId(convs.data[0].id);
    }
  }, [open, conversationId, convs.data]);

  useEffect(() => {
    if (!open || !caps.data) return;
    if (!caps.data.transferSupported && mode === "connect_me") {
      setMode("ai_checkin");
    } else if (!modeTouched && caps.data.transferSupported && mode !== "connect_me") {
      setMode("connect_me");
    }
  }, [open, caps.data, mode, modeTouched]);

  const startCall = useMutation({
    mutationFn: () =>
      service.initiateVoiceCall({
        familyMemberId: member?.memberRecordId ?? member?.id ?? "",
        callMode: mode,
        preferredLanguage: language,
        callPurpose: purpose,
        ...(context.trim() ? { initialContext: context.trim() } : {}),
        conversationId: conversationId || null,
        confirmAuthorized,
        confirmTransferPhone: mode === "connect_me" ? confirmTransferPhone : false,
        allowTranscriptRetention: allowRetention,
      }),
    onSuccess: async (call) => {
      await queryClient.invalidateQueries({ queryKey: ["voice-calls", circleId] });
      onOpenChange(false);
      void navigate({ to: "/app/calls/$callId", params: { callId: call.id } });
    },
    onError: (err) => toast.error("Could not start call", { description: friendlyError(err) }),
  });

  if (!member) return null;

  const cs = member.callSettings;
  const callerVerified = Boolean(callerPhone.data?.verified);
  const liveReady = Boolean(caps.data?.liveCallsEnabled && caps.data?.configured);
  const canSubmit =
    !startCall.isPending &&
    Boolean(cs?.hasPhone) &&
    !cs?.doNotCall &&
    confirmAuthorized &&
    (mode === "ai_checkin" || (transferSupported && callerVerified && confirmTransferPhone));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    startCall.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3">
            <FamilyAvatar name={member.displayName} src={member.avatarUrl} />
            <span className="min-w-0 truncate">Call {member.displayName}</span>
          </DialogTitle>
          <DialogDescription>
            {cs?.phoneMasked ? `Registered phone: ${cs.phoneMasked}` : "No phone number saved yet"} ·{" "}
            {cs?.timezone ?? "Asia/Kolkata"} ({cs?.callingHoursStart ?? "09:00"}–{cs?.callingHoursEnd ?? "20:00"})
          </DialogDescription>
        </DialogHeader>

        <form className="space-y-4 pt-1" onSubmit={submit}>
          <div className="rounded-xl border border-info/40 bg-info/10 p-3 text-sm text-ink">
            Your family member will receive an actual phone call from BaatLoop's AI assistant. If they agree, you will
            receive a call to connect with them.
          </div>

          {!liveReady ? (
            <div className="flex items-start gap-2 rounded-xl border border-ochre/60 bg-ochre-soft p-3 text-sm text-ink" role="note">
              <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">Live calling is not enabled on this server yet.</p>
                <p className="mt-0.5">
                  Configure Sarvam Voice Agents (Samvaad) credentials and set <code>ENABLE_LIVE_CALLS=true</code> in{" "}
                  <code>backend/.env</code>. See <code>docs/sarvam-voice-agent-setup.md</code>.
                </p>
              </div>
            </div>
          ) : null}

          {!cs?.hasPhone ? (
            <p className="rounded-xl bg-danger-soft p-3 text-sm font-medium text-ink" role="alert">
              Add a valid E.164 phone number in {member.displayName}'s calling settings before placing a call.
            </p>
          ) : null}

          {cs?.doNotCall ? (
            <p className="rounded-xl bg-danger-soft p-3 text-sm font-medium text-ink" role="alert">
              Do Not Call is enabled for {member.displayName}. Outbound calls are blocked.
            </p>
          ) : null}

          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold text-ink">Calling mode</legend>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                disabled={!transferSupported}
                aria-pressed={mode === "connect_me"}
                onClick={() => {
                  setModeTouched(true);
                  setMode("connect_me");
                }}
                className={cn(
                  "flex min-h-24 cursor-pointer flex-col items-start rounded-xl border p-3.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                  mode === "connect_me" ? "border-terracotta bg-terracotta-soft/60" : "border-border bg-card hover:bg-surface-warm",
                )}
              >
                <span className="flex items-center gap-2 font-bold text-ink">
                  <PhoneForwarded className="size-4 text-terracotta-dark" aria-hidden="true" />
                  Connect Me
                </span>
                <span className="mt-1 text-xs leading-snug text-ink-soft">
                  AI introduces itself, asks if it's a good time, then transfers the live call to your verified phone.
                </span>
              </button>

              <button
                type="button"
                aria-pressed={mode === "ai_checkin"}
                onClick={() => {
                  setModeTouched(true);
                  setMode("ai_checkin");
                }}
                className={cn(
                  "flex min-h-24 cursor-pointer flex-col items-start rounded-xl border p-3.5 text-left transition-colors",
                  mode === "ai_checkin" ? "border-sage bg-sage-soft" : "border-border bg-card hover:bg-surface-warm",
                )}
              >
                <span className="flex items-center gap-2 font-bold text-ink">
                  <Bot className="size-4 text-sage-deep" aria-hidden="true" />
                  AI Family Check-in
                </span>
                <span className="mt-1 text-xs leading-snug text-ink-soft">
                  Short friendly AI check-in with an optional summary posted to your family conversation.
                </span>
              </button>
            </div>
            {!transferSupported && caps.data?.transferBlockReason ? (
              <p className="text-xs text-muted-foreground">Connect Me unavailable: {caps.data.transferBlockReason}</p>
            ) : null}
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="call-lang">Preferred language</Label>
              <div className="mt-1.5">
                <LanguageSelect id="call-lang" value={language} onChange={setLanguage} />
              </div>
            </div>
            <div>
              <Label htmlFor="call-purpose">Call purpose</Label>
              <Select value={purpose} onValueChange={setPurpose}>
                <SelectTrigger id="call-purpose" className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CALL_PURPOSES.map((p) => (
                    <SelectItem key={p} value={p}>
                      {p}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div>
            <Label htmlFor="call-context">Optional short context for the assistant</Label>
            <Textarea
              id="call-context"
              rows={2}
              maxLength={400}
              className="mt-1.5"
              placeholder="e.g. Calling to share Sunday dinner plans and wish a good morning."
              value={context}
              onChange={(e) => setContext(e.target.value)}
            />
          </div>

          {mode === "ai_checkin" && convs.data && convs.data.length > 0 ? (
            <div>
              <Label htmlFor="call-conv">Post check-in summary to conversation</Label>
              <Select value={conversationId} onValueChange={setConversationId}>
                <SelectTrigger id="call-conv" className="mt-1.5">
                  <SelectValue placeholder="Choose a conversation" />
                </SelectTrigger>
                <SelectContent>
                  {convs.data.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          <div className="space-y-3 rounded-xl bg-surface-warm p-3.5 text-sm">
            <div className="flex items-start gap-3">
              <Checkbox
                id="call-confirm-auth"
                className="mt-0.5 size-5"
                checked={confirmAuthorized}
                onCheckedChange={(v) => setConfirmAuthorized(v === true)}
              />
              <Label htmlFor="call-confirm-auth" className="font-normal leading-snug text-ink">
                I confirm I am authorised to contact {member.displayName} for “{purpose}”.
              </Label>
            </div>

            {mode === "connect_me" ? (
              <div className="flex items-start gap-3">
                <Checkbox
                  id="call-confirm-transfer"
                  className="mt-0.5 size-5"
                  checked={confirmTransferPhone}
                  disabled={!callerVerified}
                  onCheckedChange={(v) => setConfirmTransferPhone(v === true)}
                />
                <Label htmlFor="call-confirm-transfer" className="font-normal leading-snug text-ink">
                  {callerVerified
                    ? `Transfer the call to my verified number (${callerPhone.data?.phoneMasked}) if ${member.displayName} agrees.`
                    : "Verify your transfer phone on the Family page first to enable Connect Me."}
                </Label>
              </div>
            ) : null}

            <div className="flex items-start gap-3">
              <Checkbox
                id="call-confirm-retention"
                className="mt-0.5 size-5"
                checked={allowRetention}
                disabled={!cs?.allowTranscriptRetention}
                onCheckedChange={(v) => setAllowRetention(v === true)}
              />
              <Label htmlFor="call-confirm-retention" className="font-normal leading-snug text-ink-soft">
                {cs?.allowTranscriptRetention
                  ? "Save the call transcript (you can delete it anytime). Recordings stay off by default."
                  : "Transcript retention is turned off in this member's calling settings."}
              </Label>
            </div>
          </div>

          {caps.data?.pricingNote ? <p className="text-xs text-meta">{caps.data.pricingNote}</p> : null}

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" size="lg" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" size="lg" disabled={!canSubmit}>
              {startCall.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <PhoneCall aria-hidden="true" />}
              {startCall.isPending ? "Starting call…" : "Start Call"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
