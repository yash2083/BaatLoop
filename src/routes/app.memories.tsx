import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  BookHeart,
  CheckCircle2,
  FileUp,
  History,
  Loader2,
  Lock,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Users,
  XCircle,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { AudioPlayer } from "@/components/conversation/AudioPlayer";
import { ConfirmDialog } from "@/components/feedback/ConfirmDialog";
import { EmptyState } from "@/components/feedback/EmptyState";
import { RouteError, RoutePending } from "@/components/feedback/RouteStates";
import { StatusBadge } from "@/components/feedback/StatusBadge";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useActiveCircle } from "@/hooks/use-circle";
import { friendlyError } from "@/lib/api/client";
import { languageName } from "@/lib/languages";
import { pageMeta } from "@/lib/seo";
import { cn } from "@/lib/utils";
import { service } from "@/services";
import { membersQuery, memoriesQuery, profileQuery } from "@/services/queries";
import type { FamilyMemory, MemoryCategory, MemoryCitation, MemoryType, MemoryVisibility } from "@/types";

interface MemoriesSearch {
  memoryId?: string;
}

export const Route = createFileRoute("/app/memories")({
  validateSearch: (search: Record<string, unknown>): MemoriesSearch => {
    const out: MemoriesSearch = {};
    if (typeof search["memoryId"] === "string" && search["memoryId"]) out.memoryId = search["memoryId"];
    return out;
  },
  head: () => ({ meta: pageMeta("Family Memories", "Search, review, approve, and protect your family's shared knowledge.") }),
  component: MemoriesPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
});

const CATEGORY_LABELS: Record<MemoryCategory, string> = {
  recipe: "Recipes",
  tradition: "Traditions",
  story: "Stories",
  event: "Events",
  person: "People",
  fact: "Facts",
  document: "Documents",
  other: "Other",
};

const VISIBILITY_LABEL: Record<MemoryVisibility, string> = {
  circle: "Family circle",
  selected: "Selected members",
  private: "Private",
};

const MEMORY_TYPE_LABELS: Record<MemoryType, string> = {
  episodic: "Story",
  semantic: "Fact",
  procedural: "How-to",
};

