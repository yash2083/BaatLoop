import { Link } from "@tanstack/react-router";
import { BookHeart, Compass, Home, Sparkles, Users } from "lucide-react";

const itemClass =
  "flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] font-semibold text-ink-soft transition-colors duration-150";
const active = { className: "text-primary", "aria-current": "page" as const };

export function MobileBottomNav() {
  return (
    <nav
      aria-label="Main"
      className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card lg:hidden"
    >
      <ul className="mx-auto grid max-w-lg grid-cols-5 items-center px-1">
        <li>
          <Link to="/app/home" className={itemClass} activeProps={active}>
            <Home className="size-5" aria-hidden="true" />
            Home
          </Link>
        </li>
        <li>
          <Link to="/app/ask" className={itemClass} activeProps={active}>
            <Sparkles className="size-5" aria-hidden="true" />
            Ask
          </Link>
        </li>
        <li>
          <Link to="/app/memories" className={itemClass} activeProps={active}>
            <BookHeart className="size-5" aria-hidden="true" />
            Memories
          </Link>
        </li>
        <li>
          <Link to="/app/quests" className={itemClass} activeProps={active}>
            <Compass className="size-5" aria-hidden="true" />
            Quests
          </Link>
        </li>
        <li>
          <Link to="/app/family" className={itemClass} activeProps={active}>
            <Users className="size-5" aria-hidden="true" />
            Family
          </Link>
        </li>
      </ul>
    </nav>
  );
}
