"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Plus, LayoutGrid, List, Pencil, CalendarDays, ChartGantt, ClipboardList, FileText } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ProjectChat } from "@/components/chat/project-chat";
import { useProject } from "@/components/project/project-context";
import { ProjectIcon } from "@/components/project/project-icon";
import { ProjectSwitcher } from "@/components/project/project-switcher";
import { ProjectDialog } from "@/components/project/project-dialog";
import { ManageFields } from "@/components/project/manage-fields";
import { TemplateMenu } from "@/components/project/template-menu";
import { SavedViews } from "@/components/views/saved-views";
import { parseView, writeView } from "@/lib/view-config";
import { useScreenPath } from "@/lib/navigating";
import { canWrite } from "@/lib/rbac";
import { useEffect, useState } from "react";

export function ProjectHeader({
  projectId,
  projectName,
  projectColor,
  projectIcon,
  orgSlug,
}: {
  projectId: string;
  projectName: string;
  projectColor: string | null;
  projectIcon: string | null;
  orgSlug: string;
}) {
  const pathname = useScreenPath();
  const searchParams = useSearchParams();
  const { role, orgId, requestAdd } = useProject();
  const base = `/${orgSlug}/projects/${projectId}`;
  const writable = canWrite(role);
  const [editOpen, setEditOpen] = useState(false);

  // Keyboard "c" to create a task (ignored while typing in a field).
  useEffect(() => {
    if (!writable) return;
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement;
      const typing =
        el.tagName === "INPUT" ||
        el.tagName === "TEXTAREA" ||
        el.isContentEditable;
      if (e.key === "c" && !typing && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        requestAdd();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [writable, requestAdd]);

  // Switching layout keeps the filters, but leaves any saved view.
  const query = writeView(new URLSearchParams(), parseView(searchParams)).toString();
  const inSavedView = searchParams.has("view");

  const tab = (href: string, label: string, icon: React.ReactNode) => {
    const active = (pathname === href || pathname.startsWith(`${href}/`)) && !inSavedView;
    return (
      <Link
        href={query ? `${href}?${query}` : href}
        className={cn(
          "flex shrink-0 items-center gap-1.5 border-b-2 px-1 pb-2 pt-1 text-sm font-medium transition-colors",
          active
            ? "border-primary text-foreground"
            : "border-transparent text-muted-foreground hover:text-foreground",
        )}
      >
        {icon}
        {label}
      </Link>
    );
  };

  return (
    <div className="shrink-0 border-b px-6 pt-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-1">
        <button
          type="button"
          onClick={() => writable && setEditOpen(true)}
          disabled={!writable}
          title={writable ? "Rename / edit project" : undefined}
          className="group flex min-w-0 items-center gap-2.5 text-xl font-semibold tracking-[-0.025em] disabled:cursor-default"
        >
          <span
            className="flex size-7 shrink-0 items-center justify-center rounded-lg"
            style={{
              backgroundColor: `color-mix(in oklch, ${projectColor ?? "var(--primary)"} 15%, var(--card))`,
              color: projectColor ?? undefined,
            }}
          >
            <ProjectIcon icon={projectIcon} className="size-[18px]" />
          </span>
          <span className="truncate">{projectName}</span>
          {writable && (
            <Pencil className="size-4 shrink-0 text-muted-foreground opacity-0 transition group-hover:opacity-100" />
          )}
        </button>
          <ProjectSwitcher current={projectId} />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <ProjectChat id={projectId} name={projectName} />
          {writable && (
            <>
              <ManageFields />
              <Button size="sm" onClick={requestAdd}>
                <Plus className="size-4" />
                New task
              </Button>
              <TemplateMenu />
            </>
          )}
        </div>
      </div>

      {editOpen && (
        <ProjectDialog
          open={editOpen}
          onOpenChange={setEditOpen}
          orgId={orgId}
          orgSlug={orgSlug}
          project={{
            id: projectId,
            name: projectName,
            color: projectColor,
            icon: projectIcon,
          }}
        />
      )}
      <div className="mt-3 flex items-center gap-4 overflow-x-auto">
        {tab(`${base}/board`, "Board", <LayoutGrid className="size-4" />)}
        {tab(`${base}/list`, "List", <List className="size-4" />)}
        {tab(`${base}/calendar`, "Calendar", <CalendarDays className="size-4" />)}
        {tab(`${base}/timeline`, "Timeline", <ChartGantt className="size-4" />)}
        {tab(`${base}/docs`, "Docs", <FileText className="size-4" />)}
        {tab(`${base}/forms`, "Forms", <ClipboardList className="size-4" />)}
        <SavedViews base={base} />
      </div>
    </div>
  );
}
