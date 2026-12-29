import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Loader2, MailX, Users } from "lucide-react";
import { toast } from "sonner";
import { Logo } from "@/components/brand/Logo";
import { FamilyAvatarGroup } from "@/components/family/FamilyAvatar";
import { EmptyState } from "@/components/feedback/EmptyState";
import { ErrorState } from "@/components/feedback/ErrorState";
import { SkeletonCard } from "@/components/feedback/SkeletonCard";
import { DemoBadge } from "@/components/layout/DemoBadge";
import { Button } from "@/components/ui/button";
import { updateSession, useSession } from "@/features/session/session";
import { friendlyError } from "@/lib/api/client";
import { pageMeta } from "@/lib/seo";
import { service } from "@/services";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LanguageSelect } from "@/components/feedback/LanguageSelect";

export const Route = createFileRoute("/invite/$token")({
  ssr: false,
  head: () => ({
    meta: [...pageMeta("You're invited", "Join your family's circle on BaatLoop."), { name: "robots", content: "noindex" }],
  }),
  component: InvitePage,
});

function InvitePage() {
  const { token } = Route.useParams();
  const session = useSession();
  const navigate = useNavigate();
  const preview = useQuery({ queryKey: ["invite-preview", token], queryFn: () => service.getInvitePreview(token) });
  const needsSetup = Boolean(session) && !session?.onboarded;
  const [name, setName] = useState(session?.displayName ?? "");
  const [language, setLanguage] = useState("en-IN");
  const accept = useMutation({
    mutationFn: async () => {
      if (needsSetup) {
        const profile = { displayName: name.trim(), interfaceLanguage: language, preferredSpokenLanguage: language };
        await service.updateProfile(profile);
        updateSession(profile);
      }
      return service.acceptInvite(token);
    },
    onSuccess: (circle) => {
      updateSession({ onboarded: true, circleId: circle.id });
      toast.success(`Welcome to ${circle.name}`);
      void navigate({ to: "/app/home" });
    },
    onError: (error) => toast.error("Couldn't join", { description: friendlyError(error) }),
  });

  return (
    <div className="flex min-h-dvh flex-col items-center bg-background px-4 py-8 sm:justify-center">
      <div className="flex w-full max-w-md items-center justify-between">
        <Link to="/" className="rounded-lg" aria-label="BaatLoop home">
          <Logo />
        </Link>
        <DemoBadge />
      </div>
      <main className="mt-6 w-full max-w-md">
        {preview.isLoading ? <SkeletonCard /> : null}
        {preview.isError ? <ErrorState error={preview.error} onRetry={() => void preview.refetch()} /> : null}
        {preview.data && !preview.data.valid ? (
          <EmptyState
            icon={MailX}
            title="This invite link no longer works"
            description="It may have expired or been switched off. Ask your relative to send a new one."
            action={
              <Button asChild variant="outline">
                <Link to="/">Back to BaatLoop</Link>
              </Button>
            }
          />
        ) : null}
        {preview.data?.valid ? (
          <div className="card-surface p-6 text-center sm:p-8">
            <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-terracotta-soft text-terracotta-dark">
              <Users className="size-6" aria-hidden="true" />
            </span>
            <p className="mt-4 text-muted-foreground">{preview.data.invitedBy} invited you to join</p>
            <h1 className="mt-1 text-3xl font-extrabold text-ink">{preview.data.circleName}</h1>
            <div className="mt-4 flex flex-col items-center gap-2">
              <FamilyAvatarGroup names={preview.data.memberNames} size="md" />
              <p className="text-sm text-muted-foreground">
                {preview.data.memberNames.join(", ")} {preview.data.memberNames.length === 1 ? "is" : "are"} already here.
              </p>
            </div>
            {needsSetup ? (
              <div className="mt-6 space-y-4 text-left">
                <div>
                  <Label htmlFor="invite-name">What does your family call you?</Label>
                  <Input id="invite-name" className="mt-1.5" value={name} onChange={(e) => setName(e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="invite-language">I prefer to speak and listen in</Label>
                  <div className="mt-1.5">
                    <LanguageSelect id="invite-language" value={language} onChange={setLanguage} />
                  </div>
                </div>
              </div>
            ) : null}
            {session ? (
              <Button size="lg" className="mt-6 w-full" disabled={accept.isPending || (needsSetup && name.trim().length < 2)} onClick={() => accept.mutate()}>
                {accept.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                Join {preview.data.circleName}
              </Button>
            ) : (
              <div className="mt-6 space-y-3">
                <Button asChild size="lg" className="w-full">
                  <Link to="/auth" search={{ mode: "signup", invite: token }}>
                    Create an account to join
                  </Link>
                </Button>
                <Button asChild variant="outline" size="lg" className="w-full">
                  <Link to="/auth" search={{ mode: "login", invite: token }}>
                    I already have an account
                  </Link>
                </Button>
              </div>
            )}
            <p className="mt-4 text-sm text-muted-foreground">You'll only join when you press the button above.</p>
          </div>
        ) : null}
      </main>
    </div>
  );
}
