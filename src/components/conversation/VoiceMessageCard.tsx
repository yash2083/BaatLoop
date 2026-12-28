import { Link } from "@tanstack/react-router";
import { BookHeart, Forward, Headphones, Mic, Reply, RotateCw, ShieldCheck, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { FamilyAvatar } from "@/components/family/FamilyAvatar";
import { StatusBadge } from "@/components/feedback/StatusBadge";
import { Button } from "@/components/ui/button";
import { friendlyError } from "@/lib/api/client";
import { formatWhen } from "@/lib/format";
import { languageName } from "@/lib/languages";
import { cn } from "@/lib/utils";
import { service } from "@/services";
import { isProcessing } from "@/services/queries";
import type { ConversationMessage, LanguageCode } from "@/types";
import { AudioPlayer } from "./AudioPlayer";
import { GenerateAudioButton, OnDemandTranslateControl } from "./OnDemandTranslateControl";
import { ProcessingStatus } from "./ProcessingStatus";
import { ReactionBar } from "./ReactionBar";
import { TranscriptDisclosure } from "./TranscriptDisclosure";
import { TranslationPanel } from "./TranslationPanel";

export function VoiceMessageCard({
  message,
  viewerLanguage,
  isOwn,
  playbackSpeed,
  retrying,
  onReply,
  onRetry,
}: {
  message: ConversationMessage;
  viewerLanguage: LanguageCode;
  isOwn: boolean;
  playbackSpeed: number;
  retrying: boolean;
  onReply: (message: ConversationMessage) => void;
  onRetry: (message: ConversationMessage) => void;
}) {
  const [variant, setVariant] = useState<"original" | "translated">("original");
  const [selectedLang, setSelectedLang] = useState<LanguageCode | null>(null);
  const [flaggedLangs, setFlaggedLangs] = useState<string[]>([]);

  const source = languageName(message.sourceLanguage);
  const translation =
    (selectedLang ? message.translations.find((t) => t.languageCode === selectedLang) : null) ??
    message.translations.find((t) => t.languageCode === viewerLanguage) ??
    message.translations[message.translations.length - 1] ??
    null;
  const translatedAudio = translation?.audioUrl ?? null;
  const processing = isProcessing(message);
  const who = isOwn ? "you" : message.sender.displayName;
  const playingTranslated = variant === "translated" && translatedAudio !== null && translation !== null;

  return (
    <article
      className={cn("card-surface p-4 sm:p-5", isOwn && "border-terracotta/30 bg-terracotta-soft/40")}
      aria-label={`Voice message from ${who}`}
    >
      <header className="flex items-start gap-3">
        <FamilyAvatar name={message.sender.displayName} src={message.sender.avatarUrl} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-ink">{isOwn ? "You" : message.sender.displayName}</p>
          <p className="text-xs text-meta">{formatWhen(message.createdAt)}</p>
        </div>
        <StatusBadge tone="brand" icon={Mic}>
          Original · {source}
        </StatusBadge>
      </header>

      <div className="mt-4 space-y-3">
        {message.originalAudioUrl ? (
          <div className="rounded-xl bg-surface-warm p-3.5">
            {translatedAudio && translation ? (
              <div
                className="mb-3 grid grid-cols-2 gap-1 rounded-lg bg-card p-1"
                role="group"
                aria-label="Choose which audio to listen to"
              >
                <button
                  type="button"
                  aria-pressed={variant === "original"}
                  onClick={() => setVariant("original")}
                  className={cn(
                    "min-h-11 cursor-pointer rounded-md px-2 text-sm font-semibold transition-colors duration-150",
                    variant === "original" ? "bg-terracotta-soft text-terracotta-dark" : "text-ink-soft hover:bg-secondary",
                  )}
                >
                  Original voice
                </button>
                <button
                  type="button"
                  aria-pressed={variant === "translated"}
                  onClick={() => setVariant("translated")}
                  className={cn(
                    "inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 text-sm font-semibold transition-colors duration-150",
                    variant === "translated" ? "bg-sage-soft text-sage-deep" : "text-ink-soft hover:bg-secondary",
                  )}
                >
                  <Headphones className="size-4 shrink-0" aria-hidden="true" />
                  Listen in {translation.languageLabel}
                </button>
              </div>
            ) : null}
            <p className="mb-2 text-xs font-semibold tracking-wide text-ink-soft uppercase">
              {playingTranslated
                ? `${translation.languageLabel} audio · AI-generated voice`
                : `Original audio · ${source}`}
            </p>
            {playingTranslated ? (
              <AudioPlayer
                key={`translated-${translation.languageCode}-${translatedAudio}`}
                src={translatedAudio}
                durationSec={translation.audioDurationSec ?? message.durationSec ?? 0}
                label={`${translation.languageLabel} translated audio of the message from ${who}`}
                seed={`${message.id}-t-${translation.languageCode}`}
                speed={playbackSpeed}
                tone="sage"
              />
            ) : (
              <AudioPlayer
                key="original"
                src={message.originalAudioUrl}
                durationSec={message.durationSec ?? 0}
                label={`Original ${source} audio from ${who}`}
                seed={message.id}
                speed={playbackSpeed}
              />
            )}
          </div>
        ) : null}

        {message.textBody ? <p className="text-base text-ink">{message.textBody}</p> : null}

        {processing ? <ProcessingStatus status={message.processingStatus} /> : null}

        {message.processingStatus === "failed" ? (
          <div className="rounded-xl bg-danger-soft p-3.5" role="status">
            <p className="flex items-start gap-2 text-sm font-semibold text-ink">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-sage-deep" aria-hidden="true" />
              Your original message is safe, but we couldn't prepare the translation.
            </p>
            <Button
              variant="outline"
              size="sm"
              className="mt-3 h-11"
              disabled={retrying}
              onClick={() => onRetry(message)}
            >
              <RotateCw className={cn(retrying && "animate-spin")} aria-hidden="true" />
              {retrying ? "Retrying…" : "Retry translation"}
            </Button>
          </div>
        ) : null}

        <Button asChild variant="ghost" size="sm" className="h-11 text-ink-soft hover:text-ink">
          <Link to="/app/chains" search={{ conversationId: message.conversationId }}>
            <Forward aria-hidden="true" />
            Forward
          </Link>
        </Button>
        {message.originalTranscript ? (
          <TranscriptDisclosure transcript={message.originalTranscript} languageName={source} />
        ) : null}

        {message.translations.length > 1 ? (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Available translations">
            {message.translations.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={translation?.languageCode === t.languageCode}
                onClick={() => setSelectedLang(t.languageCode)}
                className={cn(
                  "min-h-9 cursor-pointer rounded-full px-3 text-xs font-semibold transition-colors",
                  translation?.languageCode === t.languageCode
                    ? "bg-sage-soft text-sage-deep"
                    : "bg-secondary text-ink-soft hover:text-ink",
                )}
              >
                {t.languageLabel}
              </button>
            ))}
          </div>
        ) : null}

        {translation && translation.status === "ready" ? (
          <TranslationPanel
            languageLabel={translation.languageLabel}
            text={translation.translatedText}
            flagged={flaggedLangs.includes(translation.languageCode)}
            onFlag={() => {
              service
                .flagTranslation(message.id, translation.languageCode)
                .then(() => {
                  setFlaggedLangs((prev) => [...prev, translation.languageCode]);
                  toast.success("Thanks — translation flagged for review");
                })
                .catch((error: unknown) => toast.error("Could not flag translation", { description: friendlyError(error) }));
            }}
          >
            {!translatedAudio ? (
              <GenerateAudioButton
                messageId={message.id}
                conversationId={message.conversationId}
                languageCode={translation.languageCode}
                languageLabel={translation.languageLabel}
              />
            ) : null}
          </TranslationPanel>
        ) : null}

        {message.processingStatus === "partial" && translation ? (
          <div className="rounded-xl bg-ochre-soft p-3.5" role="status">
            <p className="flex items-start gap-2 text-sm font-semibold text-ink">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              We couldn't create the {translation.languageLabel} audio. The original voice and the written
              translation are ready.
            </p>
            <Button
              variant="outline"
              size="sm"
              className="mt-3 h-11"
              disabled={retrying}
              onClick={() => onRetry(message)}
            >
              <RotateCw className={cn(retrying && "animate-spin")} aria-hidden="true" />
              {retrying ? "Retrying…" : `Retry ${translation.languageLabel} audio`}
            </Button>
          </div>
        ) : null}
      </div>

      <footer className="mt-3 flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" className="h-11 text-ink" onClick={() => onReply(message)}>
          <Reply aria-hidden="true" />
          Reply
        </Button>
        <OnDemandTranslateControl
          message={message}
          defaultTarget={viewerLanguage}
          onTranslated={(lang) => setSelectedLang(lang)}
        />
        <Button asChild variant="ghost" size="sm" className="h-11 text-ink-soft hover:text-ink">
          <Link to="/app/chains" search={{ conversationId: message.conversationId }}>
            <Forward aria-hidden="true" />
            Forward
          </Link>
        </Button>
        {message.originalTranscript ? (
          <Button
            variant="ghost"
            size="sm"
            className="h-11 text-ink-soft hover:text-ink"
            onClick={() => {
              service
                .proposeMemoryFromMessage(message.id)
                .then(() => toast.success("Saved as pending memory — review & approve in Family Memories"))
                .catch((err: unknown) => toast.error("Could not save memory", { description: friendlyError(err) }));
            }}
          >
            <BookHeart aria-hidden="true" />
            Save memory
          </Button>
        ) : null}
        <ReactionBar
          messageId={message.id}
          conversationId={message.conversationId}
          {...(message.reactions ? { reactions: message.reactions } : {})}
        />
      </footer>
    </article>
  );
}
