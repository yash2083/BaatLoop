import { BookHeart, BookOpen, Compass, GitCommitHorizontal, Home, MessageCircle, PhoneCall, Sparkles, Users } from "lucide-react";

export const MAIN_NAV = [
  { to: "/app/home", label: "Home", icon: Home },
  { to: "/app/connect", label: "Connect", icon: PhoneCall },
  { to: "/app/chains", label: "Voice Chains", icon: GitCommitHorizontal },
  { to: "/app/ask", label: "Ask BaatLoop", icon: Sparkles },
  { to: "/app/memories", label: "Family Memories", icon: BookHeart },
  { to: "/app/quests", label: "Family Quests", icon: Compass },
  { to: "/app/three-generations", label: "Three Generations", icon: Users },
  { to: "/app/conversations", label: "Conversations", icon: MessageCircle },
  { to: "/app/family", label: "Family Circle", icon: Users },
  { to: "/app/library", label: "Family Library", icon: BookOpen },
] as const;

const TITLES: [string, string][] = [
  ["/app/home", "Home"],
  ["/app/connect", "Connect"],
  ["/app/chains", "Voice Chains"],
  ["/app/ask", "Ask BaatLoop"],
  ["/app/memories", "Family Memories"],
  ["/app/conversations", "Conversations"],
  ["/app/quests", "Family Quests"],
  ["/app/three-generations", "Three Generations"],
  ["/app/record", "Record a message"],
  ["/app/family", "Family Circle"],
  ["/app/challenge", "7-Day Challenge"],
  ["/app/library", "Family Library"],
  ["/app/settings", "Settings"],
  ["/app/admin", "Circle admin"],
];

export function titleForPath(pathname: string): string {
  return TITLES.find(([prefix]) => pathname.startsWith(prefix))?.[1] ?? "BaatLoop";
}
