"use client";

import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Screen } from "@/components/app/screen";
import { SidebarContent } from "@/components/app/sidebar";
import { ModuleLinks, Topbar } from "@/components/app/topbar";
import { RunningTimerBar } from "@/components/task/timer";
import { SearchPalette } from "@/components/app/search-palette";
import { NotificationsListener } from "@/components/app/notifications-listener";
import { ChatProvider } from "@/components/chat/chat-context";
import { SupportProvider } from "@/components/support/support-context";
import { screenTone } from "@/lib/crm/tones";
import { useScreenPath } from "@/lib/navigating";
import { ShellProvider, useShell, type ShellData } from "@/components/app/shell-context";

export function Shell({
  data,
  children,
}: {
  data: ShellData;
  children: React.ReactNode;
}) {
  return (
    <ShellProvider data={data}>
      <ChatProvider>
        <SupportProvider>
          <ShellInner>{children}</ShellInner>
        </SupportProvider>
      </ChatProvider>
    </ShellProvider>
  );
}

function ShellInner({ children }: { children: React.ReactNode }) {
  const { mobileOpen, setMobileOpen, collapsed } = useShell();
  const tone = screenTone(useScreenPath());
  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <Topbar />
      <div className="flex min-h-0 flex-1">
        <aside
          className={`hidden shrink-0 transition-[width] duration-200 md:block ${
            collapsed ? "w-14" : "w-[228px]"
          }`}
        >
          <SidebarContent collapsed={collapsed} />
        </aside>

        <main data-tone={tone} className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
          <Screen>{children}</Screen>
          <RunningTimerBar />
        </main>
      </div>

      {/* On a phone both the modules and their screens are behind the menu button. */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-[280px] gap-0 p-0 [&>[data-slot=sheet-close]]:text-white">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          {/* Opening a module keeps the menu open, to pick a screen from it. */}
          <div className="dark bg-sidebar px-2.5 pt-12 pb-2.5 text-foreground">
            <ModuleLinks className="flex-wrap [&>a]:px-2" />
          </div>
          <div className="min-h-0 flex-1">
            <SidebarContent onNavigate={() => setMobileOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>

      <SearchPalette />
      <NotificationsListener />
    </div>
  );
}
