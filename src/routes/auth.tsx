import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Eye, EyeOff, FlaskConical, Loader2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Logo } from "@/components/brand/Logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { startSession } from "@/features/session/session";
import { pageMeta } from "@/lib/seo";
import { cn } from "@/lib/utils";
import { DEMO_MODE } from "@/services";

interface AuthSearch {
  mode?: "login" | "signup";
  invite?: string;
}

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>): AuthSearch => {
    const result: AuthSearch = {};
    if (search["mode"] === "signup" || search["mode"] === "login") result.mode = search["mode"];
    if (typeof search["invite"] === "string" && search["invite"]) result.invite = search["invite"];
    return result;
  },
  head: () => ({
    meta: pageMeta("Sign in", "Sign in to BaatLoop or create an account to start your family circle."),
  }),
  component: AuthPage,
});

interface Errors {
  email?: string;
  password?: string;
  confirm?: string;
}

function AuthPage() {
  const { mode = "login", invite } = Route.useSearch();
  const navigate = useNavigate();
  const signup = mode === "signup";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const next: Errors = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) next.email = "Enter a valid email address.";
    if (password.length < 8) next.password = "Use at least 8 characters.";
    if (signup && confirm !== password) next.confirm = "The two passwords don't match.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setBusy(true);
    // Demo sign-in: no account is created. Swap for Supabase Auth when the backend is connected.
    window.setTimeout(() => {
      startSession(email.trim(), !signup);
      if (invite) void navigate({ to: "/invite/$token", params: { token: invite } });
      else if (signup) void navigate({ to: "/onboarding" });
      else void navigate({ to: "/app/home" });
    }, 500);
  };

  return (
    <div className="flex min-h-dvh flex-col items-center bg-background px-4 py-8 sm:justify-center">
      <Link to="/" className="rounded-lg" aria-label="BaatLoop home">
        <Logo />
      </Link>
      <main className="card-surface mt-6 w-full max-w-md p-5 sm:p-8">
        <h1 className="text-2xl font-extrabold text-ink">{signup ? "Create your account" : "Welcome back"}</h1>
        <p className="mt-1 text-muted-foreground">
          {signup ? "A few details and your family space is ready." : "Your family's conversations are waiting."}
        </p>

        {DEMO_MODE ? (
          <p className="mt-4 flex items-start gap-2 rounded-xl border border-ochre bg-ochre-soft p-3 text-sm text-ink" role="note">
            <FlaskConical className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>
              <strong>Demo mode.</strong> No real account is created and your password isn't stored. Any email and an
              8-character password open the sample family.
            </span>
          </p>
        ) : null}

        <div className="mt-5 grid grid-cols-2 gap-1 rounded-xl bg-secondary p-1" role="group" aria-label="Choose sign in or create account">
          {(["login", "signup"] as const).map((m) => (
            <Link
              key={m}
              to="/auth"
              search={(prev) => ({ ...prev, mode: m })}
              replace
              aria-current={mode === m ? "true" : undefined}
              className={cn(
                "flex min-h-11 items-center justify-center rounded-lg text-[15px] font-semibold transition-colors duration-150",
                mode === m ? "bg-card text-ink shadow-xs" : "text-ink-soft hover:text-ink",
              )}
            >
              {m === "login" ? "Sign in" : "Create account"}
            </Link>
          ))}
        </div>

        <form className="mt-5 space-y-4" onSubmit={submit} noValidate>
          <div>
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              className="mt-1.5"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={errors.email ? true : undefined}
              aria-describedby={errors.email ? "email-error" : undefined}
            />
            {errors.email ? (
              <p id="email-error" className="mt-1.5 text-sm font-medium text-destructive">
                {errors.email}
              </p>
            ) : null}
          </div>
          <div>
            <Label htmlFor="password">Password</Label>
            <div className="relative mt-1.5">
              <Input
                id="password"
                type={show ? "text" : "password"}
                autoComplete={signup ? "new-password" : "current-password"}
                className="pr-12"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={errors.password ? true : undefined}
                aria-describedby={errors.password ? "password-error" : undefined}
              />
              <button
                type="button"
                onClick={() => setShow((v) => !v)}
                aria-label={show ? "Hide password" : "Show password"}
                aria-pressed={show}
                className="absolute inset-y-0 right-0 flex w-12 cursor-pointer items-center justify-center rounded-lg text-ink-soft"
              >
                {show ? <EyeOff className="size-5" aria-hidden="true" /> : <Eye className="size-5" aria-hidden="true" />}
              </button>
            </div>
            {errors.password ? (
              <p id="password-error" className="mt-1.5 text-sm font-medium text-destructive">
                {errors.password}
              </p>
            ) : null}
          </div>
          {signup ? (
            <div>
              <Label htmlFor="confirm">Confirm password</Label>
              <Input
                id="confirm"
                type={show ? "text" : "password"}
                autoComplete="new-password"
                className="mt-1.5"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                aria-invalid={errors.confirm ? true : undefined}
                aria-describedby={errors.confirm ? "confirm-error" : undefined}
              />
              {errors.confirm ? (
                <p id="confirm-error" className="mt-1.5 text-sm font-medium text-destructive">
                  {errors.confirm}
                </p>
              ) : null}
            </div>
          ) : null}
          <Button type="submit" size="lg" className="w-full" disabled={busy}>
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {busy ? "One moment…" : "Continue"}
          </Button>
        </form>
      </main>
    </div>
  );
}
