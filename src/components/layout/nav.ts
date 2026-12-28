import { BookOpen, CalendarHeart, Home, MessageCircle, Users } from "lucide-react";

export const MAIN_NAV = [
  { to: "/app/home", label: "Home", icon: Home },
  { to: "/app/conversations", label: "Conversations", icon: MessageCircle },
  { to: "/app/family", label: "Family", icon: Users },
  { to: "/app/challenge", label: "Reconnect Challenge", icon: CalendarHeart },
  { to: "/app/library", label: "Family Library", icon: BookOpen },
] as const;

const TITLES: [string, string][] = [
  ["/app/home", "Home"],
  ["/app/conversations", "Conversations"],
  ["/app/record", "Record a message"],
  ["/app/family", "Family"],
  ["/app/challenge", "Reconnect Challenge"],
  ["/app/library", "Family Library"],
  ["/app/settings", "Settings"],
  ["/app/admin", "Circle admin"],
];

export function titleForPath(pathname: string): string {
  return TITLES.find(([prefix]) => pathname.startsWith(prefix))?.[1] ?? "BaatLoop";
}
