import { CircleCheck, FileAudio, FileImage, FileText, FileVideo, Loader2, TriangleAlert } from "lucide-react";
import { StatusBadge } from "@/components/feedback/StatusBadge";
import { formatDate } from "@/lib/format";
import type { FamilyDocument } from "@/types";

const ICONS = { pdf: FileText, text: FileText, image: FileImage, audio: FileAudio, video: FileVideo } as const;
const TYPE_LABEL = { pdf: "PDF", text: "Document", image: "Image", audio: "Audio", video: "Video" } as const;

export function MediaLibraryCard({ document, onOpen }: { document: FamilyDocument; onOpen: () => void }) {
  const Icon = ICONS[document.fileType];
  return (
    <button
      type="button"
      onClick={onOpen}
      className="card-surface flex w-full cursor-pointer items-start gap-3 p-4 text-left transition-colors duration-150 hover:border-terracotta/50"
    >
      <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-secondary text-ink">
        <Icon className="size-6" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold text-ink">{document.name}</span>
        <span className="block truncate text-sm text-muted-foreground">
          {TYPE_LABEL[document.fileType]} · {document.uploadedBy} · {formatDate(document.createdAt)}
        </span>
        <span className="mt-2 block">
          {document.status === "processing" ? (
            <StatusBadge tone="info" icon={Loader2} className="[&_svg]:animate-spin">
              Reading the document…
            </StatusBadge>
          ) : document.status === "failed" ? (
            <StatusBadge tone="danger" icon={TriangleAlert}>
              Couldn't read — original kept
            </StatusBadge>
          ) : document.extracted && !document.reviewed ? (
            <StatusBadge tone="warning" icon={TriangleAlert}>
              Needs your review
            </StatusBadge>
          ) : (
            <StatusBadge tone="positive" icon={CircleCheck}>
              Ready
            </StatusBadge>
          )}
        </span>
      </span>
    </button>
  );
}
