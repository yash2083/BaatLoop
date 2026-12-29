import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { BookHeart, Loader2, Sparkle, Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/feedback/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { friendlyError } from "@/lib/api/client";
import { service } from "@/services";
import type { ExtractedFields, FamilyDocument } from "@/types";

const EMPTY: ExtractedFields = { eventName: "", date: "", time: "", location: "" };

export function ExtractedFieldsReview({ document, onDone }: { document: FamilyDocument; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [fields, setFields] = useState<ExtractedFields>(document.extracted ?? EMPTY);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["documents"] });

  const save = useMutation({
    mutationFn: () => service.saveDocumentFields(document.id, fields),
    onSuccess: async () => {
      await refresh();
      toast.success("Details saved");
      onDone();
    },
    onError: (error) => toast.error("Couldn't save", { description: friendlyError(error) }),
  });
  const remove = useMutation({
    mutationFn: () => service.deleteDocument(document.id),
    onSuccess: async () => {
      await refresh();
      toast.success("Document deleted");
      onDone();
    },
    onError: (error) => toast.error("Couldn't delete", { description: friendlyError(error) }),
  });

  const field = (key: keyof ExtractedFields, label: string, type = "text") => (
    <div>
      <Label htmlFor={`field-${key}`}>{label}</Label>
      <Input
        id={`field-${key}`}
        type={type}
        className="mt-1.5"
        value={fields[key]}
        onChange={(e) => setFields((f) => ({ ...f, [key]: e.target.value }))}
      />
    </div>
  );

  return (
    <div className="space-y-5">
      <section aria-labelledby="original-doc">
        <h3 id="original-doc" className="text-xs font-semibold tracking-wide text-ink-soft uppercase">
          Original document
        </h3>
        <p className="mt-1.5 rounded-xl border border-border bg-surface-warm p-3.5 text-sm text-ink">
          {document.name}
          {document.downloadUrl ? (
            <a
              href={document.downloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 block font-medium text-terracotta-dark underline underline-offset-2"
            >
              Open original document
            </a>
          ) : (
            <span className="block text-muted-foreground">Original file preview isn't available for this item yet.</span>
          )}
        </p>
      </section>

      {document.parsedText ? (
        <section aria-labelledby="parsed-doc">
          <h3 id="parsed-doc" className="text-xs font-semibold tracking-wide text-ink-soft uppercase">
            Text we read from it
          </h3>
          <p className="mt-1.5 rounded-xl border border-border p-3.5 text-[15px] whitespace-pre-line text-ink">
            {document.parsedText}
          </p>
        </section>
      ) : null}

      {document.extracted ? (
        <section className="rounded-xl border border-sage/40 bg-sage-soft p-4" aria-labelledby="extracted-doc">
          <h3 id="extracted-doc" className="flex items-center gap-1.5 text-sm font-bold text-ink">
            <Sparkle className="size-4" aria-hidden="true" />
            AI extracted — review before saving
          </h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">{field("eventName", "Event name")}</div>
            {field("date", "Date")}
            {field("time", "Time")}
            <div className="sm:col-span-2">{field("location", "Location")}</div>
          </div>
        </section>
      ) : null}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
        <Button variant="outline" className="text-destructive" disabled={remove.isPending} onClick={() => setConfirmDelete(true)}>
          <Trash2 aria-hidden="true" />
          Delete original
        </Button>
        {document.extracted ? (
          <Button disabled={save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            Confirm and save
          </Button>
        ) : null}
      </div>

      {document.parsedText ? (
        <section className="rounded-xl border border-border bg-surface-warm p-3.5" aria-label="Use this document in BaatLoop">
          <p className="text-xs font-semibold tracking-wide text-ink-soft uppercase">Use this document</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button asChild size="sm">
              <Link to="/app/ask" search={{ documentId: document.id }}>
                <Sparkles aria-hidden="true" />
                Chat with this document
              </Link>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="bg-card"
              onClick={() => {
                service
                  .proposeMemoryFromDocument(document.id)
                  .then(() => {
                    void queryClient.invalidateQueries({ queryKey: ["memories", document.circleId] });
                    toast.success("Proposed a pending memory — review it in Family Memories");
                  })
                  .catch((err) => toast.error("Could not extract memory", { description: friendlyError(err) }));
              }}
            >
              <BookHeart aria-hidden="true" />
              Save to Family Memory
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="bg-card"
              onClick={() => {
                service
                  .createQuest(document.circleId, {
                    title: `Story behind ${document.name.slice(0, 60)}`,
                    description: (document.parsedText ?? "").slice(0, 260),
                    category: "family_traditions",
                    questType: "group",
                    difficulty: "medium",
                  })
                  .then(() => toast.success("Created a Family Quest from this document"))
                  .catch((err) => toast.error("Could not create quest", { description: friendlyError(err) }));
              }}
            >
              Family Quest
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="bg-card"
              onClick={() => {
                service
                  .createThreeGenActivity(document.circleId, {
                    question: `What memory does “${document.extracted?.eventName || document.name}” bring back for you?`,
                    category: "family_traditions",
                    allowPartialComparison: true,
                  })
                  .then(() => toast.success("Created a Three Generations activity"))
                  .catch((err) => toast.error("Could not create activity", { description: friendlyError(err) }));
              }}
            >
              Three Generations
            </Button>
          </div>
        </section>
      ) : null}

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete this document?"
        description={`“${document.name}” will be removed from the family library for everyone.`}
        confirmLabel="Delete"
        onConfirm={() => remove.mutate()}
      />
    </div>
  );
}
