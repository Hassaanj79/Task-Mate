"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, FolderKanban, Plus } from "lucide-react";
import { useShell } from "@/components/app/shell-context";
import { ProjectDialog } from "@/components/project/project-dialog";
import { ProjectIcon } from "@/components/project/project-icon";
import { ProjectMenu } from "@/components/project/project-menu";
import { Button } from "@/components/ui/button";
import type { Project } from "@/lib/database.types";
import { projectTree } from "@/lib/project-tree";
import { canWrite } from "@/lib/rbac";

type TreeProject = Pick<Project, "id" | "name" | "color" | "icon" | "parent_id">;

/** Every project with its sub-projects, and what can be done with them. */
export function ProjectTree() {
  const { activeSlug, activeOrg, projects, role } = useShell();
  const base = `/${activeSlug}`;
  const [createOpen, setCreateOpen] = useState(false);
  const writable = canWrite(role);
  const childrenOf = projectTree(projects);

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-4xl space-y-4 px-4 py-6 md:px-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold tracking-[-0.02em]">
            Projects <span className="text-muted-foreground">{projects.length}</span>
          </h2>
          {writable && (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="size-4" /> New project
            </Button>
          )}
        </div>
        {projects.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed py-16 text-center text-muted-foreground">
            <FolderKanban className="size-10" />
            <p className="font-medium">No projects yet</p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border bg-card [&>:last-child]:border-b-0">
            {(childrenOf.get(null) ?? []).map((p) => (
              <ProjectRow
                key={p.id}
                project={p}
                depth={0}
                childrenOf={childrenOf}
                base={base}
              />
            ))}
          </div>
        )}
      </div>

      <ProjectDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        orgId={activeOrg.id}
        orgSlug={activeSlug}
      />
    </div>
  );
}

function ProjectRow({
  project,
  depth,
  childrenOf,
  base,
}: {
  project: TreeProject;
  depth: number;
  childrenOf: Map<string | null, TreeProject[]>;
  base: string;
}) {
  const [expanded, setExpanded] = useState(true);
  const href = `${base}/projects/${project.id}/board`;
  const kids = childrenOf.get(project.id) ?? [];

  return (
    <>
    <div className="flex min-w-0 items-center border-b px-3 transition hover:bg-muted/60" style={{ paddingLeft: 12 + depth * 24 }}>
      {kids.length > 0 ? (
        <button
          onClick={() => setExpanded((v) => !v)}
          className="flex size-5 shrink-0 items-center justify-center text-muted-foreground"
          aria-label={expanded ? "Collapse" : "Expand"}
        >
          {expanded ? (
            <ChevronDown className="size-3.5" />
          ) : (
            <ChevronRight className="size-3.5" />
          )}
        </button>
      ) : (
        <span className="w-5 shrink-0" />
      )}
      <Link
        href={href}
        className="flex min-w-0 flex-1 items-center gap-2.5 py-3 pr-1 text-sm font-medium"
      >
        <ProjectIcon
          icon={project.icon}
          className="size-4 shrink-0"
          style={{ color: project.color ?? undefined }}
        />
        <span className="min-w-0 break-words">{project.name}</span>
      </Link>
      <ProjectMenu project={project} />
    </div>
    {expanded &&
      kids.map((child) => (
        <ProjectRow
          key={child.id}
          project={child}
          depth={depth + 1}
          childrenOf={childrenOf}
          base={base}
        />
      ))}
    </>
  );
}
