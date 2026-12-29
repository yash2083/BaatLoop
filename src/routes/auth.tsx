import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Eye, EyeOff, FlaskConical, Loader2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Logo } from "@/components/brand/Logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { endSession, startSession } from "@/features/session/session";
import { ApiError, friendlyError } from "@/lib/api/client";
import { pageMeta } from "@/lib/seo";
import { cn } from "@/lib/utils";
import { DEMO_MODE, service } from "@/services";

interface AuthSearch {
  mode?: "login" | "signup";
  invite?: string;
  redirect_to?: string;
}

function safeRedirectTarget(raw?: string): string | null {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return null;
  return raw;
}

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>): AuthSearch => {
    const result: AuthSearch = {};
    if (search["mode"] === "signup" || search["mode"] === "login") result.mode = search["mode"];
    if (typeof search["invite"] === "string" && search["invite"]) result.invite = search["invite"];
    if (typeof search["redirect_to"] === "string" && search["redirect_to"]) result.redirect_to = search["redirect_to"];
    return result;
  },
  head: ({ match }) => {
    const isSignup = (match.search as AuthSearch | undefined)?.mode === "signup";
    return {
      meta: pageMeta(
        isSignup ? "Create account" : "Sign in",
        "Sign in to BaatLoop or create an account to start your family circle.",
      ),
    };
  },
  component: AuthPage,
});

const DEMO_LOGIN_EMAILS = new Set(["judge@baatloop.app", "nani.demo@baatloop.app"]);

interface Errors {
  email?: string;
  password?: string;
  confirm?: string;
}

function friendlyAuthError(status: number, raw: string, code?: string): string {
  const lower = `${code ?? ""} ${raw}`.toLowerCase();
  if (status === 429 || lower.includes("over_email_send_rate_limit") || lower.includes("rate limit")) {
    return "Email limit reached on the auth provider (default Supabase email allows only ~2 emails per hour). If you already have an account, switch to Sign in; otherwise wait a bit and try again, or disable Confirm email / connect custom SMTP in Supabase Auth.";
  }
  if (lower.includes("email not confirmed")) {
    return "Please verify your email address first using the confirmation link in your inbox (or turn off Confirm email in Supabase Auth for testing).";
  }
  return raw || "Could not sign in. Check your credentials.";
}

