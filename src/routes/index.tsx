import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  BookHeart,
  Compass,
  GitCommitHorizontal,
  Headphones,
  HeartHandshake,
  Languages,
  Mic,
  PhoneCall,
  Play,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { FamilyAvatar } from "@/components/family/FamilyAvatar";
import { Button } from "@/components/ui/button";
import { useSession } from "@/features/session/session";
import { pageMeta } from "@/lib/seo";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      ...pageMeta(
        "BaatLoop — Discover a reason to connect. Keep every story alive.",
        "AI-powered multilingual family connection platform with in-app audio/video calls, Conversation Nudges, Voice Chains, Ask Grandma, Family Memories, Call Challenges, and Three Generations.",
      ).filter((m) => !("name" in m && m.name === "twitter:card")),
      { property: "og:image", content: "https://baatloop.vercel.app/og.png" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: "https://baatloop.vercel.app/og.png" },
    ],
  }),
  component: Landing,
});

const FEATURES = [
  {
    id: "connect",
    icon: PhoneCall,
    title: "In-App Family Calls & Companion",
    body: "Start 1:1 audio, video, or group calls right inside your circle. An optional AI Call Companion suggests starters from saved memories — without ever listening to or recording your call.",
  },
  {
    id: "nudges",
    icon: Sparkles,
    title: "AI Nudges & Ask Grandma",
    body: "Get gentle, memory-grounded conversation ideas and a weekly learning question for elders — no guilt streaks, no repetitive prompts.",
  },
  {
    id: "chains",
    icon: GitCommitHorizontal,
    title: "Voice Message Chains",
    body: "Pass a family story forward with your own voice reply or question. Only the single message you choose is shared — never unrelated private messages.",
  },
  {
    id: "memories",
    icon: BookHeart,
    title: "Family Memories & Ask BaatLoop",
    body: "Preserve recipes, traditions, and uploaded documents across Indian languages. Ask questions anytime and get cited answers backed by original sources.",
  },
  {
    id: "challenges",
    icon: HeartHandshake,
    title: "Call Challenges & Connection Score",
    body: "Try six warm family challenges with transparent verification badges and a weekly 0–100 score that values participation, never raw call duration.",
  },
  {
    id: "generations",
    icon: Users,
    title: "Three Generations",
    body: "Ask one question across generations, compare viewpoints side by side in every language, and listen to a clearly labelled AI-narrated Family Roundtable.",
  },
] as const;

const STEPS = [
  {
    title: "Discover a reason",
    body: "BaatLoop surfaces a gentle nudge, weekly Ask Grandma question, or family challenge grounded in what your circle has shared.",
  },
  {
    title: "Connect live or asynchronously",
    body: "Jump into an in-app audio/video call or record a multilingual voice note and pass it forward as a Voice Chain.",
  },
  {
    title: "Preserve & keep going",
    body: "Approve meaningful stories into Family Memories so Ask BaatLoop can cite them — sparking your next conversation naturally.",
  },
] as const;

