import { Crown, Languages, ShieldCheck, User } from "lucide-react";
import { StatusBadge } from "@/components/feedback/StatusBadge";
import { formatWhen } from "@/lib/format";
import { languageLabel } from "@/lib/languages";
import type { FamilyMember } from "@/types";
import { FamilyAvatar } from "./FamilyAvatar";

const ROLE = {
  owner: { label: "Owner", icon: Crown, tone: "brand" },
  admin: { label: "Admin", icon: ShieldCheck, tone: "info" },
  member: { label: "Member", icon: User, tone: "neutral" },
} as const;

export function FamilyMemberCard({ member }: { member: FamilyMember }) {
  const role = ROLE[member.role];
  return (
    <article className="card-surface flex items-start gap-4 p-4 sm:p-5">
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
        </div>
        {member.relationship ? <p className="text-muted-foreground">{member.relationship}</p> : null}
        <p className="mt-2 flex items-center gap-1.5 text-sm text-ink">
          <Languages className="size-4 shrink-0 text-ink-soft" aria-hidden="true" />
          <span className="truncate">Prefers {languageLabel(member.preferredLanguage)}</span>
        </p>
        <p className="mt-1 text-xs text-meta">Last active {formatWhen(member.lastActiveAt).toLowerCase()}</p>
      </div>
    </article>
  );
}
