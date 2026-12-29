"use client";

import Link from "next/link";
import { Menu, Search } from "lucide-react";
import { useModules } from "@/components/app/modules";
import { NotificationsBell } from "@/components/app/notifications-bell";
import { useShell } from "@/components/app/shell-context";
import { ThemeToggle } from "@/components/app/theme-toggle";
import { UserMenu } from "@/components/app/user-menu";
import { OrgSwitcher } from "@/components/org/org-switcher";
import { Button } from "@/components/ui/button";
import { placeOf, useScreenPath } from "@/lib/navigating";
import { cn } from "@/lib/utils";

/** The bar along the top of the whole app: the workspace, its modules and what's always at hand. */
export function Topbar() {
  const { profile, orgs, activeSlug, setMobileOpen, setSearchOpen, setActionsSlot } = useShell();
  const { module } = placeOf(useScreenPath());
  return (
    <header className="dark flex h-14 shrink-0 items-center gap-2 bg-sidebar px-2.5 text-sidebar-foreground">
      <Button
        variant="ghost"
        size="icon"
        className="size-8 md:hidden"
        aria-label="Open the menu"
        onClick={() => setMobileOpen(true)}
      >
        <Menu className="size-5" />
      </Button>
      <div className="md:hidden">
        <OrgSwitcher orgs={orgs} activeSlug={activeSlug} collapsed />
      </div>
      <div className="w-56 shrink-0 max-lg:w-40 max-md:hidden">
        <OrgSwitcher orgs={orgs} activeSlug={activeSlug} />
      </div>
      {/* Without their icons where all of it wouldn't fit. */}
      <ModuleLinks className="max-xl:[&>a]:px-2.5 max-xl:[&>a>svg]:hidden max-md:hidden" />
      <div className="ml-auto flex items-center gap-1">
        {/* A module's own buttons; the CRM has its own search. */}
        <div ref={setActionsSlot} className="contents" />
        {module !== "crm" && (
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label="Search"
            className="mr-1 flex h-8 items-center gap-2 rounded-md border bg-sidebar-accent/60 px-2.5 text-[13px] font-medium text-muted-foreground transition hover:text-foreground lg:w-52"
          >
            <Search className="size-[15px]" />
            <span className="grow text-left max-lg:hidden">Search…</span>
            <kbd className="rounded border bg-secondary px-1 text-[11px] max-lg:hidden">⌘K</kbd>
          </button>
        )}
        <ThemeToggle />
        <NotificationsBell />
        <UserMenu profile={profile} />
      </div>
    </header>
  );
}

export function ModuleLinks({ className }: { className?: string }) {
  const { module: current } = placeOf(useScreenPath());
  return (
    <nav aria-label="Modules" className={cn("flex gap-1", className)}>
      {useModules().map(({ module, label, href, icon: Icon, count }) => (
        <Link
          key={module}
          href={href}
          aria-current={module === current ? "page" : undefined}
          className={cn(
            "flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-medium whitespace-nowrap",
            module === current
              ? "bg-sidebar-accent text-foreground"
              : "text-muted-foreground hover:bg-sidebar-accent/70 hover:text-foreground",
          )}
        >
          <Icon className={cn("size-[17px]", module === current && "text-primary")} />
          {label}
          {!!count && (
            <span className="rounded-full bg-white/10 px-1.5 text-[11px] font-semibold tabular-nums">{count}</span>
          )}
        </Link>
      ))}
    </nav>
  );
}
