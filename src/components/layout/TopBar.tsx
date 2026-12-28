import { Link, useLocation } from "@tanstack/react-router";
import { HelpCircle, Menu, Mic, Settings } from "lucide-react";
import { useState } from "react";
import { Logo } from "@/components/brand/Logo";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { CircleSwitcher } from "./CircleSwitcher";
import { DemoBadge } from "./DemoBadge";
import { NotificationsButton } from "./NotificationsButton";
import { UserMenu } from "./UserMenu";
import { MAIN_NAV, titleForPath } from "./nav";

export function TopBar() {
  const pathname = useLocation({ select: (l) => l.pathname });
  const [navOpen, setNavOpen] = useState(false);

  return (
    <header className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-[1280px] items-center gap-2 px-3 sm:gap-3 sm:px-5 lg:h-[68px] lg:px-9">
        <Button
          variant="ghost"
          size="icon"
          className="shrink-0 text-ink lg:hidden"
          aria-label="Open navigation menu"
          onClick={() => setNavOpen(true)}
        >
          <Menu className="size-5" aria-hidden="true" />
        </Button>
        <Link to="/app/home" className="shrink-0 rounded-lg lg:hidden" aria-label="BaatLoop home">
          <Logo />
        </Link>
        <p className="hidden font-display text-xl font-bold text-ink lg:block">{titleForPath(pathname)}</p>
        <div className="ml-auto flex min-w-0 items-center gap-1 sm:gap-3">
          <span className="hidden sm:inline-flex">
            <DemoBadge />
          </span>
          <CircleSwitcher className="hidden w-52 md:flex" />
          <NotificationsButton />
          <UserMenu />
        </div>
      </div>

      <Sheet open={navOpen} onOpenChange={setNavOpen}>
        <SheetContent side="left" className="flex w-[min(19rem,88vw)] flex-col bg-sidebar p-4 text-sidebar-foreground">
          <SheetHeader className="text-left">
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            <Logo tone="light" />
          </SheetHeader>
          <div className="mt-4 md:hidden">
            <CircleSwitcher className="w-full border-sidebar-border bg-sidebar-accent text-sidebar-accent-foreground hover:bg-sidebar-accent/80 [&_svg]:text-sidebar-foreground/80" />
          </div>
          <Link
            to="/app/record"
            onClick={() => setNavOpen(false)}
            className="mt-4 flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-primary text-[15px] font-semibold text-primary-foreground"
          >
            <Mic className="size-4.5" aria-hidden="true" />
            Record a message
          </Link>
          <nav className="mt-4 min-h-0 flex-1 overflow-y-auto" aria-label="All sections">
            <ul className="space-y-0.5">
              {MAIN_NAV.map((item) => (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    onClick={() => setNavOpen(false)}
                    className="flex min-h-10 items-center gap-3 rounded-lg px-3 text-[15px] font-medium text-sidebar-foreground/85 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                    activeProps={{
                      className: "bg-sidebar-accent text-sidebar-accent-foreground font-semibold",
                      "aria-current": "page",
                    }}
                  >
                    <item.icon className="size-4.5 shrink-0" aria-hidden="true" />
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <ul className="mt-2 shrink-0 space-y-0.5 border-t border-sidebar-border pt-2.5">
            <li>
              <Link
                to="/"
                hash="how-it-works"
                onClick={() => setNavOpen(false)}
                className="flex min-h-10 items-center gap-3 rounded-lg px-3 text-[15px] font-medium text-sidebar-foreground/85 hover:bg-sidebar-accent"
              >
                <HelpCircle className="size-4.5 shrink-0" aria-hidden="true" />
                Help / About
              </Link>
            </li>
            <li>
              <Link
                to="/app/settings"
                onClick={() => setNavOpen(false)}
                className="flex min-h-10 items-center gap-3 rounded-lg px-3 text-[15px] font-medium text-sidebar-foreground/85 hover:bg-sidebar-accent"
              >
                <Settings className="size-4.5 shrink-0" aria-hidden="true" />
                Settings
              </Link>
            </li>
          </ul>
        </SheetContent>
      </Sheet>
    </header>
  );
}
