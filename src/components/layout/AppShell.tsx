import { useLocation } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { ActiveCallProvider } from "@/features/calls/ActiveCallContext";
import { cn } from "@/lib/utils";
import { DemoBadge } from "./DemoBadge";
import { DesktopSidebar } from "./DesktopSidebar";
import { IncomingCallBanner } from "./IncomingCallBanner";
import { MobileBottomNav } from "./MobileBottomNav";
import { TopBar } from "./TopBar";

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = useLocation({ select: (l) => l.pathname });
  // A conversation fills the phone screen: its own header and composer replace the app chrome.
  const immersive = /^\/app\/conversations\/[^/]+/.test(pathname);
  return (
    <ActiveCallProvider>
      <div className="min-h-dvh bg-background">
        <a
          href="#main"
          className="sr-only z-50 rounded-lg bg-card px-4 py-2 font-semibold text-ink focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
        >
          Skip to content
        </a>
        <IncomingCallBanner />
        <DesktopSidebar />
        <div className="lg:pl-[248px]">
          <div className={cn(immersive && "hidden lg:block")}>
            <TopBar />
          </div>
          <main
            id="main"
            className={cn(
              "mx-auto max-w-[1280px]",
              immersive ? "lg:px-9" : "px-4 pt-5 pb-28 sm:px-5 lg:px-9 lg:pt-8 lg:pb-12",
            )}
          >
            {!immersive ? (
              <div className="mb-4 sm:hidden">
                <DemoBadge />
              </div>
            ) : null}
            {children}
          </main>
        </div>
        {!immersive ? <MobileBottomNav /> : null}
      </div>
    </ActiveCallProvider>
  );
}
