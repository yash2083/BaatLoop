import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Languages, Loader2, Volume2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { friendlyError } from "@/lib/api/client";
import { LANGUAGES } from "@/lib/languages";
import { service } from "@/services";
import type { ConversationMessage, LanguageCode } from "@/types";

export function OnDemandTranslateControl({
  message,
  defaultTarget,
  onTranslated,
}: {
  message: ConversationMessage;
  defaultTarget: LanguageCode;
  onTranslated?: (languageCode: LanguageCode) => void;
}) {
  const queryClient = useQueryClient();
  const initial =
    defaultTarget !== message.sourceLanguage
      ? defaultTarget
      : message.sourceLanguage === "hi-IN"
        ? "en-IN"
        : "hi-IN";
  const [target, setTarget] = useState<LanguageCode>(initial);
  const [style, setStyle] = useState<"natural" | "codemix">("natural");
  const [open, setOpen] = useState(false);

  const canTranslate = Boolean((message.originalTranscript || message.textBody || "").trim());

  const translate = useMutation({
    mutationFn: () => service.translateMessage(message.id, target, style),
    onSuccess: async (tr) => {
      await queryClient.invalidateQueries({ queryKey: ["messages", message.conversationId] });
      onTranslated?.(tr.languageCode);
      setOpen(false);
    },
    onError: (error) => toast.error("Couldn't translate message", { description: friendlyError(error) }),
  });

  if (!canTranslate) return null;

  if (!open) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-11 text-ink-soft hover:text-ink"
        onClick={() => setOpen(true)}
      >
        <Languages aria-hidden="true" />
        Translate
      </Button>
    );
  }

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface-warm p-2.5">
      <Select value={target} onValueChange={setTarget}>
        <SelectTrigger className="h-10 w-36 bg-card" aria-label="Target language">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {LANGUAGES.filter((l) => l.code !== message.sourceLanguage).map((l) => (
            <SelectItem key={l.code} value={l.code}>
              {l.english}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={style} onValueChange={(v) => setStyle(v as "natural" | "codemix")}>
        <SelectTrigger className="h-10 w-32 bg-card" aria-label="Translation style">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="natural">Accurate</SelectItem>
          <SelectItem value="codemix">Code-mix</SelectItem>
        </SelectContent>
      </Select>
      <Button type="button" size="sm" className="h-10" disabled={translate.isPending} onClick={() => translate.mutate()}>
        {translate.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Languages aria-hidden="true" />}
        {translate.isPending ? "Translating…" : "Translate"}
      </Button>
      <Button type="button" variant="ghost" size="sm" className="h-10" onClick={() => setOpen(false)}>
        Cancel
      </Button>
    </div>
  );
}

export function GenerateAudioButton({
  messageId,
  conversationId,
  languageCode,
  languageLabel,
}: {
  messageId: string;
  conversationId: string;
  languageCode: LanguageCode;
  languageLabel: string;
}) {
  const queryClient = useQueryClient();
  const synth = useMutation({
    mutationFn: () => service.generateAudioVariant(messageId, languageCode),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["messages", conversationId] });
      toast.success(`${languageLabel} audio ready`);
    },
    onError: (error) => toast.error("Couldn't create audio", { description: friendlyError(error) }),
  });

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="mt-2 h-10 bg-card"
      disabled={synth.isPending}
      onClick={() => synth.mutate()}
    >
      {synth.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
      {synth.isPending ? "Generating audio…" : `Listen in ${languageLabel}`}
    </Button>
  );
}
