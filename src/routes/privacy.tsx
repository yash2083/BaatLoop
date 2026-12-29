import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { Button } from "@/components/ui/button";
import { pageMeta } from "@/lib/seo";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: pageMeta("Privacy & Data — BaatLoop", "How BaatLoop handles family messages, calls, memories, and AI processing."),
  }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <div className="min-h-dvh bg-background">
      <header className="mx-auto flex h-16 max-w-3xl items-center justify-between px-4 sm:h-[72px] sm:px-6">
        <Link to="/" className="rounded-lg" aria-label="BaatLoop home">
          <Logo />
        </Link>
        <Button asChild variant="ghost" size="sm">
          <Link to="/">
            <ArrowLeft aria-hidden="true" />
            Back home
          </Link>
        </Button>
      </header>
      <main className="mx-auto max-w-3xl space-y-6 px-4 pb-16 pt-4 sm:px-6">
        <div className="flex items-start gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-sage-soft text-sage-deep">
            <ShieldCheck className="size-6" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-3xl font-extrabold text-ink">Privacy & Family Data</h1>
            <p className="mt-1 text-muted-foreground">Plain-language summary of what BaatLoop stores and how your family controls it.</p>
          </div>
        </div>

        <section className="card-surface space-y-3 p-5 sm:p-6">
          <h2 className="text-xl font-bold text-ink">What stays private inside your circle</h2>
          <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-ink-soft sm:text-[15px]">
            <li>Only active members of your family circle can view shared conversations, quests, and Three Generations activities.</li>
            <li>Memories marked <strong>Private</strong> are visible only to the contributor — circle admins cannot read, edit, or publish them.</li>
            <li>Memories marked <strong>Selected members</strong> are visible only to the contributor and the specific members they pick.</li>
            <li>Forwarding a voice note in Voice Chains copies only the single message you choose, never unrelated private messages.</li>
          </ul>
        </section>

        <section className="card-surface space-y-3 p-5 sm:p-6">
          <h2 className="text-xl font-bold text-ink">How AI and calls work</h2>
          <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-ink-soft sm:text-[15px]">
            <li>Voice notes, documents, and Ask BaatLoop questions are processed through Sarvam AI on our backend to transcribe, translate, synthesize optional translated audio, extract facts, and answer questions grounded in your saved memories.</li>
            <li>Original voice recordings are always preserved alongside translations. BaatLoop never clones a family member's voice.</li>
            <li>In-app audio/video calls run via LiveKit Cloud and are never automatically listened to, transcribed, or recorded.</li>
            <li>Nothing is added permanently to Family Memories without explicit user approval.</li>
          </ul>
        </section>

        <section className="card-surface space-y-3 p-5 sm:p-6">
          <h2 className="text-xl font-bold text-ink">Your data controls</h2>
          <p className="text-sm leading-relaxed text-ink-soft sm:text-[15px]">
            You can export your profile, settings, and circles as JSON from <strong>Settings → Download my data</strong>, delete individual messages, memories, documents, and chat sessions anytime, or leave a family circle from the Family Circle page.
          </p>
        </section>
      </main>
    </div>
  );
}
