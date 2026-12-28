import { ChevronDown, Languages, Paperclip, Reply } from "lucide-react";
import { useState } from "react";
import { FamilyAvatar } from "@/components/family/FamilyAvatar";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { formatWhen } from "@/lib/format";
import { languageName } from "@/lib/languages";
import { cn } from "@/lib/utils";
import type { ConversationMessage, LanguageCode } from "@/types";
import { TranslationPanel } from "./TranslationPanel";

export function TextMessageCard({
  message,
  viewerLanguage,
  isOwn,
  onReply,
}: {
  message: ConversationMessage;
  viewerLanguage: LanguageCode;
  isOwn: boolean;
  onReply: (message: ConversationMessage) => void;
}) {
  const [open, setOpen] = useState(false);
  const source = languageName(message.sourceLanguage);
  const translation =
    message.translations.find((t) => t.languageCode === viewerLanguage && t.status === "ready") ??
    message.translations.find((t) => t.status === "ready") ??
    null;
  // A message written in another language shows its translation straight away, under the original.
  const showInline = translation !== null && !isOwn && message.sourceLanguage !== viewerLanguage;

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

        {translation && showInline ? (
          <TranslationPanel languageLabel={translation.languageLabel} text={translation.translatedText} />
        ) : null}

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
            <CollapsibleContent className="mt-1">
              <TranslationPanel languageLabel={translation.languageLabel} text={translation.translatedText} />
            </CollapsibleContent>
          </Collapsible>
        ) : null}
      </div>

      <footer className="mt-2">
        <Button variant="ghost" size="sm" className="h-11 text-ink" onClick={() => onReply(message)}>
          <Reply aria-hidden="true" />
          Reply
        </Button>
      </footer>
    </article>
  );
}
