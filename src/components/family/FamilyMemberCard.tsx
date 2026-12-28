import { Link } from "@tanstack/react-router";
import { Ban, Crown, Languages, Mic, Phone, Settings2, ShieldCheck, User } from "lucide-react";
import { StatusBadge } from "@/components/feedback/StatusBadge";
import { Button } from "@/components/ui/button";
import { formatWhen } from "@/lib/format";
import { languageLabel } from "@/lib/languages";
import type { FamilyMember } from "@/types";
import { FamilyAvatar } from "./FamilyAvatar";

const ROLE = {
  owner: { label: "Owner", icon: Crown, tone: "brand" },
  admin: { label: "Admin", icon: ShieldCheck, tone: "info" },
  member: { label: "Member", icon: User, tone: "neutral" },
} as const;

export function FamilyMemberCard({
  member,
  canManageCallSettings = false,
  onCall,
  onConfigureCall,
}: {
  member: FamilyMember;
  canManageCallSettings?: boolean;
  onCall?: (member: FamilyMember) => void;
  onConfigureCall?: (member: FamilyMember) => void;
}) {
  const role = ROLE[member.role];
  const cs = member.callSettings;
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
          </div>
          {member.relationship ? <p className="text-muted-foreground">{member.relationship}</p> : null}
          <p className="mt-2 flex items-center gap-1.5 text-sm text-ink">
            <Languages className="size-4 shrink-0 text-ink-soft" aria-hidden="true" />
            <span className="truncate">Prefers {languageLabel(member.preferredLanguage)}</span>
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-meta">
            <span>Last active {formatWhen(member.lastActiveAt).toLowerCase()}</span>
            {cs?.doNotCall ? (
              <StatusBadge tone="danger" icon={Ban}>
                Do not call
              </StatusBadge>
            ) : cs?.hasPhone ? (
              <span className="font-medium text-sage-deep">Phone {cs.phoneMasked}</span>
            ) : null}
          </div>
        </div>
      </div>

      <div className="mt-auto flex flex-wrap gap-2 pt-1">
        {!member.isYou && onCall ? (
          <Button
            type="button"
            className="h-11 flex-1 sm:flex-none"
            disabled={Boolean(cs?.doNotCall)}
            onClick={() => onCall(member)}
          >
            <Phone aria-hidden="true" />
            Call Now
          </Button>
        ) : null}
        <Button asChild variant="outline" className="h-11 flex-1 sm:flex-none">
          <Link to="/app/record">
            <Mic aria-hidden="true" />
            Send Voice Message
          </Link>
        </Button>
        {canManageCallSettings && onConfigureCall ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-11 shrink-0 text-ink-soft"
            aria-label={`Calling settings for ${member.displayName}`}
            onClick={() => onConfigureCall(member)}
          >
            <Settings2 aria-hidden="true" />
          </Button>
        ) : null}
      </div>
    </article>
  );
}
