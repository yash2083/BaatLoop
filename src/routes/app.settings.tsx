import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Download, LogOut, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { FamilyAvatar } from "@/components/family/FamilyAvatar";
import { ConfirmDialog } from "@/components/feedback/ConfirmDialog";
import { LanguageSelect } from "@/components/feedback/LanguageSelect";
import { RouteError, RoutePending } from "@/components/feedback/RouteStates";
import { PageHeader } from "@/components/layout/PageHeader";
import { WhatsAppLinkCard } from "@/components/settings/WhatsAppLinkCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { endSession, updateSession } from "@/features/session/session";
import { useActiveCircle } from "@/hooks/use-circle";
import { friendlyError } from "@/lib/api/client";
import { pageMeta } from "@/lib/seo";
import { DEMO_MODE, service } from "@/services";
import { profileQuery, settingsQuery } from "@/services/queries";
import type { Profile, UserSettings } from "@/types";

export const Route = createFileRoute("/app/settings")({
  loader: async ({ context }) => {
    await Promise.all([
      context.queryClient.ensureQueryData(profileQuery()),
      context.queryClient.ensureQueryData(settingsQuery()),
    ]);
  },
  head: () => ({ meta: pageMeta("Settings", "Your profile, languages, playback, privacy and notifications.") }),
  component: SettingsPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
});

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = `settings-${title.toLowerCase().replace(/[^a-z]+/g, "-")}`;
  return (
    <section className="card-surface p-4 sm:p-6" aria-labelledby={id}>
      <h2 id={id} className="text-xl font-bold text-ink">
        {title}
      </h2>
      <div className="mt-4 space-y-5">{children}</div>
    </section>
  );
}