function HeroPreview() {
  return (
    <div
      className="relative mx-auto w-full max-w-md space-y-3"
      role="img"
      aria-label="Example: a Kannada voice message from Meera with English translation, linked to BaatLoop's call and memory loop"
    >
      <div className="pointer-events-none absolute -inset-2 -z-10 rounded-[28px] bg-surface-warm sm:-inset-4" aria-hidden="true" />
      <div className="card-surface p-4 sm:p-5" aria-hidden="true">
        <div className="flex flex-wrap items-center gap-2.5">
          <FamilyAvatar name="Meera" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-ink">Meera</p>
            <p className="text-xs text-meta">Today, 8:12 am</p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-terracotta-soft px-2.5 py-1 text-xs font-semibold text-terracotta-dark">
            <Mic className="size-3.5" />
            Kannada
          </span>
        </div>
        <div className="mt-4 flex items-center gap-3 rounded-xl bg-surface-warm p-3.5">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <Play className="size-5 translate-x-px" />
          </span>
          <div className="flex h-9 flex-1 items-center gap-[3px]">
            {[40, 70, 55, 90, 60, 35, 80, 100, 65, 45, 75, 50, 85, 40, 60, 30, 70, 55, 45, 65, 35, 50].map((h, i) => (
              <span
                key={i}
                className={i < 8 ? "flex-1 rounded-full bg-primary" : "flex-1 rounded-full bg-ink/20"}
                style={{ height: `${h}%` }}
              />
            ))}
          </div>
          <span className="tabular text-xs text-meta">0:14</span>
        </div>
        <div className="mt-3 rounded-xl border border-border bg-surface-warm p-3">
          <p className="text-[11px] font-semibold tracking-wide text-ink-soft uppercase">Original transcript</p>
          <p className="mt-1 text-[15px] text-ink">ನಮಸ್ಕಾರ, ಹೇಗಿದ್ದೀಯ? ಇವತ್ತು ಊಟ ಮಾಡಿದ್ಯಾ?</p>
        </div>
        <div className="mt-2.5 rounded-xl border border-sage/40 bg-sage-soft p-3">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-sage-deep uppercase">
            <Languages className="size-3.5" />
            English translation
          </p>
          <p className="mt-1 text-[15px] text-ink">Hello, how are you? Did you eat today?</p>
          <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-sage-deep">
            <Headphones className="size-3.5" />
            Listen in English · original voice always kept
          </p>
        </div>
      </div>

      <div className="card-surface grid grid-cols-3 gap-2 p-3 text-center" aria-hidden="true">
        <div className="rounded-xl bg-ochre-soft px-2 py-2.5">
          <Sparkles className="mx-auto size-4 text-terracotta-dark" />
          <p className="mt-1 text-[11px] font-bold text-ink">AI Nudge</p>
        </div>
        <div className="rounded-xl bg-terracotta-soft px-2 py-2.5">
          <PhoneCall className="mx-auto size-4 text-terracotta-dark" />
          <p className="mt-1 text-[11px] font-bold text-ink">Call or Chain</p>
        </div>
        <div className="rounded-xl bg-sage-soft px-2 py-2.5">
          <Compass className="mx-auto size-4 text-sage-deep" />
          <p className="mt-1 text-[11px] font-bold text-ink">Saved Memory</p>
        </div>
      </div>
    </div>
  );
}

