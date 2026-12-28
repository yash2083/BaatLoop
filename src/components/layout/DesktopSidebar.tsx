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
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col bg-sidebar px-4 py-5 text-sidebar-foreground lg:flex">
      <Link to="/app/home" className="rounded-lg px-1 focus-visible:outline-sidebar-ring" aria-label="BaatLoop home">
        <Logo tone="light" />
      </Link>

      <Link
        to="/app/record"
        className="mt-6 flex h-12 items-center justify-center gap-2 rounded-xl bg-primary text-base font-semibold text-primary-foreground transition-colors duration-150 hover:bg-terracotta-dark focus-visible:outline-sidebar-ring"
      >
        <Mic className="size-5" aria-hidden="true" />
        Record a message
      </Link>

      <nav className="mt-6 flex-1" aria-label="Main">
        <ul className="space-y-1">
          {MAIN_NAV.map((item) => (
            <li key={item.to}>
              <Link to={item.to} className={linkClass} activeProps={{ className: activeClass, "aria-current": "page" }}>
                <item.icon className="size-5 shrink-0" aria-hidden="true" />
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <ul className="space-y-1 border-t border-sidebar-border pt-3">
        <li>
          <Link to="/" hash="how-it-works" className={linkClass}>
            <HelpCircle className="size-5 shrink-0" aria-hidden="true" />
            Help / About
          </Link>
        </li>
        <li>
          <Link to="/app/settings" className={linkClass} activeProps={{ className: activeClass, "aria-current": "page" }}>
            <Settings className="size-5 shrink-0" aria-hidden="true" />
            Settings
          </Link>
        </li>
      </ul>

      <Link
        to="/app/settings"
        className="mt-3 flex items-center gap-3 rounded-xl bg-sidebar-accent p-3 focus-visible:outline-sidebar-ring"
        aria-label={`Your profile: ${name}`}
      >
        <FamilyAvatar name={name} className="ring-sidebar-accent" />
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-semibold text-sidebar-accent-foreground">{name}</span>
          <span className="block truncate text-xs text-sidebar-foreground/75">{circle?.name ?? "No circle yet"}</span>
        </span>
      </Link>
    </aside>
  );
}
