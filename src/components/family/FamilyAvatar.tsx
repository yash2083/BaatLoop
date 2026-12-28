import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";

const PALETTE = [
  "bg-terracotta-soft text-terracotta-dark",
  "bg-sage-soft text-sage-deep",
  "bg-info-soft text-ink",
  "bg-ochre-soft text-ink",
] as const;

const SIZES = {
  sm: "size-8 text-xs",
  md: "size-10 text-sm",
  lg: "size-14 text-lg",
} as const;

function toneFor(name: string): string {
  let sum = 0;
  for (let i = 0; i < name.length; i += 1) sum += name.charCodeAt(i);
  return PALETTE[sum % PALETTE.length] ?? PALETTE[0];
}

export function FamilyAvatar({
  name,
  src,
  size = "md",
  className,
}: {
  name: string;
  src?: string | null | undefined;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-bold ring-2 ring-card",
        SIZES[size],
        toneFor(name),
        className,
      )}
      aria-hidden="true"
    >
      {src ? <img src={src} alt="" className="size-full object-cover" /> : initials(name)}
    </span>
  );
}

export function FamilyAvatarGroup({
  names,
  max = 4,
  size = "sm",
}: {
  names: string[];
  max?: number;
  size?: keyof typeof SIZES;
}) {
  const shown = names.slice(0, max);
  const extra = names.length - shown.length;
  return (
    <span className="inline-flex items-center" role="img" aria-label={`Members: ${names.join(", ")}`}>
      {shown.map((name, i) => (
        <FamilyAvatar key={name} name={name} size={size} className={i > 0 ? "-ml-2" : ""} />
      ))}
      {extra > 0 ? (
        <span
          className={cn(
            "-ml-2 inline-flex items-center justify-center rounded-full bg-secondary font-bold text-ink ring-2 ring-card",
            SIZES[size],
          )}
          aria-hidden="true"
        >
          +{extra}
        </span>
      ) : null}
    </span>
  );
}
