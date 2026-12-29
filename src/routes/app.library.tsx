import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { BookOpen, Loader2, Search, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/feedback/EmptyState";
import { RouteError, RoutePending } from "@/components/feedback/RouteStates";
import { PageHeader } from "@/components/layout/PageHeader";
import { ExtractedFieldsReview } from "@/components/library/ExtractedFieldsReview";
import { MediaLibraryCard } from "@/components/library/MediaLibraryCard";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getSession } from "@/features/session/session";
import { useActiveCircle } from "@/hooks/use-circle";
import { friendlyError } from "@/lib/api/client";
import { pageMeta } from "@/lib/seo";
import { service } from "@/services";
import { documentsQuery } from "@/services/queries";
import type { FamilyDocument } from "@/types";

const TABS = [
  { value: "document", label: "Documents" },
  { value: "media", label: "Voice & Video" },
  { value: "moment", label: "Saved moments" },
] as const;
type Tab = (typeof TABS)[number]["value"];

interface LibrarySearch {
  tab?: Tab;
  q?: string;
  docId?: string;
}

export const Route = createFileRoute("/app/library")({
  validateSearch: (search: Record<string, unknown>): LibrarySearch => {
    const result: LibrarySearch = {};
    const tab = search["tab"];
    const q = search["q"];
    const docId = search["docId"];
    if (tab === "media" || tab === "moment") result.tab = tab;
    if (typeof q === "string" && q) result.q = q;
    if (typeof docId === "string" && docId) result.docId = docId;
    return result;
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(documentsQuery(getSession()?.circleId ?? "")),
  head: () => ({ meta: pageMeta("Family Library", "Keep useful family documents and saved moments in one place.") }),
  component: LibraryPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
});

function LibraryPage() {
  const { tab = "document", q = "", docId } = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const { circleId } = useActiveCircle();
  const { data: documents } = useSuspenseQuery(documentsQuery(circleId));
  const [openId, setOpenId] = useState<string | null>(docId ?? null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const open: FamilyDocument | null = documents.find((d) => d.id === openId) ?? null;

  const upload = useMutation({
    mutationFn: (file: File) => service.uploadDocument(circleId, file),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["documents"] });
      toast.success("Document added", { description: "We're reading it now." });
    },
    onError: (error) => {
      const msg = friendlyError(error);
      toast.error("Upload didn't finish", {
        description: `${msg} Supported: PDF, DOCX, TXT, PNG, JPG, WebP, or TIFF (up to 15 MB).`,
      });
    },
  });

  const needle = q.trim().toLowerCase();
  const inTab = documents.filter((d) => d.category === tab);
  const shown = inTab.filter((d) => !needle || d.name.toLowerCase().includes(needle) || d.uploadedBy.toLowerCase().includes(needle));

  const setSearch = (patch: LibrarySearch) =>
    void navigate({
      to: ".",
      replace: true,
      search: (prev) => {
        const next: LibrarySearch = { ...prev, ...patch };
        if (!next.q) delete next.q;
        if (!next.tab || next.tab === "document") delete next.tab;
        return next;
      },
    });

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Family Library" description="Invitations, recipes, letters and moments worth keeping." />

      <input
        ref={fileRef}
        type="file"
        accept=".pdf,.txt,.docx,image/jpeg,image/png,image/tiff,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) upload.mutate(file);
          e.target.value = "";
        }}
      />

      <Tabs value={tab} onValueChange={(v) => setSearch({ tab: v as Tab })}>
        <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <TabsList className="h-12 w-max">
            {TABS.map((t) => (
              <TabsTrigger key={t.value} value={t.value} className="h-10 px-4 text-[15px]">
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        <TabsContent value={tab} className="mt-0 space-y-4">
          {tab === "document" ? (
            <section className="mt-4 flex flex-col gap-3 rounded-2xl border-2 border-dashed border-border bg-card p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-lg font-bold text-ink">Add a document</h2>
                <p className="text-muted-foreground">A photo, PDF, DOCX, or text file of an invitation, recipe or letter (max 15 MB).</p>
              </div>
              <Button disabled={upload.isPending} onClick={() => fileRef.current?.click()}>
                {upload.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Upload aria-hidden="true" />}
                {upload.isPending ? "Uploading…" : "Choose a file"}
              </Button>
            </section>
          ) : null}

          {inTab.length > 0 ? (
            <div className="relative mt-4">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-meta" aria-hidden="true" />
              <Input
                type="search"
                aria-label="Search the library"
                placeholder="Search the library"
                className="pl-11"
                value={q}
                onChange={(e) => setSearch({ q: e.target.value })}
              />
            </div>
          ) : null}

          <div className="mt-4">
            {inTab.length === 0 ? (
              <EmptyState
                icon={BookOpen}
                title={
                  tab === "document"
                    ? "Keep useful family details in one place. Start with an invitation, recipe or letter."
                    : tab === "media"
                      ? "Voice and video keepsakes aren't available yet."
                      : "No saved moments yet."
                }
                {...(tab === "moment" ? { description: "Messages you choose to keep will appear here." } : {})}
              />
            ) : shown.length === 0 ? (
              <p className="rounded-xl bg-surface-warm p-4 text-ink">Nothing matches “{q}”.</p>
            ) : (
              <ul className="grid gap-3 md:grid-cols-2">
                {shown.map((d) => (
                  <li key={d.id}>
                    <MediaLibraryCard document={d} onOpen={() => setOpenId(d.id)} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </TabsContent>
      </Tabs>

      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpenId(null)}>
        <DialogContent>
          {open ? (
            <>
              <DialogHeader>
                <DialogTitle className="pr-6 break-words">{open.name}</DialogTitle>
                <DialogDescription>
                  {open.status === "processing"
                    ? "We're still reading this document."
                    : open.status === "failed"
                      ? "We couldn't read this document, but the original is safe."
                      : `Added by ${open.uploadedBy}`}
                </DialogDescription>
              </DialogHeader>
              <ExtractedFieldsReview key={`${open.id}-${open.status}`} document={open} onDone={() => setOpenId(null)} />
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
