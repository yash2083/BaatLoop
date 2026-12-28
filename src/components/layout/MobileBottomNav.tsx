import { Link } from "@tanstack/react-router";
import { Home, MessageCircle, Mic, User, Users } from "lucide-react";

const itemClass =
  "flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] font-semibold text-ink-soft transition-colors duration-150";
const active = { className: "text-primary", "aria-current": "page" as const };

export function MobileBottomNav() {
  return (
    <nav
      aria-label="Main"
      className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card lg:hidden"
    >
      <ul className="mx-auto grid max-w-lg grid-cols-5 items-end px-1">
        <li>
          <Link to="/app/home" className={itemClass} activeProps={active}>
            <Home className="size-5" aria-hidden="true" />
            Home
          </Link>
        </li>
        <li>
          <Link to="/app/conversations" className={itemClass} activeProps={active}>
            <MessageCircle className="size-5" aria-hidden="true" />
            Chats
          </Link>
        </li>
        <li className="flex justify-center">
          <Link
            to="/app/record"
            className="-mt-5 mb-1 flex size-16 flex-col items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground shadow-(--shadow-raised) ring-4 ring-card transition-colors duration-150 hover:bg-terracotta-dark"
            activeProps={{ "aria-current": "page" }}
          >
            <Mic className="size-6" aria-hidden="true" />
            Record
          </Link>
        </li>
        <li>
          <Link to="/app/family" className={itemClass} activeProps={active}>
            <Users className="size-5" aria-hidden="true" />
            Family
          </Link>
        </li>
        <li>
          <Link to="/app/settings" className={itemClass} activeProps={active}>
            <User className="size-5" aria-hidden="true" />
            Profile
          </Link>
        </li>
      </ul>
    </nav>
  );
}
