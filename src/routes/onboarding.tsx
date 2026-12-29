import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Loader2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Logo } from "@/components/brand/Logo";
import { FamilyAvatar } from "@/components/family/FamilyAvatar";
import { LanguageSelect } from "@/components/feedback/LanguageSelect";
import { DemoBadge } from "@/components/layout/DemoBadge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getSession, updateSession } from "@/features/session/session";
import { friendlyError } from "@/lib/api/client";
import { pageMeta } from "@/lib/seo";
import { cn } from "@/lib/utils";
import { DEMO_MODE, service } from "@/services";

const WIZARD_KEY = "baatloop.onboarding.draft.v1";

function extractInviteToken(raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned) return "";
  try {
    const url = new URL(cleaned);
    const match = url.pathname.match(/\/invite\/([^/?#]+)/i);
    if (match?.[1]) return decodeURIComponent(match[1]);
    return url.pathname.split("/").filter(Boolean).pop() ?? "";
  } catch {
    const noQuery = cleaned.split(/[?#]/)[0] ?? "";
    const match = noQuery.match(/\/invite\/([^/\s]+)/i);
    if (match?.[1]) return match[1];
    return noQuery.split("/").map((p) => p.trim()).filter(Boolean).pop() ?? "";
  }
}

export const Route = createFileRoute("/onboarding")({
  ssr: false,
  beforeLoad: () => {
    if (!getSession()) throw redirect({ to: "/auth", search: { mode: "signup" } });
  },
  head: () => ({ meta: pageMeta("Set up your family space", "Choose your name, languages and family circle.") }),
  component: Onboarding,
});

function Onboarding() {
  const navigate = useNavigate();
  const loadDraft = () => {
    try {
      const raw = window.sessionStorage.getItem(WIZARD_KEY);
      return raw ? (JSON.parse(raw) as { step?: number; name?: string; spokenLanguage?: string; circleMode?: "create" | "join"; circleName?: string; inviteLink?: string }) : {};
    } catch {
      return {};
    }
  };
  const initial = loadDraft();
  const [step, setStep] = useState(initial.step && initial.step >= 1 && initial.step <= 3 ? initial.step : 1);
  const [name, setName] = useState(initial.name ?? getSession()?.displayName ?? "");
  const [spokenLanguage, setSpokenLanguage] = useState(initial.spokenLanguage ?? "en-IN");
  const [circleMode, setCircleMode] = useState<"create" | "join">(initial.circleMode ?? "create");
  const [circleName, setCircleName] = useState(initial.circleName ?? "");
  const [inviteLink, setInviteLink] = useState(initial.inviteLink ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(WIZARD_KEY, JSON.stringify({ step, name, spokenLanguage, circleMode, circleName, inviteLink }));
    } catch {
      // Ignore storage errors in private mode.
    }
  }, [step, name, spokenLanguage, circleMode, circleName, inviteLink]);

  const next = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (step === 1) {
      if (name.trim().length < 2) {
        setError("Please tell us what your family calls you.");
        return;
      }
      setStep(2);
      return;
    }
    if (step === 2) {
      setStep(3);
      return;
    }
    const profile = {
      displayName: name.trim(),
      interfaceLanguage: "en-IN",
      preferredSpokenLanguage: spokenLanguage,
    };
    if (circleMode === "join") {
      const token = extractInviteToken(inviteLink);
      if (!token) {
        setError("Paste the invite link or code a relative sent you.");
        return;
      }
      setBusy(true);
      try {
        updateSession(profile);
        if (!DEMO_MODE) await service.updateProfile(profile);
        try {
          window.sessionStorage.removeItem(WIZARD_KEY);
        } catch {
          // ignore
        }
        void navigate({ to: "/invite/$token", params: { token } });
      } catch (cause) {
        setError(friendlyError(cause));
        setBusy(false);
      }
      return;
    }
    if (circleName.trim().length < 2) {
      setError("Give your family circle a name, like “The Rao Family”.");
      return;
    }
    setBusy(true);
    try {
      updateSession(profile);
      if (!DEMO_MODE) await service.updateProfile(profile);
      const circle = await service.createCircle(circleName.trim());
      updateSession({ onboarded: true, circleId: circle.id });
      try {
        window.sessionStorage.removeItem(WIZARD_KEY);
      } catch {
        // ignore
      }
      toast.success(`${circle.name} is ready`);
      void navigate({ to: "/app/home" });
    } catch (cause) {
      setError(friendlyError(cause));
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col items-center bg-background px-4 py-8">
      <div className="flex w-full max-w-lg items-center justify-between">
        <Logo />
        <DemoBadge />
      </div>
      <main className="card-surface mt-6 w-full max-w-lg p-5 sm:p-8">
        <p className="tabular text-sm font-semibold text-terracotta-dark" aria-live="polite">
          Step {step} of 3
        </p>
        <div className="mt-2 flex gap-1.5" aria-hidden="true">
          {[1, 2, 3].map((n) => (
            <span key={n} className={cn("h-1.5 flex-1 rounded-full", n <= step ? "bg-primary" : "bg-border")} />
          ))}
        </div>

        <form className="mt-6" onSubmit={(e) => void next(e)} noValidate>
          {step === 1 ? (
            <div className="space-y-5">
              <h1 className="text-2xl font-extrabold text-ink">Let's set up your family space.</h1>
              <div>
                <Label htmlFor="display-name">What does your family call you?</Label>
                <Input
                  id="display-name"
                  className="mt-1.5"
                  autoComplete="given-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Arjun"
                />
              </div>
              <div className="flex items-center gap-4">
                <FamilyAvatar name={name || "You"} size="lg" />
                <p className="text-sm text-muted-foreground">Your initials appear as your family avatar.</p>
              </div>
            </div>
          ) : null}

          {step === 2 ? (
            <div className="space-y-5">
              <h1 className="text-2xl font-extrabold text-ink">Which language suits you best?</h1>
              <div>
                <Label htmlFor="spoken-language">I prefer to speak, read and listen in</Label>
                <div className="mt-1.5">
                  <LanguageSelect id="spoken-language" value={spokenLanguage} onChange={setSpokenLanguage} />
                </div>
              </div>
              <p className="rounded-xl bg-surface-warm p-3.5 text-sm text-ink">
                Menus and buttons are currently in English, while voice notes, translations, and Ask BaatLoop use your chosen language. You can change this anytime in Settings.
              </p>
            </div>
          ) : null}

          {step === 3 ? (
            <div className="space-y-5">
              <h1 className="text-2xl font-extrabold text-ink">Your family circle</h1>
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-secondary p-1" role="group" aria-label="Create or join a circle">
                {(["create", "join"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={circleMode === m}
                    onClick={() => {
                      setCircleMode(m);
                      setError(null);
                    }}
                    className={cn(
                      "min-h-11 cursor-pointer rounded-lg text-[15px] font-semibold transition-colors duration-150",
                      circleMode === m ? "bg-card text-ink shadow-xs" : "text-ink-soft hover:text-ink",
                    )}
                  >
                    {m === "create" ? "Create a new circle" : "Join with a link"}
                  </button>
                ))}
              </div>
              {circleMode === "create" ? (
                <div>
                  <Label htmlFor="circle-name">Circle name</Label>
                  <Input
                    id="circle-name"
                    className="mt-1.5"
                    value={circleName}
                    onChange={(e) => setCircleName(e.target.value)}
                    placeholder="e.g. The Rao Family"
                  />
                  <p className="mt-1.5 text-sm text-muted-foreground">You can rename this anytime in Circle admin.</p>
                </div>
              ) : (
                <div>
                  <Label htmlFor="invite-link">Invite link or code</Label>
                  <Input
                    id="invite-link"
                    className="mt-1.5"
                    value={inviteLink}
                    onChange={(e) => setInviteLink(e.target.value)}
                    placeholder="Paste the link a relative sent you"
                  />
                </div>
              )}
            </div>
          ) : null}

          {error ? (
            <p className="mt-4 text-sm font-medium text-destructive" role="alert">
              {error}
            </p>
          ) : null}

          <div className="mt-7 flex items-center justify-between gap-3">
            {step > 1 ? (
              <Button
                type="button"
                variant="ghost"
                className="text-ink"
                disabled={busy}
                onClick={() => {
                  setError(null);
                  setStep((s) => s - 1);
                }}
              >
                <ArrowLeft aria-hidden="true" />
                Back
              </Button>
            ) : (
              <span />
            )}
            <Button type="submit" size="lg" disabled={busy} className="min-w-36">
              {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              {step === 3 ? (circleMode === "create" ? "Create circle" : "Continue") : "Continue"}
            </Button>
          </div>
        </form>
      </main>
    </div>
  );
}