function Landing() {
  const session = useSession();
  const signedIn = Boolean(session?.onboarded);
  return (
    <div className="min-h-dvh overflow-x-clip bg-background">
      <header className="mx-auto flex h-16 max-w-[1280px] items-center justify-between gap-3 px-4 sm:h-[72px] sm:px-6 lg:px-9">
        <Link to="/" className="shrink-0 rounded-lg" aria-label="BaatLoop home">
          <Logo />
        </Link>
        <nav className="flex items-center gap-1 sm:gap-2" aria-label="Site">
          <Button asChild variant="ghost" className="hidden text-ink md:inline-flex">
            <a href="#features">Features</a>
          </Button>
          <Button asChild variant="ghost" className="hidden text-ink sm:inline-flex">
            <a href="#how-it-works">How it works</a>
          </Button>
          {signedIn ? (
            <Button asChild>
              <Link to="/app/home">
                Open BaatLoop
                <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
          ) : (
            <>
              <Button asChild variant="ghost" className="text-ink">
                <Link to="/auth" search={{ mode: "login" }}>
                  Sign in
                </Link>
              </Button>
              <Button asChild className="hidden md:inline-flex">
                <Link to="/auth" search={{ mode: "signup" }}>
                  Start a family circle
                </Link>
              </Button>
            </>
          )}
        </nav>
      </header>

      <main>
        <section className="mx-auto grid max-w-[1280px] items-center gap-10 px-4 pt-8 pb-14 sm:px-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-16 lg:px-9 lg:pt-14 lg:pb-24">
          <div className="min-w-0">
            <p className="text-xs font-semibold tracking-wide text-terracotta-dark uppercase sm:text-sm">
              Live calls · AI nudges · Voice chains · Family memories
            </p>
            <h1 className="mt-3 text-[36px] leading-[1.08] font-extrabold text-balance text-ink sm:text-[52px]">
              Discover a reason to connect. Keep every story alive.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-pretty text-ink-soft sm:text-lg">
              Call family inside the app, pass multilingual voice notes forward, ask elders weekly questions, and preserve
              recipes, traditions, and stories in a searchable family memory — across Indian languages.
            </p>
            <div className="mt-7 flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg">
                <Link to="/auth" search={{ mode: "signup" }}>
                  Start a family circle
                  <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <a href="#how-it-works">See how it works</a>
              </Button>
            </div>
          </div>
          <HeroPreview />
        </section>

        <section id="features" className="scroll-mt-6 border-y border-border bg-card" aria-labelledby="features-title">
          <div className="mx-auto max-w-[1280px] px-4 py-14 sm:px-6 lg:px-9 lg:py-20">
            <p className="text-xs font-semibold tracking-wide text-terracotta-dark uppercase">Built to call family more</p>
            <h2 id="features-title" className="mt-2 max-w-2xl text-3xl font-extrabold text-balance text-ink">
              Everything that helps a family stay close
            </h2>
            <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((f) => (
                <li key={f.id} id={f.id} className="flex h-full flex-col rounded-2xl border border-border bg-background p-5 sm:p-6">
                  <span className="flex size-12 items-center justify-center rounded-xl bg-terracotta-soft text-terracotta-dark">
                    <f.icon className="size-6" aria-hidden="true" />
                  </span>
                  <h3 className="mt-4 text-lg font-bold text-ink">{f.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-ink-soft">{f.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="how-it-works" className="mx-auto max-w-[1280px] scroll-mt-6 px-4 py-14 sm:px-6 lg:px-9 lg:py-20">
          <h2 className="text-3xl font-extrabold text-ink">How the loop works</h2>
          <ol className="mt-8 grid gap-6 md:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.title} className="flex gap-4 md:flex-col">
                <span className="tabular flex size-11 shrink-0 items-center justify-center rounded-full bg-ink font-display text-lg font-extrabold text-background">
                  {i + 1}
                </span>
                <div>
                  <h3 className="text-xl font-bold text-ink">{s.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-ink-soft sm:text-[15px]">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section id="privacy" className="mx-auto max-w-[1280px] scroll-mt-6 px-4 sm:px-6 lg:px-9" aria-label="Privacy">
          <div className="flex flex-col gap-4 rounded-2xl bg-sage-soft p-5 sm:flex-row sm:items-center sm:p-7">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-card text-sage-deep">
              <ShieldCheck className="size-6" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-xl font-bold text-ink">Your family's words stay your family's.</h2>
              <p className="mt-1 text-sm leading-relaxed text-ink sm:text-[15px]">
                BaatLoop never places automated phone calls, never clones a voice, and never listens to or records your
                live calls. Forwarding shares only the single message you pick, every saved memory needs your approval,
                and original voice recordings are always kept alongside translations.
              </p>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-[1280px] px-4 py-14 text-center sm:px-6 lg:px-9 lg:py-20">
          <h2 className="mx-auto max-w-lg text-3xl font-extrabold text-balance text-ink">
            A little hello goes a long way.
          </h2>
          <p className="mx-auto mt-3 max-w-md text-ink-soft">Set up your private family circle in a couple of minutes.</p>
          <Button asChild size="lg" className="mt-6 w-full sm:w-auto">
            <Link to="/auth" search={{ mode: "signup" }}>
              Start a family circle
              <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-[1280px] flex-col items-start justify-between gap-3 px-4 py-6 text-sm text-ink-soft sm:flex-row sm:items-center sm:px-6 lg:px-9">
          <Logo />
          <div className="flex flex-wrap items-center gap-4">
            <Link to="/privacy" className="font-medium underline underline-offset-4 hover:text-ink">
              Privacy &amp; Data
            </Link>
            <p>One family. Many languages. Every story remembered.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
