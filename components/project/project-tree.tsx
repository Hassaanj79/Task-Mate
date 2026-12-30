"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, Plus } from "lucide-react";
import { EmptyState } from "@/components/app/empty-state";
import { PageBody, PageHeader } from "@/components/app/page-header";
import { useRole, useShell } from "@/components/app/shell-context";
import { ProjectDialog } from "@/components/project/project-dialog";
import { ProjectTile } from "@/components/project/project-icon";
import { ProjectMenu } from "@/components/project/project-menu";
import { Button } from "@/components/ui/button";
import type { Project } from "@/lib/database.types";
import { projectTree } from "@/lib/project-tree";
import { canWrite } from "@/lib/rbac";

type TreeProject = Pick<Project, "id" | "name" | "color" | "icon" | "parent_id">;

/** Every project with its sub-projects, and what can be done with them. */
export function ProjectTree() {
  const { activeSlug, activeOrg, projects } = useShell();
  const role = useRole("tasks");
  const base = `/${activeSlug}`;
  const [createOpen, setCreateOpen] = useState(false);
  const writable = canWrite(role);
  const childrenOf = projectTree(projects);

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        text="Every project, with its sub-projects below it."
        action={
          writable && (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="size-4" /> New project
            </Button>
          )
        }
      />
      <PageBody>
        {projects.length === 0 ? (
          <EmptyState title="No projects yet" text="Create a project to start adding tasks." />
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
      </PageBody>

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
        className="flex min-w-0 flex-1 items-center gap-2.5 py-2.5 pr-1 text-sm font-medium"
      >
        <ProjectTile color={project.color} icon={project.icon} />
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
