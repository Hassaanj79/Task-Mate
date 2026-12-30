"use client";

import { useState } from "react";
import Link from "next/link";
import { HelpCircle, PanelLeft, PanelLeftClose, Plus, Settings } from "lucide-react";
import { toast } from "sonner";
import { MODULE_TITLE, useModuleMenu } from "@/components/app/modules";
import { useRole, useShell } from "@/components/app/shell-context";
import { ChatNav } from "@/components/chat/chat-nav";
import { ProjectDialog } from "@/components/project/project-dialog";
import { ProjectIcon } from "@/components/project/project-icon";
import { ProjectMenu } from "@/components/project/project-menu";
import { placeOf, useScreenPath } from "@/lib/navigating";
import { screenTone, type Tone } from "@/lib/crm/tones";
import { canSee, canWrite } from "@/lib/rbac";
import { cn } from "@/lib/utils";

/** The left panel: the screens of the module that's open. */
export function SidebarContent({
  onNavigate,
  collapsed = false,
}: {
  onNavigate?: () => void;
  collapsed?: boolean;
}) {
  const path = useScreenPath();
  const { module } = placeOf(path);
  const { activeOrg, activeSlug, toggleCollapsed } = useShell();
  // Without tasks, all that is here is the inbox.
  const title = module === "tasks" && !canSee(activeOrg, "tasks") ? "Inbox" : MODULE_TITLE[module];
  const sections = useModuleMenu(module);
  const base = `/${activeSlug}`;
  const canAdd = canWrite(useRole("tasks"));
  const [adding, setAdding] = useState(false);
  const c = collapsed;
  const shared = { onNavigate, collapsed: c };

  return (
    <div className="flex h-full flex-col border-r bg-card">
      <div className={cn("flex h-12 shrink-0 items-center", c ? "justify-center" : "justify-between pr-2 pl-5")}>
        {!c && <h2 className="text-[15px] font-semibold tracking-[-0.02em]">{title}</h2>}
        <button
          onClick={toggleCollapsed}
          title={c ? "Expand the panel" : "Collapse the panel"}
          className="hidden size-7 items-center justify-center rounded-md text-muted-foreground transition hover:bg-secondary hover:text-foreground md:flex"
        >
          {c ? <PanelLeft className="size-[18px]" /> : <PanelLeftClose className="size-[18px]" />}
        </button>
      </div>

      <nav
        aria-label={title}
        className={cn("min-h-0 flex-1 space-y-4 overflow-y-auto pb-3", c ? "px-1.5" : "px-2.5")}
      >
        {module === "chat" && (
          <div data-tone={screenTone(path)} className="contents">
            <ChatNav {...shared} />
          </div>
        )}
        {sections.map(({ title, items, projects }, i) => (
          <div key={title ?? i} role="group" aria-label={title} className="flex flex-col gap-px">
            {title && !c && (
              <div className="flex items-center justify-between pr-1 pb-1 pl-2.5">
                <span className="text-[11px] font-medium tracking-[0.1em] text-muted-foreground uppercase">{title}</span>
                {projects && canAdd && (
                  <button
                    onClick={() => setAdding(true)}
                    aria-label="New project"
                    title="New project"
                    className="-my-1 flex size-7 items-center justify-center rounded-md text-muted-foreground transition hover:bg-secondary hover:text-foreground"
                  >
                    <Plus className="size-4" />
                  </button>
                )}
              </div>
            )}
            {title && c && <span className="mx-1.5 mb-2 border-t" />}
            {items?.map(({ href, label, icon: Icon, count, exact, tone }) => (
              <Item
                key={href}
                href={href}
                label={label}
                icon={<Icon className="size-[17px]" />}
                count={count}
                tone={tone}
                active={path === href || (!exact && path.startsWith(`${href}/`))}
                {...shared}
              />
            ))}
            {projects?.map((p) => (
              <div key={p.id} className="relative flex flex-col">
                <Item
                  href={`${base}/projects/${p.id}/board`}
                  label={p.name}
                  icon={
                    <ProjectIcon icon={p.icon} className="size-[17px]" style={{ color: p.color ?? undefined }} />
                  }
                  active={path.startsWith(`${base}/projects/${p.id}/`)}
                  depth={c ? 0 : p.depth}
                  menu={!c}
                  color={p.color}
                  {...shared}
                />
                {!c && <ProjectMenu project={p} className="absolute top-1/2 right-1 -translate-y-1/2" />}
              </div>
            ))}
          </div>
        ))}
      </nav>

      <div className={cn("flex flex-col gap-px border-t py-2.5", c ? "px-1.5" : "px-2.5")}>
        <Item
          href={`${base}/settings/general`}
          icon={<Settings className="size-[17px]" />}
          label="Settings"
          // In the settings, the panel above shows where you are.
          active={false}
          {...shared}
        />
        {!c && (
          <button
            onClick={() => toast("Help center", { icon: <HelpCircle className="size-4" /> })}
            className="flex items-center gap-2.5 rounded-md px-2.5 py-[7px] text-left text-[13.5px] font-medium text-muted-foreground transition hover:bg-secondary/70 hover:text-foreground"
          >
            <HelpCircle className="size-[17px]" />
            Help &amp; feedback
          </button>
        )}
      </div>

      {adding && <ProjectDialog open onOpenChange={setAdding} orgId={activeOrg.id} orgSlug={activeSlug} />}
    </div>
  );
}

function Item({
  href,
  icon,
  label,
  count,
  active,
  depth = 0,
  menu = false,
  onNavigate,
  collapsed,
  tone,
  color,
}: {
  href: string;
  icon: React.ReactNode;
  label: string;
  count?: number;
  active: boolean;
  depth?: number;
  /** Leaves room for the three dots at the end. */
  menu?: boolean;
  onNavigate?: () => void;
  collapsed: boolean;
  tone?: Tone;
  /** The colour of a project. */
  color?: string | null;
}) {
  return (
    <Link
      href={href}
      data-tone={tone}
      onClick={onNavigate}
      title={collapsed ? label : undefined}
      aria-label={collapsed ? label : undefined}
      aria-current={active ? "page" : undefined}
      style={{
        ...(depth ? { paddingLeft: 10 + depth * 14 } : {}),
        ...(active && color ? { background: `color-mix(in srgb, ${color} 14%, var(--card))`, color: "var(--foreground)" } : {}),
      }}
      className={cn(
        "relative flex shrink-0 items-center rounded-md py-[7px] text-[13.5px]",
        collapsed ? "justify-center" : "gap-2.5 px-2.5",
        menu && "pr-9",
        active
          ? cn("font-semibold", tone ? "tone-soft" : "bg-accent text-accent-foreground")
          : "font-medium text-muted-foreground hover:bg-secondary/70 hover:text-foreground",
      )}
    >
      <span className={cn("shrink-0", tone ? "tone-text" : active && "text-primary")}>{icon}</span>
      {!collapsed && <span className="grow truncate">{label}</span>}
      {!!count &&
        (collapsed ? (
          <span className="absolute top-1.5 right-1.5 size-[7px] rounded-full bg-primary" />
        ) : (
          <span className="rounded-full bg-secondary px-1.5 text-[11px] font-semibold text-secondary-foreground tabular-nums">
            {count}
          </span>
        ))}
    </Link>
  );
}
