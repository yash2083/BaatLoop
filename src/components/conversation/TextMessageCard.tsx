import { BookHeart, ChevronDown, Languages, Paperclip, Reply, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { FamilyAvatar } from "@/components/family/FamilyAvatar";
import { ConfirmDialog } from "@/components/feedback/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { friendlyError } from "@/lib/api/client";
import { formatWhen } from "@/lib/format";
import { languageName } from "@/lib/languages";
import { cn } from "@/lib/utils";
import { service } from "@/services";
import type { ConversationMessage, LanguageCode } from "@/types";
import { AudioPlayer } from "./AudioPlayer";
import { GenerateAudioButton, OnDemandTranslateControl } from "./OnDemandTranslateControl";
import { ReactionBar } from "./ReactionBar";
import { TranslationPanel } from "./TranslationPanel";

export function TextMessageCard({
  message,
  viewerLanguage,
  isOwn,
  canDelete = false,
  playbackSpeed,
  onReply,
  onDelete,
}: {
  message: ConversationMessage;
  viewerLanguage: LanguageCode;
  isOwn: boolean;
  canDelete?: boolean;
  playbackSpeed: number;
  onReply: (message: ConversationMessage) => void;
  onDelete?: (message: ConversationMessage) => void;
}) {
  const [open, setOpen] = useState(false);
  const [selectedLang, setSelectedLang] = useState<LanguageCode | null>(null);
  const [flaggedLangs, setFlaggedLangs] = useState<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const source = languageName(message.sourceLanguage);
  const readyTranslations = message.translations.filter((t) => t.status === "ready");
  const translation =
    (selectedLang ? readyTranslations.find((t) => t.languageCode === selectedLang) : null) ??
    readyTranslations.find((t) => t.languageCode === viewerLanguage) ??
    readyTranslations[readyTranslations.length - 1] ??
    null;
  // Show inline when in another language OR when the user explicitly translated this message on demand.
  const showInline = translation !== null && (selectedLang !== null || (!isOwn && message.sourceLanguage !== viewerLanguage));

  const renderPanel = () => {
    if (!translation) return null;
    return (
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
        {translation.audioUrl ? (
          <div className="mt-2.5 rounded-lg bg-card p-2.5">
            <p className="mb-1.5 text-[11px] font-semibold tracking-wide text-sage-deep uppercase">
              {translation.languageLabel} audio · AI-generated voice
            </p>
            <AudioPlayer
              key={translation.audioUrl}
              src={translation.audioUrl}
              durationSec={translation.audioDurationSec ?? 4}
              label={`${translation.languageLabel} audio for message from ${isOwn ? "you" : message.sender.displayName}`}
              seed={`${message.id}-${translation.languageCode}`}
              speed={playbackSpeed}
              tone="sage"
            />
          </div>
        ) : (
          <GenerateAudioButton
            messageId={message.id}
            conversationId={message.conversationId}
            languageCode={translation.languageCode}
            languageLabel={translation.languageLabel}
          />
        )}
      </TranslationPanel>
    );
  };

  return (
    <article
      className={cn("card-surface p-4 sm:p-5", isOwn && "border-terracotta/30 bg-terracotta-soft/40")}
      aria-label={`Message from ${isOwn ? "you" : message.sender.displayName}`}
    >
      <header className="flex items-center gap-3">
        <FamilyAvatar name={message.sender.displayName} src={message.sender.avatarUrl} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-ink">{isOwn ? "You" : message.sender.displayName}</p>
          <p className="text-xs text-meta">{formatWhen(message.createdAt)}</p>
        </div>
      </header>

      <div className="mt-3 space-y-3">
        {message.forwardedFromMessageId || message.chainNote ? (
          <div className="rounded-xl bg-ochre-soft/70 px-3 py-2 text-xs text-ink">
            {message.forwardedFromMessageId ? <span className="font-semibold">Forwarded message</span> : null}
            {message.chainNote && message.chainNote !== message.textBody ? (
              <p className="mt-0.5 text-sm">“{message.chainNote}”</p>
            ) : null}
          </div>
        ) : null}
        <div>
          {translation ? (
            <p className="text-xs font-semibold tracking-wide text-ink-soft uppercase">Original · {source}</p>
          ) : null}
          <p className="mt-1 text-base leading-relaxed break-words text-ink">{message.textBody}</p>
        </div>
        {message.attachmentName ? (
          <p className="inline-flex max-w-full items-center gap-2 rounded-lg bg-secondary px-3 py-2 text-sm text-ink">
            <Paperclip className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{message.attachmentName}</span>
          </p>
        ) : null}

        {readyTranslations.length > 1 ? (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Available translations">
            {readyTranslations.map((t) => (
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

        {translation && showInline ? renderPanel() : null}

        {translation && !showInline ? (
          <Collapsible open={open} onOpenChange={setOpen}>
            <CollapsibleTrigger className="-ml-2 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 text-sm font-semibold text-ink hover:bg-secondary">
              <Languages className="size-4" aria-hidden="true" />
              {open ? "Hide" : "Show"} {translation.languageLabel} translation
              <ChevronDown
                className={cn("size-4 transition-transform duration-200", open && "rotate-180")}
                aria-hidden="true"
              />
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-1">{renderPanel()}</CollapsibleContent>
          </Collapsible>
        ) : null}
      </div>

      <footer className="mt-2 flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" className="h-11 text-ink" onClick={() => onReply(message)}>
          <Reply aria-hidden="true" />
          Reply
        </Button>
        <OnDemandTranslateControl
          message={message}
          defaultTarget={viewerLanguage}
          onTranslated={(lang) => {
            setSelectedLang(lang);
            setOpen(true);
          }}
        />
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
        {canDelete && onDelete ? (
          <Button
            variant="ghost"
            size="sm"
            className="h-11 text-ink-soft hover:text-destructive"
            onClick={() => setConfirmDelete(true)}
            aria-label="Delete message"
          >
            <Trash2 aria-hidden="true" />
            Delete
          </Button>
        ) : null}
        <ReactionBar
          messageId={message.id}
          conversationId={message.conversationId}
          {...(message.reactions ? { reactions: message.reactions } : {})}
        />
      </footer>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete this message?"
        description="This removes the message from the conversation for everyone."
        confirmLabel="Delete"
        onConfirm={() => onDelete?.(message)}
      />
    </article>
  );
}
