export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const m = Math.floor(s / 60);
  const rest = s % 60;
  return `${m}:${rest.toString().padStart(2, "0")}`;
}

const timeFmt = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit" });
const dayFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" });

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** "Today, 4:10 pm" / "Tomorrow, 6:00 am" / "Yesterday" / "24 Dec" — for lists and message headers. */
export function formatWhen(iso: string, withTime = true): string {
  const date = new Date(iso);
  const diffDays = Math.round((startOfDay(new Date()) - startOfDay(date)) / 86_400_000);
  const time = timeFmt.format(date);
  if (diffDays === 0) return withTime ? `Today, ${time}` : time;
  if (diffDays === -1) return withTime ? `Tomorrow, ${time}` : "Tomorrow";
  if (diffDays === 1) return withTime ? `Yesterday, ${time}` : "Yesterday";
  return withTime ? `${dayFmt.format(date)}, ${time}` : dayFmt.format(date);
}

export function formatDate(iso: string): string {
  return dayFmt.format(new Date(iso));
}

export function initials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .map((p) => p.replace(/^[^\p{L}\p{N}]+/u, ""))
    .filter(Boolean)
    .slice(0, 2);
  return (
    parts
      .map((p) => (Array.from(p)[0] ?? "").toUpperCase())
      .join("") || "?"
  );
}

export function greetingFor(date: Date): string {
  const h = date.getHours();
  if (h < 5) return "Good evening";
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}
