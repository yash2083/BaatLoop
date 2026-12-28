import { Link, useLocation } from "@tanstack/react-router";
import { Logo } from "@/components/brand/Logo";
import { CircleSwitcher } from "./CircleSwitcher";
import { DemoBadge } from "./DemoBadge";
import { NotificationsButton } from "./NotificationsButton";
import { UserMenu } from "./UserMenu";
import { titleForPath } from "./nav";

export function TopBar() {
  const pathname = useLocation({ select: (l) => l.pathname });
  return (
    <header className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-[1280px] items-center gap-3 px-4 sm:px-5 lg:h-[68px] lg:px-9">
        <Link to="/app/home" className="rounded-lg lg:hidden" aria-label="BaatLoop home">
          <Logo />
        </Link>
        <p className="hidden font-display text-xl font-bold text-ink lg:block">{titleForPath(pathname)}</p>
        <div className="ml-auto flex min-w-0 items-center gap-1.5 sm:gap-3">
          <span className="hidden sm:inline-flex">
            <DemoBadge />
          </span>
          <CircleSwitcher className="hidden w-52 md:flex" />
          <NotificationsButton />
          <UserMenu />
        </div>
      </div>
    </header>
  );
}
