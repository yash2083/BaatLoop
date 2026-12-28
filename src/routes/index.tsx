import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Compass, Headphones, Languages, Mic, Play, ShieldCheck, Users } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { FamilyAvatar } from "@/components/family/FamilyAvatar";
import { Button } from "@/components/ui/button";
import { pageMeta } from "@/lib/seo";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: pageMeta(
      "BaatLoop — Your family's memories. One intelligent conversation.",
      "AI-powered multilingual family memory engine, Ask BaatLoop RAG chatbot, Family Quests, Conversation Relay, and Three Generations.",
    ),
  }),
  component: Landing,
});

const FEATURES = [
  {
    id: "speak",
    icon: Mic,
    title: "Family Memory & Ask BaatLoop",
    body: "Save recipes, stories, voice notes, and documents. Ask questions across Indian languages and get cited, grounded answers.",
  },
  {
    id: "understand",
    icon: Compass,
    title: "Family Quests & Documents",
    body: "Turn saved recipes and family stories into shared quests, or upload scanned letters and recipes to chat with every page.",
  },
  {
    id: "continue",
    icon: Users,
    title: "Relay & Three Generations",
    body: "Exchange multilingual voice messages, compare perspectives across generations, and listen to AI-narrated Family Roundtables.",
  },
] as const;

const STEPS = [
  { title: "Record", body: "Tap the microphone and talk, just as you would on a call." },
  { title: "We prepare it", body: "BaatLoop writes out what was said and translates it. The original is always kept." },
  { title: "Family listens", body: "Each person hears your voice and reads or listens in their own language." },
] as const;

function RelayPreview() {
  return (
    <div className="relative mx-auto w-full max-w-md" role="img" aria-label="Example: a Kannada voice message from Meera shown with its English translation">
      <div className="absolute -inset-3 -z-10 rounded-[28px] bg-surface-warm sm:-inset-5" aria-hidden="true" />
      <div className="card-surface p-4 sm:p-5" aria-hidden="true">
        <div className="flex items-center gap-3">
          <FamilyAvatar name="Meera" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-ink">Meera</p>
            <p className="text-xs text-meta">Today, 8:12 am</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-terracotta-soft px-2.5 py-1 text-xs font-semibold text-terracotta-dark">
            <Mic className="size-3.5" />
            Original · Kannada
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
        <div className="mt-3 rounded-xl border border-border bg-surface-warm p-3.5">
          <p className="text-xs font-semibold tracking-wide text-ink-soft uppercase">Transcript · Kannada</p>
          <p className="mt-1 text-base text-ink">ನಮಸ್ಕಾರ, ಹೇಗಿದ್ದೀಯ? ಇವತ್ತು ಊಟ ಮಾಡಿದ್ಯಾ?</p>
        </div>
        <div className="mt-3 rounded-xl border border-sage/40 bg-sage-soft p-3.5">
          <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-sage-deep uppercase">
            <Languages className="size-3.5" />
            English translation
          </p>
          <p className="mt-1 text-base text-ink">Hello, how are you? Did you eat today?</p>
          <p className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-sage-deep">
            <Headphones className="size-4" />
            Listen in English
          </p>
        </div>
      </div>
    </div>
  );
}

function Landing() {
  return (
    <div className="min-h-dvh bg-background">
      <header className="mx-auto flex h-16 max-w-[1280px] items-center justify-between gap-3 px-4 sm:h-[72px] sm:px-6 lg:px-9">
        <Link to="/" className="rounded-lg" aria-label="BaatLoop home">
          <Logo />
        </Link>
        <nav className="flex items-center gap-1 sm:gap-2" aria-label="Site">
          <Button asChild variant="ghost" className="hidden text-ink sm:inline-flex">
            <a href="#how-it-works">How it works</a>
          </Button>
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
        </nav>
      </header>

      <main>
        <section className="mx-auto grid max-w-[1280px] items-center gap-10 px-4 pt-8 pb-14 sm:px-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-16 lg:px-9 lg:pt-16 lg:pb-24">
          <div>
            <p className="text-sm font-semibold tracking-wide text-terracotta-dark uppercase">
              Family Memory Engine · Ask BaatLoop · Quests · Relay · 3 Gen
            </p>
            <h1 className="mt-3 text-[38px] leading-[1.06] font-extrabold text-balance text-ink sm:text-[54px]">
              Your family's memories. One intelligent conversation.
            </h1>
            <p className="mt-5 max-w-xl text-lg text-pretty text-ink-soft">
              Keep family conversations going across Indian languages, share small daily quests, and discover three
              generations of perspectives — with original voices always preserved.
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
          <RelayPreview />
        </section>

        <section className="border-y border-border bg-card" aria-labelledby="features-title">
          <div className="mx-auto max-w-[1280px] px-4 py-14 sm:px-6 lg:px-9 lg:py-20">
            <h2 id="features-title" className="max-w-xl text-3xl font-extrabold text-balance text-ink">
              Made for the way families actually talk
            </h2>
            <ul className="mt-8 grid gap-4 md:grid-cols-3">
              {FEATURES.map((f) => (
                <li key={f.id} id={f.id} className="rounded-2xl border border-border bg-background p-5 sm:p-6">
                  <span className="flex size-12 items-center justify-center rounded-xl bg-terracotta-soft text-terracotta-dark">
                    <f.icon className="size-6" aria-hidden="true" />
                  </span>
                  <h3 className="mt-4 text-xl font-bold text-ink">{f.title}</h3>
                  <p className="mt-2 text-ink-soft">{f.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="how-it-works" className="mx-auto max-w-[1280px] scroll-mt-6 px-4 py-14 sm:px-6 lg:px-9 lg:py-20">
          <h2 className="text-3xl font-extrabold text-ink">How it works</h2>
          <ol className="mt-8 grid gap-6 md:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.title} className="flex gap-4 md:flex-col">
                <span className="tabular flex size-11 shrink-0 items-center justify-center rounded-full bg-ink font-display text-lg font-extrabold text-background">
                  {i + 1}
                </span>
                <div>
                  <h3 className="text-xl font-bold text-ink">{s.title}</h3>
                  <p className="mt-1.5 text-ink-soft">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-9" aria-label="Privacy">
          <div className="flex flex-col gap-4 rounded-2xl bg-sage-soft p-5 sm:flex-row sm:items-center sm:p-7">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-card text-sage-deep">
              <ShieldCheck className="size-6" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-xl font-bold text-ink">Your family's words stay your family's.</h2>
              <p className="mt-1 text-ink">
                Messages are shared only inside your circle. Nothing is sent, translated aloud or called without you
                choosing it, and the original recording is always kept alongside any translation.
              </p>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-[1280px] px-4 py-14 text-center sm:px-6 lg:px-9 lg:py-20">
          <h2 className="mx-auto max-w-lg text-3xl font-extrabold text-balance text-ink">
            A little hello goes a long way.
          </h2>
          <p className="mx-auto mt-3 max-w-md text-ink-soft">Set up your family's space in a couple of minutes.</p>
          <Button asChild size="lg" className="mt-6 w-full sm:w-auto">
            <Link to="/auth" search={{ mode: "signup" }}>
              Start a family circle
            </Link>
          </Button>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-[1280px] flex-col items-start justify-between gap-3 px-4 py-6 text-sm text-ink-soft sm:flex-row sm:items-center sm:px-6 lg:px-9">
          <Logo />
          <p>One family. Many languages. Countless conversations.</p>
        </div>
      </footer>
    </div>
  );
}
