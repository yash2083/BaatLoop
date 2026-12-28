import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, Phone, ShieldCheck } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/feedback/StatusBadge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { friendlyError } from "@/lib/api/client";
import { service } from "@/services";
import { callerPhoneQuery, voiceCallCapabilitiesQuery } from "@/services/queries";

export function CallerPhoneCard() {
  const queryClient = useQueryClient();
  const phone = useQuery(callerPhoneQuery());
  const capabilities = useQuery(voiceCallCapabilitiesQuery());
  const [rawPhone, setRawPhone] = useState("");
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState<string | null>(null);

  const register = useMutation({
    mutationFn: () => service.registerCallerPhone(rawPhone.trim()),
    onSuccess: (next) => {
      queryClient.setQueryData(callerPhoneQuery().queryKey, next);
      setDevCode(next.devVerificationCode ?? null);
      setRawPhone("");
      toast.success("Verification code created");
    },
    onError: (err) => toast.error("Couldn't register phone", { description: friendlyError(err) }),
  });

  const verify = useMutation({
    mutationFn: (payload: { code?: string; useWhatsapp?: boolean }) => service.verifyCallerPhone(payload),
    onSuccess: (next) => {
      queryClient.setQueryData(callerPhoneQuery().queryKey, next);
      setCode("");
      setDevCode(null);
      toast.success("Your transfer phone is verified");
    },
    onError: (err) => toast.error("Verification failed", { description: friendlyError(err) }),
  });

  const data = phone.data;
  const caps = capabilities.data;

  const submitPhone = (e: FormEvent) => {
    e.preventDefault();
    if (rawPhone.replace(/\D/g, "").length < 8) {
      toast.error("Enter a valid phone number with country code");
      return;
    }
    register.mutate();
  };

  return (
    <section className="card-surface p-4 sm:p-5" aria-labelledby="caller-phone-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 id="caller-phone-title" className="flex items-center gap-2 text-lg font-bold text-ink">
            <Phone className="size-4 text-terracotta-dark" aria-hidden="true" />
            AI Family Connect — Your transfer phone
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Required for <strong>Connect Me</strong> so Sarvam Voice Agents can dynamically transfer the live call to you.
          </p>
        </div>
        {data?.verified ? (
          <StatusBadge tone="positive" icon={CheckCircle2}>
            Verified · {data.phoneMasked}
          </StatusBadge>
        ) : (
          <StatusBadge tone="warning" icon={ShieldCheck}>
            Not verified yet
          </StatusBadge>
        )}
      </div>

      {caps && (!caps.liveCallsEnabled || !caps.configured || !caps.transferSupported) ? (
        <div className="mt-3 rounded-xl border border-ochre/60 bg-ochre-soft p-3 text-sm text-ink" role="note">
          <p className="font-semibold">Live telephone calling setup status</p>
          {!caps.liveCallsEnabled ? (
            <p className="mt-1">
              Live outbound calls are switched off (<code>ENABLE_LIVE_CALLS=false</code>). You can configure phone
              numbers and test the full flow safely; enable live calls only after Sarvam Voice Agent setup.
            </p>
          ) : null}
          {!caps.configured && caps.missingConfig.length > 0 ? (
            <p className="mt-1">
              Missing config: <code>{caps.missingConfig.join(", ")}</code>
            </p>
          ) : null}
          {!caps.transferSupported && caps.transferBlockReason ? (
            <p className="mt-1">
              <strong>Connect Me transfer disabled:</strong> {caps.transferBlockReason}
            </p>
          ) : null}
        </div>
      ) : null}

      {!data?.verified ? (
        <div className="mt-4 space-y-3">
          {data?.whatsappVerifiedAvailable ? (
            <div className="flex flex-col gap-2 rounded-xl bg-sage-soft p-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-ink">
                Use your already-verified WhatsApp number (<strong>{data.whatsappPhoneMasked}</strong>) for call
                transfers?
              </p>
              <Button
                type="button"
                variant="outline"
                className="shrink-0 bg-card"
                disabled={verify.isPending}
                onClick={() => verify.mutate({ useWhatsapp: true })}
              >
                {verify.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />}
                Use WhatsApp number
              </Button>
            </div>
          ) : null}

          <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={submitPhone}>
            <div className="flex-1">
              <Label htmlFor="caller-phone-input">Your mobile number (E.164)</Label>
              <Input
                id="caller-phone-input"
                type="tel"
                inputMode="tel"
                placeholder="+91 98765 43210"
                className="mt-1.5"
                value={rawPhone}
                onChange={(e) => setRawPhone(e.target.value)}
              />
            </div>
            <Button type="submit" variant="outline" disabled={register.isPending}>
              {register.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              Send code
            </Button>
          </form>

          {data?.linked && !data.verified ? (
            <form
              className="flex flex-col gap-3 sm:flex-row sm:items-end"
              onSubmit={(e) => {
                e.preventDefault();
                if (code.trim().length >= 4) verify.mutate({ code: code.trim() });
              }}
            >
              <div className="flex-1">
                <Label htmlFor="caller-verify-code">
                  Verification code for {data.phoneMasked}
                  {devCode ? <span className="ml-2 font-mono text-xs text-meta">(dev code: {devCode})</span> : null}
                </Label>
                <Input
                  id="caller-verify-code"
                  inputMode="numeric"
                  placeholder="6-digit code"
                  className="mt-1.5"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </div>
              <Button type="submit" disabled={verify.isPending || code.trim().length < 4}>
                Verify number
              </Button>
            </form>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