function ToggleRow({
  id,
  label,
  hint,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-center gap-4">
      <div className="min-w-0">
        <Label htmlFor={id} className="text-[15px]">
          {label}
        </Label>
        {hint ? <p className="text-sm text-muted-foreground">{hint}</p> : null}
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

function SettingsPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { circles } = useActiveCircle();
  const { data: profile } = useSuspenseQuery(profileQuery());
  const { data: settings } = useSuspenseQuery(settingsQuery());
  const [name, setName] = useState(profile.displayName);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const saveProfile = useMutation({
    mutationFn: (patch: Partial<Omit<Profile, "id">>) => service.updateProfile(patch),
    onSuccess: async (next) => {
      queryClient.setQueryData(profileQuery().queryKey, next);
      updateSession({
        displayName: next.displayName,
        interfaceLanguage: next.interfaceLanguage,
        preferredSpokenLanguage: next.preferredSpokenLanguage,
      });
      await queryClient.invalidateQueries({ queryKey: ["members"] });
      toast.success("Saved");
    },
    onError: (error) => toast.error("Couldn't save", { description: friendlyError(error) }),
  });
  const saveSettings = useMutation({
    mutationFn: (patch: Partial<UserSettings>) => service.updateSettings(patch),
    onSuccess: (next) => queryClient.setQueryData(settingsQuery().queryKey, next),
    onError: (error) => toast.error("Couldn't save", { description: friendlyError(error) }),
  });
  const set = (patch: Partial<UserSettings>) => saveSettings.mutate(patch);

  const download = () => {
    const blob = new Blob([JSON.stringify({ profile, settings, circles }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "baatloop-my-data.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success("Your data file is downloading");
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title="Settings" />

      <Section title="Profile">
        <div className="flex items-center gap-4">
          <FamilyAvatar name={name || "You"} size="lg" />
          <p className="text-sm text-muted-foreground">Your initials are shown until photos are available.</p>
        </div>
        <form
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim().length >= 2) saveProfile.mutate({ displayName: name.trim() });
          }}
        >
          <div className="flex-1">
            <Label htmlFor="settings-name">Display name</Label>
            <Input id="settings-name" className="mt-1.5" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <Button type="submit" disabled={saveProfile.isPending || name.trim().length < 2 || name.trim() === profile.displayName}>
            Save name
          </Button>
        </form>
      </Section>

      <Section title="Language">
        <div>
          <Label htmlFor="set-interface">Show the app in</Label>
          <div className="mt-1.5">
            <LanguageSelect
              id="set-interface"
              value={profile.interfaceLanguage}
              onChange={(code) => saveProfile.mutate({ interfaceLanguage: code })}
            />
          </div>
          {DEMO_MODE ? <p className="mt-1.5 text-sm text-muted-foreground">In this demo the app itself stays in English.</p> : null}
        </div>
        <div>
          <Label htmlFor="set-spoken">I prefer to listen and read in</Label>
          <div className="mt-1.5">
            <LanguageSelect
              id="set-spoken"
              value={profile.preferredSpokenLanguage}
              onChange={(code) => saveProfile.mutate({ preferredSpokenLanguage: code })}
            />
          </div>
        </div>
        <div>
          <Label htmlFor="set-outgoing">I usually speak in</Label>
          <div className="mt-1.5">
            <LanguageSelect
              id="set-outgoing"
              value={settings.defaultOutgoingLanguage}
              onChange={(code) => set({ defaultOutgoingLanguage: code })}
            />
          </div>
        </div>
        <div>
          <Label htmlFor="set-style">Translation style</Label>
          <Select value={settings.translationStyle} onValueChange={(v) => set({ translationStyle: v as UserSettings["translationStyle"] })}>
            <SelectTrigger id="set-style" className="mt-1.5">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="natural">Natural — reads the way people talk</SelectItem>
              <SelectItem value="literal">Word for word — closer to the original</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </Section>

      <Section title="Voice and playback">
        <ToggleRow
          id="set-auto-audio"
          label="Create translated audio automatically"
          hint="So you can listen, not just read, in your language."
          checked={settings.autoTranslatedAudio}
          onChange={(v) => set({ autoTranslatedAudio: v })}
        />
        <div>
          <Label htmlFor="set-voice">Voice for translated audio</Label>
          <Select
            value={settings.defaultVoice || "auto"}
            onValueChange={(v) => set({ defaultVoice: v === "auto" ? "" : v })}
          >
            <SelectTrigger id="set-voice" className="mt-1.5">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">Automatic (best voice for language)</SelectItem>
              <SelectItem value="roopa_en_conversational">Roopa — warm conversational (English)</SelectItem>
              <SelectItem value="kavya_hi_conversational">Kavya — warm conversational (Hindi)</SelectItem>
              <SelectItem value="sanchita_en_companion">Sanchita — gentle companion (English)</SelectItem>
              <SelectItem value="roopa_bn_conversational">Roopa — conversational (Bengali)</SelectItem>
              <SelectItem value="simran_en_customer">Simran — clear voice (English)</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label htmlFor="set-speed">Playback speed</Label>
          <Select value={String(settings.playbackSpeed)} onValueChange={(v) => set({ playbackSpeed: Number(v) })}>
            <SelectTrigger id="set-speed" className="mt-1.5">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="0.75">Slower (0.75×)</SelectItem>
              <SelectItem value="1">Normal (1×)</SelectItem>
              <SelectItem value="1.25">A little faster (1.25×)</SelectItem>
              <SelectItem value="1.5">Faster (1.5×)</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </Section>

      <Section title="Privacy and consent">
        <div>
          <Label htmlFor="set-visibility">Who can see my profile details</Label>
          <Select value={settings.profileVisibility} onValueChange={(v) => set({ profileVisibility: v as UserSettings["profileVisibility"] })}>
            <SelectTrigger id="set-visibility" className="mt-1.5">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="circle">Everyone in my circles</SelectItem>
              <SelectItem value="admins">Only circle admins</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <p className="text-[15px] font-medium text-ink">My family circles</p>
          <ul className="mt-2 space-y-2">
            {circles.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 rounded-lg bg-surface-warm px-3.5 py-2.5">
                <span className="truncate font-semibold text-ink">{c.name}</span>
                <span className="shrink-0 text-sm text-ink-soft capitalize">{c.role}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="rounded-xl bg-sage-soft p-3.5 text-sm text-ink">
          BaatLoop never places automated phone calls or clones a voice. Live calls happen only when you start or accept
          them inside your family circle, and call audio is never listened to or recorded automatically.
        </p>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button variant="outline" onClick={download}>
            <Download aria-hidden="true" />
            Download my data
          </Button>
          <Button variant="outline" className="text-destructive" onClick={() => setConfirmDelete(true)}>
            <Trash2 aria-hidden="true" />
            Delete my account
          </Button>
        </div>
      </Section>

      <Section title="Notifications">
        <ToggleRow
          id="set-notify-messages"
          label="New messages"
          checked={settings.notifyNewMessages}
          onChange={(v) => set({ notifyNewMessages: v })}
        />
        <ToggleRow
          id="set-notify-challenge"
          label="Challenge reminders"
          hint="A gentle nudge once a day, at most."
          checked={settings.notifyChallenge}
          onChange={(v) => set({ notifyChallenge: v })}
        />
        <ToggleRow
          id="set-track-score"
          label="Include my activity in Family Connection Score"
          hint="Counts voluntary calls, voice notes, activities, and saved memories — never raw call duration."
          checked={settings.trackConnectionActivity ?? true}
          onChange={(v) => set({ trackConnectionActivity: v })}
        />
        <div>
          <Label htmlFor="set-nudge-freq">Conversation nudges</Label>
          <Select
            value={settings.nudgeFrequency ?? "weekly"}
            onValueChange={(v) => set({ nudgeFrequency: v as NonNullable<UserSettings["nudgeFrequency"]> })}
          >
            <SelectTrigger id="set-nudge-freq" className="mt-1.5">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="daily">Daily — one gentle idea</SelectItem>
              <SelectItem value="weekly">Weekly — once a week</SelectItem>
              <SelectItem value="off">Off — nudges paused</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <ToggleRow
          id="set-quiet"
          label="Quiet hours"
          hint="No notifications during these hours."
          checked={settings.quietHoursEnabled}
          onChange={(v) => set({ quietHoursEnabled: v })}
        />
        {settings.quietHoursEnabled ? (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="set-quiet-from">From</Label>
              <Input id="set-quiet-from" type="time" className="mt-1.5" value={settings.quietFrom} onChange={(e) => set({ quietFrom: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="set-quiet-to">Until</Label>
              <Input id="set-quiet-to" type="time" className="mt-1.5" value={settings.quietTo} onChange={(e) => set({ quietTo: e.target.value })} />
            </div>
          </div>
        ) : null}
      </Section>

      <WhatsAppLinkCard circles={circles} defaultLanguage={profile.preferredSpokenLanguage} />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Button
          variant="outline"
          onClick={() => {
            endSession();
            void navigate({ to: "/" });
          }}
        >
          <LogOut aria-hidden="true" />
          Sign out
        </Button>
        <Link to="/" hash="how-it-works" className="flex min-h-11 items-center text-sm font-semibold text-terracotta-dark underline underline-offset-4">
          About BaatLoop
        </Link>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete your account?"
        description={
          DEMO_MODE
            ? "This is a demo, so there is no real account. Confirming signs you out and clears the sample session on this device."
            : "Your profile and messages will be removed. This can't be undone."
        }
        confirmLabel={DEMO_MODE ? "Clear demo session" : "Delete account"}
        onConfirm={() => {
          if (!DEMO_MODE) {
            // No account-deletion endpoint in the backend contract yet: never pretend it worked.
            toast.error("Account deletion isn't available yet");
            return;
          }
          endSession();
          void navigate({ to: "/" });
        }}
      />
    </div>
  );
}
