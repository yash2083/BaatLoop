import { Link } from "@tanstack/react-router";
import { Crown, Languages, Mic, ShieldCheck, User } from "lucide-react";
import { StatusBadge } from "@/components/feedback/StatusBadge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatWhen } from "@/lib/format";
import { languageLabel } from "@/lib/languages";
import type { FamilyMember, GenerationLabel } from "@/types";
import { FamilyAvatar } from "./FamilyAvatar";

const ROLE = {
  owner: { label: "Owner", icon: Crown, tone: "brand" },
  admin: { label: "Admin", icon: ShieldCheck, tone: "info" },
  member: { label: "Member", icon: User, tone: "neutral" },
} as const;

const GEN_LABELS: { value: GenerationLabel; label: string }[] = [
  { value: "grandparent", label: "Grandparent" },
  { value: "parent", label: "Parent" },
  { value: "young_adult", label: "Young adult" },
  { value: "child", label: "Child" },
  { value: "other", label: "Other" },
];

export function FamilyMemberCard({
  member,
  canEditMeta = false,
  onChangeGeneration,
}: {
  member: FamilyMember;
  canEditMeta?: boolean;
  onChangeGeneration?: (member: FamilyMember, label: GenerationLabel | null) => void;
}) {
  const role = ROLE[member.role];
  const genText = GEN_LABELS.find((g) => g.value === member.generationLabel)?.label;

  return (
    <article className="card-surface flex h-full flex-col gap-4 p-4 sm:p-5">
      <div className="flex items-start gap-4">
        <FamilyAvatar name={member.displayName} src={member.avatarUrl} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="truncate text-lg font-bold text-ink">
              {member.displayName}
              {member.isYou ? <span className="font-medium text-muted-foreground"> (you)</span> : null}
            </h3>
            <StatusBadge tone={role.tone} icon={role.icon}>
              {role.label}
            </StatusBadge>
            {genText ? <StatusBadge tone="neutral">{genText}</StatusBadge> : null}
          </div>
          {member.relationship ? <p className="text-muted-foreground">{member.relationship}</p> : null}
          <p className="mt-2 flex items-center gap-1.5 text-sm text-ink">
            <Languages className="size-4 shrink-0 text-ink-soft" aria-hidden="true" />
            <span className="truncate">Prefers {languageLabel(member.preferredLanguage)}</span>
          </p>
          <p className="mt-1 text-xs text-meta">Last active {formatWhen(member.lastActiveAt).toLowerCase()}</p>
        </div>
      </div>

      {canEditMeta && onChangeGeneration ? (
        <div>
          <label htmlFor={`gen-${member.id}`} className="text-xs font-medium text-ink-soft">
            Generation / life stage (optional, user-selected)
          </label>
          <Select
            value={member.generationLabel ?? "__none__"}
            onValueChange={(v) => onChangeGeneration(member, v === "__none__" ? null : (v as GenerationLabel))}
          >
            <SelectTrigger id={`gen-${member.id}`} className="mt-1 h-10 bg-card">
              <SelectValue placeholder="Choose optional label" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__">Not set</SelectItem>
              {GEN_LABELS.map((g) => (
                <SelectItem key={g.value} value={g.value}>
                  {g.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}

      <div className="mt-auto pt-1">
        <Button asChild variant="outline" className="h-11 w-full sm:w-auto">
          <Link to="/app/record" {...(!member.isYou ? { search: { prompt: `Say hello to ${member.displayName}` } } : {})}>
            <Mic aria-hidden="true" />
            Send voice message
          </Link>
        </Button>
      </div>
    </article>
  );
}