function MemoriesPage() {
  const { memoryId: initialMemoryId } = Route.useSearch();
  const { circleId } = useActiveCircle();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<"approved" | "pending" | "all">("approved");
  const [catFilter, setCatFilter] = useState<string>("all");
  const [searchQ, setSearchQ] = useState("");
  const [searchResults, setSearchResults] = useState<MemoryCitation[] | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [selected, setSelected] = useState<FamilyMemory | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editContent, setEditContent] = useState("");
  const [editVis, setEditVis] = useState<MemoryVisibility>("circle");
  const [editPermittedIds, setEditPermittedIds] = useState<string[]>([]);

  // Create form state
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [category, setCategory] = useState<MemoryCategory>("recipe");
  const [memoryType, setMemoryType] = useState<MemoryType>("semantic");
  const [visibility, setVisibility] = useState<MemoryVisibility>("circle");
  const [permittedIds, setPermittedIds] = useState<string[]>([]);
  const [origLang, setOrigLang] = useState("en-IN");
  const [origLangInit, setOrigLangInit] = useState(false);

  const profileQ = useQuery(profileQuery());
  useEffect(() => {
    if (!origLangInit && profileQ.data?.preferredSpokenLanguage) {
      setOrigLang(profileQ.data.preferredSpokenLanguage);
      setOrigLangInit(true);
    }
  }, [origLangInit, profileQ.data?.preferredSpokenLanguage]);
  const membersQ = useQuery({ ...membersQuery(circleId), enabled: Boolean(circleId) });
  const myUserId = profileQ.data?.id ?? "";
  const myMember = (membersQ.data ?? []).find((m) => m.id === myUserId);
  const isAdmin = myMember?.role === "owner" || myMember?.role === "admin";
  const otherMembers = (membersQ.data ?? []).filter((m) => m.id !== myUserId);

  const listQuery = useQuery({
    ...memoriesQuery(circleId, {
      ...(catFilter !== "all" ? { category: catFilter } : {}),
      ...(tab !== "all" ? { approvalStatus: tab } : {}),
    }),
    enabled: Boolean(circleId),
  });
  const pendingCountQuery = useQuery({
    ...memoriesQuery(circleId, { approvalStatus: "pending" }),
    enabled: Boolean(circleId),
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["memories", circleId] });

  const create = useMutation({
    mutationFn: () =>
      service.createMemory({
        circleId,
        title: title.trim(),
        content: content.trim(),
        category,
        memoryType,
        visibility,
        ...(visibility === "selected" ? { permittedUserIds: permittedIds } : {}),
        originalLanguage: origLang,
        approveImmediately: true,
      }),
    onSuccess: async () => {
      await invalidate();
      setAddOpen(false);
      setTitle("");
      setContent("");
      setPermittedIds([]);
      toast.success("Memory saved & indexed for Ask BaatLoop");
    },
    onError: (err) => toast.error("Could not save memory", { description: friendlyError(err) }),
  });

  const searchMut = useMutation({
    mutationFn: () =>
      service.searchMemories({
        circleId,
        query: searchQ.trim(),
        ...(catFilter !== "all" ? { category: catFilter as MemoryCategory } : {}),
      }),
    onSuccess: (hits) => setSearchResults(hits),
    onError: (err) => toast.error("Search failed", { description: friendlyError(err) }),
  });

  const approveMut = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: "approve" | "reject" }) =>
      service.approveMemory(id, decision),
    onSuccess: async (updated, vars) => {
      await invalidate();
      setSelected(vars.decision === "approve" ? updated : null);
      toast.success(vars.decision === "approve" ? "Memory approved & indexed" : "Proposal rejected");
    },
    onError: (err) => toast.error("Could not update approval", { description: friendlyError(err) }),
  });

  const updateMut = useMutation({
    mutationFn: () =>
      service.updateMemory(selected!.id, {
        title: editTitle.trim(),
        content: editContent.trim(),
        visibility: editVis,
        ...(editVis === "selected" ? { permittedUserIds: editPermittedIds } : { permittedUserIds: [] }),
      }),
    onSuccess: async (updated) => {
      await invalidate();
      setSelected(updated);
      setEditing(false);
      toast.success("Memory updated & re-indexed");
    },
    onError: (err) => toast.error("Could not update memory", { description: friendlyError(err) }),
  });

  const outdatedMut = useMutation({
    mutationFn: ({ id, next }: { id: string; next: boolean }) => service.updateMemory(id, { isOutdated: next }),
    onSuccess: async (updated) => {
      await invalidate();
      setSelected(updated);
      toast.success(updated.isOutdated ? "Marked as outdated" : "Marked current again");
    },
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => service.deleteMemory(id),
    onSuccess: async () => {
      await invalidate();
      setSelected(null);
      setSearchResults(null);
      toast.success("Memory and search index removed");
    },
    onError: (err) => toast.error("Could not delete memory", { description: friendlyError(err) }),
  });

  const openDetail = async (mem: FamilyMemory) => {
    setSelected(mem);
    setEditTitle(mem.title);
    setEditContent(mem.content);
    setEditVis(mem.visibility);
    setEditPermittedIds(mem.permittedUserIds ?? []);
    setEditing(false);
    try {
      const fresh = await service.getMemory(mem.id);
      setSelected(fresh);
      setEditTitle(fresh.title);
      setEditContent(fresh.content);
      setEditVis(fresh.visibility);
      setEditPermittedIds(fresh.permittedUserIds ?? []);
    } catch {
      // Keep cached summary visible.
    }
  };

  useEffect(() => {
    if (!initialMemoryId) return;
    let cancelled = false;
    service
      .getMemory(initialMemoryId)
      .then((mem) => {
        if (!cancelled) {
          setSelected(mem);
          setEditTitle(mem.title);
          setEditContent(mem.content);
          setEditVis(mem.visibility);
          setEditPermittedIds(mem.permittedUserIds ?? []);
          setEditing(false);
        }
      })
      .catch(() => {
        // Ignore if deleted or no longer accessible.
      });
    return () => {
      cancelled = true;
    };
  }, [initialMemoryId]);

  const toggleId = (list: string[], id: string, checked: boolean) =>
    checked ? Array.from(new Set([...list, id])) : list.filter((x) => x !== id);

  const canManageSelected = Boolean(
    selected && (selected.contributorId === myUserId || (selected.visibility === "circle" && isAdmin)),
  );

  const memories = listQuery.data ?? [];
  const pendingCount = (pendingCountQuery.data ?? []).length;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Family Memories"
        description="Structured recipes, stories, traditions, and documents — approved by your family and searchable in every language."
        action={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link to="/app/library">
                <FileUp aria-hidden="true" />
                Upload document
              </Link>
            </Button>
            <Button onClick={() => setAddOpen(true)}>
              <Plus aria-hidden="true" />
              Add memory
            </Button>
          </div>
        }
      />

      {/* Hybrid semantic search bar */}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (searchQ.trim().length >= 2) searchMut.mutate();
        }}
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-meta" aria-hidden="true" />
          <Input
            id="memory-search"
            name="search"
            type="search"
            aria-label="Search family memories semantically"
            placeholder="Search memories…"
            className="pl-10"
            value={searchQ}
            onChange={(e) => {
              setSearchQ(e.target.value);
              if (!e.target.value.trim()) setSearchResults(null);
            }}
          />
        </div>
        <Button type="submit" disabled={searchQ.trim().length < 2 || searchMut.isPending}>
          {searchMut.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
          Search
        </Button>
      </form>

      {searchMut.isError ? (
        <p className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm text-destructive" role="alert">
          Search failed: {friendlyError(searchMut.error)}
        </p>
      ) : null}

      {/* Search Results */}
      {searchResults ? (
        <section className="card-surface space-y-3 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-ink">
              Semantic matches ({searchResults.length})
            </h2>
            <Button variant="ghost" size="sm" onClick={() => { setSearchResults(null); setSearchQ(""); }}>
              Clear
            </Button>
          </div>
          {searchResults.length === 0 ? (
            <p className="text-sm text-meta">No approved family memories matched that query yet.</p>
          ) : (
            <ul className="grid gap-3 md:grid-cols-2">
              {searchResults.map((hit) => (
                <li key={hit.chunkId}>
                  <button
                    type="button"
                    className="h-full w-full cursor-pointer rounded-xl border border-border bg-background p-3.5 text-left transition-colors hover:border-terracotta"
                    onClick={() => {
                      if (!hit.memoryId) return;
                      service
                        .getMemory(hit.memoryId)
                        .then((mem) => {
                          setSelected(mem);
                          setEditTitle(mem.title);
                          setEditContent(mem.content);
                          setEditVis(mem.visibility);
                          setEditPermittedIds(mem.permittedUserIds ?? []);
                          setEditing(false);
                        })
                        .catch((err) => toast.error("Could not open memory", { description: friendlyError(err) }));
                    }}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge tone="info">{hit.category}</StatusBadge>
                      {hit.pageNumber ? <StatusBadge tone="neutral">Page {hit.pageNumber}</StatusBadge> : null}
                      <span className="tabular ml-auto text-[11px] text-meta">score {hit.score.toFixed(2)}</span>
                    </div>
                    <p className="mt-2 font-bold text-ink">{hit.title}</p>
                    {hit.snippet.trim().toLowerCase() !== hit.title.trim().toLowerCase() ? (
                      <p className="mt-1 line-clamp-3 text-sm text-ink-soft">{hit.snippet}</p>
                    ) : null}
                    <p className="mt-2 text-xs text-meta">
                      by {hit.contributorName} · {languageName(hit.originalLanguage)}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {/* Tabs + category filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2" role="tablist">
          {(["approved", "pending", "all"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={cn(
                "min-h-10 cursor-pointer rounded-full border px-4 text-sm font-semibold transition-colors",
                tab === t ? "border-ink bg-ink text-background" : "border-border bg-card text-ink hover:bg-secondary",
              )}
            >
              {t === "approved" ? "Approved" : t === "pending" ? `Pending review${pendingCount > 0 ? ` (${pendingCount})` : ""}` : "All"}
            </button>
          ))}
        </div>
        <Select value={catFilter} onValueChange={setCatFilter}>
          <SelectTrigger className="h-10 w-44 bg-card" aria-label="Filter by category">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            {(Object.keys(CATEGORY_LABELS) as MemoryCategory[]).map((k) => (
              <SelectItem key={k} value={k}>
                {CATEGORY_LABELS[k]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Memories grid */}
      {memories.length === 0 ? (
        <EmptyState
          icon={BookHeart}
          title={tab === "pending" ? "No memories waiting for review" : "Start preserving family knowledge"}
          description="Save a recipe, story, or tradition — or extract one from any voice note or document."
          action={
            <Button onClick={() => setAddOpen(true)}>
              <Plus aria-hidden="true" />
              Add first memory
            </Button>
          }
        />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {memories.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => void openDetail(m)}
                className="card-surface flex h-full w-full cursor-pointer flex-col gap-3 p-5 text-left transition-colors hover:border-terracotta/50"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone="brand">{CATEGORY_LABELS[m.category] ?? m.category}</StatusBadge>
                  <StatusBadge tone="neutral">{MEMORY_TYPE_LABELS[m.memoryType] ?? m.memoryType}</StatusBadge>
                  <StatusBadge tone={m.visibility === "private" ? "warning" : "neutral"} icon={m.visibility === "private" ? Lock : Users}>
                    {VISIBILITY_LABEL[m.visibility]}
                  </StatusBadge>
                  {m.approvalStatus === "pending" ? <StatusBadge tone="warning">Needs approval</StatusBadge> : null}
                  {m.isOutdated ? <StatusBadge tone="warning" icon={AlertTriangle}>Outdated</StatusBadge> : null}
                </div>
                <h2 className="text-lg font-bold text-ink">{m.title}</h2>
                <p className="line-clamp-3 text-sm leading-relaxed text-ink-soft">{m.content}</p>
                <p className="mt-auto text-xs text-meta">
                  by {m.contributorName} · {languageName(m.originalLanguage)} · {m.sourceType}
                </p>
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* Memory detail modal */}
      <Dialog open={selected !== null} onOpenChange={(o) => !o && setSelected(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          {selected ? (
            <>
              <DialogHeader>
                <DialogTitle>{selected.title}</DialogTitle>
                <DialogDescription>
                  {CATEGORY_LABELS[selected.category]} · {MEMORY_TYPE_LABELS[selected.memoryType] ?? selected.memoryType} · contributed by {selected.contributorName} · v{selected.revisionNumber}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                {selected.sourceAudioUrl ? (
                  <div className="rounded-xl bg-surface-warm p-3">
                    <p className="mb-1.5 text-[11px] font-semibold tracking-wide text-ink-soft uppercase">Original voice source</p>
                    <AudioPlayer src={selected.sourceAudioUrl} durationSec={8} label="Original memory audio" seed={selected.id} />
                  </div>
                ) : null}

                {editing ? (
                  <div className="space-y-3 rounded-xl border border-border p-3.5">
                    <div>
                      <Label htmlFor="mem-edit-title">Title</Label>
                      <Input id="mem-edit-title" className="mt-1" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                    </div>
                    <div>
                      <Label htmlFor="mem-edit-content">Content</Label>
                      <Textarea id="mem-edit-content" rows={4} className="mt-1" value={editContent} onChange={(e) => setEditContent(e.target.value)} />
                    </div>
                    <div>
                      <Label htmlFor="mem-edit-vis">Visibility</Label>
                      <Select value={editVis} onValueChange={(v) => setEditVis(v as MemoryVisibility)}>
                        <SelectTrigger id="mem-edit-vis" className="mt-1">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="circle">Family circle</SelectItem>
                          <SelectItem value="selected">Selected members</SelectItem>
                          <SelectItem value="private">Private (only me)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {editVis === "selected" ? (
                      <div className="space-y-2 rounded-lg bg-surface-warm p-3">
                        <p className="text-xs font-semibold text-ink">Who can view this memory?</p>
                        {otherMembers.length === 0 ? (
                          <p className="text-xs text-meta">No other active members in this circle yet.</p>
                        ) : (
                          otherMembers.map((m) => (
                            <label key={m.id} className="flex items-center gap-2 text-sm text-ink">
                              <Checkbox
                                checked={editPermittedIds.includes(m.id)}
                                onCheckedChange={(c) => setEditPermittedIds((prev) => toggleId(prev, m.id, Boolean(c)))}
                              />
                              <span>{m.displayName}</span>
                            </label>
                          ))
                        )}
                      </div>
                    ) : null}
                    <div className="flex gap-2">
                      <Button size="sm" disabled={updateMut.isPending} onClick={() => updateMut.mutate()}>
                        Save & re-index
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setEditing(false)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="whitespace-pre-line text-sm leading-relaxed text-ink">{selected.content}</p>
                )}

                {selected.facts.length > 0 ? (
                  <div className="rounded-xl bg-sage-soft p-3.5">
                    <p className="text-xs font-semibold tracking-wide text-sage-deep uppercase">Extracted facts & source quotes</p>
                    <ul className="mt-2 space-y-2 text-sm text-ink">
                      {selected.facts.map((f, idx) => (
                        <li key={idx}>
                          <strong>{f.field}:</strong> {f.value}
                          {f.sourceQuote ? <span className="block text-xs text-sage-deep">“{f.sourceQuote}”</span> : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {selected.revisions.length > 0 ? (
                  <div className="rounded-xl bg-surface-warm p-3 text-xs text-ink-soft">
                    <p className="flex items-center gap-1.5 font-semibold text-ink">
                      <History className="size-3.5" aria-hidden="true" />
                      Revision history ({selected.revisions.length})
                    </p>
                    <ul className="mt-1.5 space-y-1">
                      {selected.revisions.map((r) => (
                        <li key={r.id}>
                          Rev {r.revisionNumber}: {r.previousTitle} → {r.newTitle}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {canManageSelected ? (
                  <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                    {selected.approvalStatus === "pending" ? (
                      <>
                        <Button size="sm" disabled={approveMut.isPending} onClick={() => approveMut.mutate({ id: selected.id, decision: "approve" })}>
                          <CheckCircle2 aria-hidden="true" />
                          Approve & index
                        </Button>
                        <Button size="sm" variant="outline" disabled={approveMut.isPending} onClick={() => approveMut.mutate({ id: selected.id, decision: "reject" })}>
                          <XCircle aria-hidden="true" />
                          Reject
                        </Button>
                      </>
                    ) : null}
                    {!editing ? (
                      <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
                        Edit
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => outdatedMut.mutate({ id: selected.id, next: !selected.isOutdated })}
                    >
                      {selected.isOutdated ? "Mark current" : "Mark outdated"}
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      className="ml-auto"
                      disabled={deleteMut.isPending}
                      onClick={() => setConfirmDeleteId(selected.id)}
                    >
                      <Trash2 aria-hidden="true" />
                      Delete
                    </Button>
                  </div>
                ) : null}
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Add memory dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <form
            className="space-y-4"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (title.trim().length >= 2 && content.trim().length >= 2) create.mutate();
            }}
          >
            <DialogHeader>
              <DialogTitle>Add a Family Memory</DialogTitle>
              <DialogDescription>Saved memories are searchable in every language through Ask BaatLoop.</DialogDescription>
            </DialogHeader>
            <div>
              <Label htmlFor="mem-title">Title</Label>
              <Input id="mem-title" className="mt-1" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Nani's Litti Chokha recipe" />
            </div>
            <div>
              <Label htmlFor="mem-content">Memory details</Label>
              <Textarea id="mem-content" rows={4} className="mt-1" value={content} onChange={(e) => setContent(e.target.value)} placeholder="Write the recipe, story, tradition, or family detail exactly as told…" />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="mem-cat">Category</Label>
                <Select value={category} onValueChange={(v) => setCategory(v as MemoryCategory)}>
                  <SelectTrigger id="mem-cat" className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(CATEGORY_LABELS) as MemoryCategory[]).map((k) => (
                      <SelectItem key={k} value={k}>
                        {CATEGORY_LABELS[k]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="mem-type">Memory type</Label>
                <Select value={memoryType} onValueChange={(v) => setMemoryType(v as MemoryType)}>
                  <SelectTrigger id="mem-type" className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="semantic">Semantic (fact / knowledge)</SelectItem>
                    <SelectItem value="episodic">Episodic (story / event)</SelectItem>
                    <SelectItem value="procedural">Procedural (recipe / steps)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="mem-vis">Visibility</Label>
                <Select value={visibility} onValueChange={(v) => setVisibility(v as MemoryVisibility)}>
                  <SelectTrigger id="mem-vis" className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="circle">Family circle</SelectItem>
                    <SelectItem value="selected">Selected members</SelectItem>
                    <SelectItem value="private">Private (only me)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="mem-lang">Original language</Label>
                <Select value={origLang} onValueChange={setOrigLang}>
                  <SelectTrigger id="mem-lang" className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="en-IN">English</SelectItem>
                    <SelectItem value="hi-IN">Hindi</SelectItem>
                    <SelectItem value="kn-IN">Kannada</SelectItem>
                    <SelectItem value="bn-IN">Bengali</SelectItem>
                    <SelectItem value="ta-IN">Tamil</SelectItem>
                    <SelectItem value="te-IN">Telugu</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            {visibility === "selected" ? (
              <div className="space-y-2 rounded-lg bg-surface-warm p-3">
                <p className="text-xs font-semibold text-ink">Who can view this memory?</p>
                {otherMembers.length === 0 ? (
                  <p className="text-xs text-meta">No other active members in this circle yet.</p>
                ) : (
                  otherMembers.map((m) => (
                    <label key={m.id} className="flex items-center gap-2 text-sm text-ink">
                      <Checkbox
                        checked={permittedIds.includes(m.id)}
                        onCheckedChange={(c) => setPermittedIds((prev) => toggleId(prev, m.id, Boolean(c)))}
                      />
                      <span>{m.displayName}</span>
                    </label>
                  ))
                )}
              </div>
            ) : null}
            <DialogFooter>
              <Button type="submit" disabled={title.trim().length < 2 || content.trim().length < 2 || create.isPending}>
                {create.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                Save & index memory
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmDeleteId !== null}
        onOpenChange={(o) => !o && setConfirmDeleteId(null)}
        title="Delete this memory?"
        description="This removes the memory and its search index permanently."
        confirmLabel="Delete memory"
        onConfirm={() => {
          if (confirmDeleteId) deleteMut.mutate(confirmDeleteId);
        }}
      />
    </div>
  );
}
