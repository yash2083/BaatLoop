import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { HelpCircle, Mic, Settings } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { FamilyAvatar } from "@/components/family/FamilyAvatar";
import { useSession } from "@/features/session/session";
import { useActiveCircle } from "@/hooks/use-circle";
import { profileQuery } from "@/services/queries";
import { MAIN_NAV } from "./nav";

const linkClass =
  "flex min-h-11 items-center gap-3 rounded-lg px-3 text-[15px] font-medium text-sidebar-foreground/85 transition-colors duration-150 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-sidebar-ring";
const activeClass = "bg-sidebar-accent text-sidebar-accent-foreground font-semibold";

export function DesktopSidebar() {
  const session = useSession();
  const { data: profile } = useQuery(profileQuery());
  const { circle } = useActiveCircle();
  const name = profile?.displayName || session?.displayName || "You";
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col bg-sidebar px-4 py-4 text-sidebar-foreground lg:flex">
      <Link to="/app/home" className="shrink-0 rounded-lg px-1 focus-visible:outline-sidebar-ring" aria-label="BaatLoop home">
        <Logo tone="light" />
      </Link>

      <Link
        to="/app/record"
        className="mt-4 flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-primary text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-terracotta-dark focus-visible:outline-sidebar-ring"
      >
        <Mic className="size-4.5" aria-hidden="true" />
        Record a message
      </Link>

      <nav className="mt-4 min-h-0 flex-1 overflow-y-auto pr-1" aria-label="Main">
        <ul className="space-y-0.5">
          {MAIN_NAV.map((item) => (
            <li key={item.to}>
              <Link to={item.to} className={`${linkClass} min-h-10 text-[14.5px]`} activeProps={{ className: activeClass, "aria-current": "page" }}>
                <item.icon className="size-4.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <ul className="mt-2 shrink-0 space-y-0.5 border-t border-sidebar-border pt-2.5">
        <li>
          <Link to="/" hash="how-it-works" className={`${linkClass} min-h-10 text-[14.5px]`}>
            <HelpCircle className="size-4.5 shrink-0" aria-hidden="true" />
            Help / About
          </Link>
        </li>
        <li>
          <Link to="/app/settings" className={`${linkClass} min-h-10 text-[14.5px]`} activeProps={{ className: activeClass, "aria-current": "page" }}>
            <Settings className="size-4.5 shrink-0" aria-hidden="true" />
            Settings
          </Link>
        </li>
      </ul>

      <Link
        to="/app/settings"
        className="mt-2.5 flex shrink-0 items-center gap-3 rounded-xl bg-sidebar-accent p-2.5 focus-visible:outline-sidebar-ring"
        aria-label={`Your profile: ${name}`}
      >
        <FamilyAvatar name={name} className="ring-sidebar-accent" />
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-sidebar-accent-foreground">{name}</span>
          <span className="block truncate text-xs text-sidebar-foreground/75">{circle?.name ?? "No circle yet"}</span>
        </span>
      </Link>
    </aside>
  );
}
