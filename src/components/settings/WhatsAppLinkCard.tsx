import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, MessageCircle, Send, Unlink } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { LanguageSelect } from "@/components/feedback/LanguageSelect";
import { StatusBadge } from "@/components/feedback/StatusBadge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { friendlyError } from "@/lib/api/client";
import { service } from "@/services";
import { whatsappLinkQuery } from "@/services/queries";
import type { FamilyCircle, LanguageCode, WhatsAppLinkStatus } from "@/types";

export function WhatsAppLinkCard({
  circles,
  defaultLanguage,
}: {
  circles: FamilyCircle[];
  defaultLanguage: LanguageCode;
}) {
  const queryClient = useQueryClient();
  const status = useQuery(whatsappLinkQuery());
  const [phone, setPhone] = useState("");
  const [language, setLanguage] = useState<LanguageCode>(defaultLanguage);
  const [circleId, setCircleId] = useState(circles[0]?.id ?? "");
  const [latestCode, setLatestCode] = useState<string | null>(null);

  const linkMutation = useMutation({
    mutationFn: () =>
      service.saveWhatsAppLink({
        phone: phone.trim(),
        defaultCircleId: circleId || null,
        preferredLanguage: language,
        notificationsEnabled: true,
        sendVoiceReplies: true,
      }),
    onSuccess: (next: WhatsAppLinkStatus) => {
      queryClient.setQueryData(whatsappLinkQuery().queryKey, next);
      if (next.verificationCode) setLatestCode(next.verificationCode);
      setPhone("");
      toast.success("Verification code ready", {
        description: "Send the VERIFY code to the BaatLoop WhatsApp number to finish connecting.",
      });
    },
    onError: (error) => toast.error("Couldn't save WhatsApp number", { description: friendlyError(error) }),
  });

  const patchMutation = useMutation({
    mutationFn: (patch: Parameters<typeof service.updateWhatsAppLink>[0]) => service.updateWhatsAppLink(patch),
    onSuccess: (next) => queryClient.setQueryData(whatsappLinkQuery().queryKey, next),
    onError: (error) => toast.error("Couldn't update WhatsApp settings", { description: friendlyError(error) }),
  });

  const unlinkMutation = useMutation({
    mutationFn: () => service.unlinkWhatsApp(),
    onSuccess: async () => {
      setLatestCode(null);
      await queryClient.invalidateQueries({ queryKey: whatsappLinkQuery().queryKey });
      toast.success("WhatsApp disconnected");
    },
    onError: (error) => toast.error("Couldn't disconnect", { description: friendlyError(error) }),
  });

  const testMutation = useMutation({
    mutationFn: () => service.sendWhatsAppTest(),
    onSuccess: () => toast.success("Test notification sent to WhatsApp"),
    onError: (error) => toast.error("Couldn't send test message", { description: friendlyError(error) }),
  });

  const data = status.data;
  const codeToShow = latestCode ?? data?.verificationCode ?? null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (phone.replace(/\D/g, "").length < 8) {
      toast.error("Enter a valid phone number with country code");
      return;
    }
    linkMutation.mutate();
  };

  return (
    <section className="card-surface p-4 sm:p-6" aria-labelledby="settings-whatsapp">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="settings-whatsapp" className="flex items-center gap-2 text-xl font-bold text-ink">
          <MessageCircle className="size-5 text-sage-deep" aria-hidden="true" />
          WhatsApp chatbot
        </h2>
        {data?.linked ? (
          <StatusBadge tone={data.verified ? "positive" : "warning"} icon={CheckCircle2}>
            {data.verified ? "Connected" : "Waiting for verification"}
          </StatusBadge>
        ) : null}
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        Get translated family message alerts on WhatsApp, listen to translated voice notes, and reply by sending a
        WhatsApp voice note or text back into your circle.
      </p>

      {data && !data.configured ? (
        <p className="mt-4 rounded-xl bg-ochre-soft p-3 text-sm text-ink" role="note">
          WhatsApp credentials aren't enabled on the server yet. Following Sarvam's official WhatsApp Bot cookbook, set{" "}
          <code>ENABLE_WHATSAPP=true</code> with your Twilio WhatsApp Sandbox credentials (or{" "}
          <code>WHATSAPP_PROVIDER=meta</code> for Meta Cloud API) in <code>backend/.env</code> to activate live alerts
          and voice notes.
        </p>
      ) : null}

      {!data?.linked ? (
        <form className="mt-4 space-y-4" onSubmit={submit}>
          <div>
            <Label htmlFor="wa-phone">WhatsApp phone number</Label>
            <Input
              id="wa-phone"
              type="tel"
              inputMode="tel"
              placeholder="+91 98765 43210"
              className="mt-1.5"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="wa-language">Translate WhatsApp alerts into</Label>
              <div className="mt-1.5">
                <LanguageSelect id="wa-language" value={language} onChange={setLanguage} />
              </div>
            </div>
            {circles.length > 0 ? (
              <div>
                <Label htmlFor="wa-circle">Default family circle</Label>
                <select
                  id="wa-circle"
                  value={circleId}
                  onChange={(e) => setCircleId(e.target.value)}
                  className="mt-1.5 flex h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-ink"
                >
                  {circles.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
          </div>
          <Button type="submit" disabled={linkMutation.isPending}>
            {linkMutation.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <MessageCircle aria-hidden="true" />}
            Link WhatsApp number
          </Button>
        </form>
      ) : (
        <div className="mt-4 space-y-4">
          <div className="rounded-xl bg-surface-warm p-3.5 text-sm text-ink">
            <p className="font-semibold">Linked number: {data.phoneMasked}</p>
            {!data.verified && codeToShow ? (
              <p className="mt-2">
                Send <code className="rounded bg-card px-1.5 py-0.5 font-mono font-semibold">VERIFY {codeToShow}</code>{" "}
                from this number to{" "}
                {data.botDisplayNumber ? <strong>{data.botDisplayNumber}</strong> : "the BaatLoop WhatsApp number"}.
                Expires in 15 minutes.
              </p>
            ) : null}
            {data.optedOut ? (
              <p className="mt-2 text-destructive">Alerts are paused (STOP received). Toggle on below or reply START.</p>
            ) : null}
          </div>

          <div className="space-y-4">
            <div>
              <Label htmlFor="wa-lang-linked">Translate WhatsApp alerts into</Label>
              <div className="mt-1.5">
                <LanguageSelect
                  id="wa-lang-linked"
                  value={data.preferredLanguage ?? defaultLanguage}
                  onChange={(code) => patchMutation.mutate({ preferredLanguage: code })}
                />
              </div>
            </div>
            <div className="grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-center gap-4">
              <div>
                <Label htmlFor="wa-notify" className="text-[15px]">
                  Message notifications on WhatsApp
                </Label>
                <p className="text-sm text-muted-foreground">Respects your quiet hours and can be stopped anytime with STOP.</p>
              </div>
              <Switch
                id="wa-notify"
                checked={Boolean(data.notificationsEnabled)}
                onCheckedChange={(v) => patchMutation.mutate({ notificationsEnabled: v })}
              />
            </div>
            <div className="grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-center gap-4">
              <div>
                <Label htmlFor="wa-voice" className="text-[15px]">
                  Include translated voice notes
                </Label>
                <p className="text-sm text-muted-foreground">Send AI-generated voice notes along with written translations.</p>
              </div>
              <Switch
                id="wa-voice"
                checked={Boolean(data.sendVoiceReplies)}
                onCheckedChange={(v) => patchMutation.mutate({ sendVoiceReplies: v })}
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            {data.verified && data.configured ? (
              <Button variant="outline" disabled={testMutation.isPending} onClick={() => testMutation.mutate()}>
                {testMutation.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send aria-hidden="true" />}
                Send test alert
              </Button>
            ) : null}
            <Button
              variant="outline"
              className="text-destructive"
              disabled={unlinkMutation.isPending}
              onClick={() => unlinkMutation.mutate()}
            >
              <Unlink aria-hidden="true" />
              Disconnect WhatsApp
            </Button>
          </div>
          <p className="text-xs text-meta">
            WhatsApp commands: send a voice note or text to post to your circle, <code>LAST</code> for the latest
            message, <code>HELP</code> for options, <code>STOP</code> to pause alerts, or <code>START</code> to resume.
          </p>
        </div>
      )}
    </section>
  );
}