function AuthPage() {
  const { mode = "login", invite, redirect_to: redirectTo } = Route.useSearch();
  const navigate = useNavigate();
  const signup = mode === "signup";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [recoveryToken, setRecoveryToken] = useState<string | null>(null);

  const supabaseUrl = ((import.meta.env["VITE_SUPABASE_URL"] as string | undefined) ?? "").trim().replace(/\/+$/, "");
  const supabaseAnon = ((import.meta.env["VITE_SUPABASE_ANON_KEY"] as string | undefined) ?? "").trim();
  const hasSupabase = Boolean(supabaseUrl && supabaseAnon);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.title = recoveryToken
        ? "Reset password · BaatLoop"
        : signup
          ? "Create account · BaatLoop"
          : "Sign in · BaatLoop";
    }
  }, [recoveryToken, signup]);

  // Handle Supabase recovery links (`#access_token=...&type=recovery`) (A8).
  useEffect(() => {
    if (typeof window === "undefined") return;
    const hash = window.location.hash.replace(/^#/, "");
    if (!hash) return;
    const params = new URLSearchParams(hash);
    const token = params.get("access_token");
    if (params.get("type") === "recovery" && token) {
      setRecoveryToken(token);
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }, []);

  const submitNewPassword = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthNotice(null);
    if (password.length < 8) {
      setErrors({ password: "Use at least 8 characters." });
      return;
    }
    if (confirm !== password) {
      setErrors({ confirm: "The two passwords don't match." });
      return;
    }
    setErrors({});
    if (!recoveryToken || !hasSupabase) return;
    setBusy(true);
    try {
      const resp = await fetch(`${supabaseUrl}/auth/v1/user`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          apikey: supabaseAnon,
          Authorization: `Bearer ${recoveryToken}`,
        },
        body: JSON.stringify({ password }),
      });
      if (!resp.ok) {
        const data = (await resp.json().catch(() => ({}))) as { msg?: string; error_description?: string };
        setAuthError(data.error_description ?? data.msg ?? "Could not update password. Request a new reset link.");
        return;
      }
      setRecoveryToken(null);
      setPassword("");
      setConfirm("");
      setAuthNotice("Your password has been updated. You can sign in now.");
    } catch {
      setAuthError("Could not reach the authentication service. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const requestPasswordReset = async () => {
    setAuthError(null);
    setAuthNotice(null);
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrors({ email: "Enter your email address first so we can send a reset link." });
      return;
    }
    setErrors({});
    if (DEMO_MODE || !hasSupabase) {
      setAuthNotice("Password reset emails are available once Supabase Auth is configured.");
      return;
    }
    setBusy(true);
    try {
      const redirectTo = typeof window !== "undefined" ? `${window.location.origin}/auth?mode=login` : "";
      const recoverUrl = redirectTo
        ? `${supabaseUrl}/auth/v1/recover?redirect_to=${encodeURIComponent(redirectTo)}`
        : `${supabaseUrl}/auth/v1/recover`;
      const resp = await fetch(recoverUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: supabaseAnon },
        body: JSON.stringify({ email: cleanEmail }),
      });
      if (!resp.ok) {
        const data = (await resp.json().catch(() => ({}))) as { msg?: string; error_description?: string; error_code?: string };
        setAuthError(friendlyAuthError(resp.status, data.error_description ?? data.msg ?? "Could not send the reset link right now.", data.error_code));
      } else {
        setAuthNotice("If an account exists for that email, we sent a password reset link.");
      }
    } catch {
      setAuthError("We couldn't reach the authentication service. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const cleanEmailInput = email.trim().toLowerCase();
  const isDemoLoginEmail = !signup && DEMO_LOGIN_EMAILS.has(cleanEmailInput);

  const completeSignIn = async (
    cleanEmail: string,
    accessToken: string,
    refreshToken?: string,
    expiresIn?: number,
  ) => {
    const tokenOpts = {
      accessToken,
      ...(refreshToken ? { refreshToken } : {}),
      ...(expiresIn ? { expiresIn } : {}),
      circleId: "",
    };
    startSession(cleanEmail, !signup, tokenOpts);
    const circles = await service.listCircles();
    const firstCircle = circles[0];
    if (firstCircle) {
      startSession(cleanEmail, true, { ...tokenOpts, circleId: firstCircle.id });
    }
    if (invite) void navigate({ to: "/invite/$token", params: { token: invite } });
    else if (safeRedirectTarget(redirectTo)) void navigate({ to: safeRedirectTarget(redirectTo)! as never });
    else if (signup || !firstCircle) void navigate({ to: "/onboarding" });
    else void navigate({ to: "/app/home" });
  };

  const signInWithDemo = async (demoEmail: string) => {
    setAuthError(null);
    setAuthNotice(null);
    setErrors({});
    setBusy(true);
    const cleanEmail = demoEmail.trim().toLowerCase();
    if (DEMO_MODE) {
      window.setTimeout(() => {
        startSession(cleanEmail, true);
        if (invite) void navigate({ to: "/invite/$token", params: { token: invite } });
        else void navigate({ to: "/app/home" });
      }, 200);
      return;
    }
    try {
      const res = await service.signInDemo(cleanEmail);
      await completeSignIn(cleanEmail, res.accessToken, res.refreshToken, res.expiresIn);
    } catch (err) {
      endSession();
      if (err instanceof ApiError) {
        if (err.status === 403) setAuthError("Passwordless demo sign-in is disabled for this account.");
        else if (err.status === 429) setAuthError("Too many demo sign-in attempts. Please wait a few minutes and try again.");
        else setAuthError(friendlyError(err));
      } else {
        setAuthError(
          "We couldn't reach the server right now. On the free tier the server may be waking up (around 25 seconds) — please try again in a moment.",
        );
      }
      setBusy(false);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthNotice(null);
    const cleanEmail = email.trim().toLowerCase();
    const isDemo = !signup && DEMO_LOGIN_EMAILS.has(cleanEmail);
    const next: Errors = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) next.email = "Enter a valid email address.";
    if (!isDemo && password.length < 8) next.password = "Use at least 8 characters.";
    if (signup && confirm !== password) next.confirm = "The two passwords don't match.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    if (isDemo) {
      await signInWithDemo(cleanEmail);
      return;
    }

    setBusy(true);

    if (DEMO_MODE) {
      window.setTimeout(() => {
        startSession(cleanEmail, !signup);
        if (invite) void navigate({ to: "/invite/$token", params: { token: invite } });
        else if (signup) void navigate({ to: "/onboarding" });
        else void navigate({ to: "/app/home" });
      }, 300);
      return;
    }

    try {
      let accessToken: string;
      let refreshToken: string | undefined;
      let expiresIn: number | undefined;

      if (hasSupabase) {
        if (signup) {
          // Create the user pre-confirmed via the backend so sign-up never sends emails or hits Supabase's 2/hr SMTP limit.
          try {
            await service.signUpInstant(cleanEmail, password);
          } catch (err) {
            if (err instanceof ApiError && err.status === 409) {
              setAuthError("An account with this email already exists. Switch to Sign in.");
            } else if (err instanceof ApiError && err.status === 429) {
              setAuthError("Too many sign-up attempts. Please wait a few minutes and try again.");
            } else if (err instanceof ApiError && err.status === 503) {
              setAuthError("Instant sign-up is temporarily unavailable. Please try again shortly.");
            } else {
              setAuthError("Could not create your account right now. Please try again.");
            }
            setBusy(false);
            return;
          }
        }

        const resp = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: supabaseAnon,
          },
          body: JSON.stringify({ email: cleanEmail, password }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          access_token?: string;
          refresh_token?: string;
          expires_in?: number;
          id?: string;
          msg?: string;
          error_description?: string;
          error_code?: string;
        };
        if (!resp.ok || !data.access_token) {
          setAuthError(
            friendlyAuthError(
              resp.status,
              data.error_description ?? data.msg ?? "Could not sign in. Check your credentials.",
              data.error_code,
            ),
          );
          setBusy(false);
          return;
        }
        accessToken = data.access_token;
        refreshToken = data.refresh_token;
        expiresIn = data.expires_in;
      } else {
        // Local dev FastAPI auth mode (requires ALLOW_DEV_AUTH=true on the backend).
        const slug = cleanEmail.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "user";
        accessToken = `dev:${slug}:${cleanEmail}`;
      }

      await completeSignIn(cleanEmail, accessToken, refreshToken, expiresIn);
    } catch (err) {
      endSession();
      if (err instanceof ApiError) {
        setAuthError(friendlyError(err));
      } else {
        setAuthError(
          "We couldn't reach the server right now. On the free tier the server may be waking up (around 25 seconds) — please try again in a moment.",
        );
      }
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col items-center bg-background px-4 py-8 sm:justify-center">
      <Link to="/" className="rounded-lg" aria-label="BaatLoop home">
        <Logo />
      </Link>
      <main className="card-surface mt-6 w-full max-w-md p-5 sm:p-8">
        {recoveryToken ? (
          <>
            <h1 className="text-2xl font-extrabold text-ink">Set a new password</h1>
            <p className="mt-1 text-muted-foreground">Choose a new password with at least 8 characters.</p>
            <form className="mt-5 space-y-4" onSubmit={(e) => void submitNewPassword(e)} noValidate>
              <div>
                <Label htmlFor="new-password">New password</Label>
                <Input
                  id="new-password"
                  type="password"
                  autoComplete="new-password"
                  className="mt-1.5"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                {errors.password ? <p className="mt-1.5 text-sm font-medium text-destructive">{errors.password}</p> : null}
              </div>
              <div>
                <Label htmlFor="confirm-new-password">Confirm new password</Label>
                <Input
                  id="confirm-new-password"
                  type="password"
                  autoComplete="new-password"
                  className="mt-1.5"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                />
                {errors.confirm ? <p className="mt-1.5 text-sm font-medium text-destructive">{errors.confirm}</p> : null}
              </div>
              {authError ? (
                <p className="rounded-xl bg-destructive/10 p-3 text-sm font-medium text-destructive" role="alert">
                  {authError}
                </p>
              ) : null}
              <Button type="submit" size="lg" className="w-full" disabled={busy}>
                {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                Update password
              </Button>
            </form>
          </>
        ) : (
        <>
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

        <form className="mt-5 space-y-4" onSubmit={(e) => void submit(e)} noValidate>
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
            {isDemoLoginEmail ? (
              <p className="mt-1.5 text-sm text-ink-soft">
                No password needed for this demo account — leave blank or type anything.
              </p>
            ) : null}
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
          {authNotice ? (
            <p className="rounded-xl bg-sage-soft p-3 text-sm font-medium text-ink" role="status">
              {authNotice}
            </p>
          ) : null}
          {authError ? (
            <p className="rounded-xl bg-destructive/10 p-3 text-sm font-medium text-destructive" role="alert">
              {authError}
            </p>
          ) : null}
          <Button type="submit" size="lg" className="w-full" disabled={busy}>
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {busy ? "One moment…" : "Continue"}
          </Button>
          {!signup ? (
            <div className="space-y-2 text-center">
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="w-full"
                disabled={busy}
                onClick={() => void signInWithDemo("judge@baatloop.app")}
              >
                Try demo account (no password)
              </Button>
              <button
                type="button"
                className="min-h-11 cursor-pointer text-sm font-medium text-ink-soft underline-offset-4 hover:text-ink hover:underline"
                disabled={busy}
                onClick={() => void requestPasswordReset()}
              >
                Forgot password?
              </button>
            </div>
          ) : null}
        </form>
        </>
        )}
      </main>
    </div>
  );
}
