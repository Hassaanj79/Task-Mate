"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Plus,
  FolderKanban,
  MoreHorizontal,
  Pencil,
  Archive,
  ArchiveRestore,
  Trash2,
  CheckCircle2,
  CheckSquare,
  Clock,
} from "lucide-react";
import { EmptyState } from "@/components/app/empty-state";
import { Section } from "@/components/app/section";
import { Stat } from "@/components/app/stat";
import { count } from "@/components/reports/format";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ProjectDialog } from "@/components/project/project-dialog";
import { ProjectTile } from "@/components/project/project-icon";
import { AvatarStack } from "@/components/task/task-bits";
import { RemoveProject } from "@/components/project/project-menu";
import { setProjectArchived } from "@/lib/actions/projects";
import { canWrite } from "@/lib/rbac";
import { toast } from "sonner";
import type { OrgRole, Profile, Project } from "@/lib/database.types";

type ProjectWithStats = Project & {
  taskCount: number;
  doneCount: number;
  pct: number;
  assignees: Profile[];
};

type Stats = {
  assignedToMe: number;
  dueSoon: number;
  completed: number;
  projectCount: number;
};

export function ProjectGrid({
  orgId,
  orgSlug,
  role,
  stats,
  projects,
}: {
  orgId: string;
  orgSlug: string;
  role: OrgRole;
  stats: Stats;
  projects: ProjectWithStats[];
}) {
  const router = useRouter();
  const [, start] = useTransition();
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<ProjectWithStats | null>(null);
  const [removing, setRemoving] = useState<{ action: "archive" | "delete"; project: ProjectWithStats } | null>(null);
  const writable = canWrite(role);

  const active = projects.filter((p) => !p.archived);
  const archived = projects.filter((p) => p.archived);

  function archiveToggle(p: ProjectWithStats) {
    if (!p.archived) return setRemoving({ action: "archive", project: p });
    start(async () => {
      const res = await setProjectArchived(p.id, orgSlug, false);
      if (res?.error) toast.error(res.error);
      else {
        toast.success("Project restored");
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
        <Stat
          href={`/${orgSlug}/my-tasks`}
          icon={CheckSquare}
          tone="blue"
          label="Assigned to me"
          value={count(stats.assignedToMe)}
          note="Open tasks and subtasks"
        />
        <Stat icon={Clock} tone="amber" label="Due this week" value={count(stats.dueSoon)} note="In every project, late ones too" />
        <Stat icon={CheckCircle2} tone="green" label="Completed" value={count(stats.completed)} note="Of what isn't archived" />
        <Stat
          href={`/${orgSlug}/projects`}
          icon={FolderKanban}
          tone="violet"
          label="Active projects"
          value={count(stats.projectCount)}
          note="Without sub-projects"
        />
      </div>

      {/* Projects */}
      <Section
        title="Projects"
        count={active.length}
        action={
          writable && (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="size-4" />
              New project
            </Button>
          )
        }
      >
        {active.length === 0 ? (
          <EmptyState icon={FolderKanban} title="No projects yet" text="Create a project to start adding tasks.">
            {writable && (
              <Button onClick={() => setCreateOpen(true)} variant="outline">
                <Plus className="size-4" /> New project
              </Button>
            )}
          </EmptyState>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {active.map((p) => (
              <ProjectCard
                key={p.id}
                project={p}
                orgSlug={orgSlug}
                writable={writable}
                onEdit={() => setEditing(p)}
                onArchive={() => archiveToggle(p)}
                onDelete={() => setRemoving({ action: "delete", project: p })}
              />
            ))}
            {writable && (
              <button
                onClick={() => setCreateOpen(true)}
                className="flex min-h-[180px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-muted-foreground transition hover:tone-soft hover:tone-border"
              >
                <span className="tone-soft flex size-10 items-center justify-center rounded-xl">
                  <Plus className="size-5" />
                </span>
                <span className="text-sm font-semibold">New project</span>
              </button>
            )}
          </div>
        )}
      </Section>

      {archived.length > 0 && (
        <Section title="Archived" count={archived.length} tone="slate">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {archived.map((p) => (
              <ProjectCard
                key={p.id}
                project={p}
                orgSlug={orgSlug}
                writable={writable}
                onEdit={() => setEditing(p)}
                onArchive={() => archiveToggle(p)}
                onDelete={() => setRemoving({ action: "delete", project: p })}
              />
            ))}
          </div>
        </Section>
      )}

      <ProjectDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        orgId={orgId}
        orgSlug={orgSlug}
      />
      {editing && (
        <ProjectDialog
          open={!!editing}
          onOpenChange={(v) => !v && setEditing(null)}
          orgId={orgId}
          orgSlug={orgSlug}
          project={editing}
        />
      )}

      {removing && <RemoveProject {...removing} onClose={() => setRemoving(null)} />}
    </div>
  );
}

function ProjectCard({
  project,
  orgSlug,
  writable,
  onEdit,
  onArchive,
  onDelete,
}: {
  project: ProjectWithStats;
  orgSlug: string;
  writable: boolean;
  onEdit: () => void;
  onArchive: () => void;
  onDelete: () => void;
}) {
  const color = project.color ?? "var(--brand)";
  const href = `/${orgSlug}/projects/${project.id}/board`;
  const greenDone = project.pct >= 70;

  return (
    <div
      className="group relative overflow-hidden rounded-xl border bg-card shadow-xs transition hover:border-border-strong hover:shadow-md"
      style={{ "--tone": color } as React.CSSProperties}
    >
      <span aria-hidden className="tone-glow absolute inset-x-0 top-0 h-20" />
      <div className="relative space-y-4 p-4">
        <div className="flex items-start justify-between">
          <Link href={href} className="flex items-center gap-2.5">
            <ProjectTile icon={project.icon} color={project.color} className="size-9" />
            <span className="flex flex-col">
              <span className="font-semibold leading-tight">{project.name}</span>
              <span className="text-xs text-muted-foreground">
                {project.taskCount} tasks
              </span>
            </span>
          </Link>
          {writable && (
            // Not modal: the page would stay locked after a dialog opened from here.
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`More for ${project.name}`}
                  className="size-7 opacity-0 transition group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100"
                >
                  <MoreHorizontal className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={onEdit}>
                  <Pencil className="size-4" /> Edit
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onArchive}>
                  {project.archived ? (
                    <>
                      <ArchiveRestore className="size-4" /> Restore
                    </>
                  ) : (
                    <>
                      <Archive className="size-4" /> Archive
                    </>
                  )}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={onDelete}
                  className="text-destructive focus:text-destructive"
                >
                  <Trash2 className="size-4" /> Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        {project.description && (
          <p className="line-clamp-2 text-[13px] leading-relaxed text-muted-foreground">
            {project.description}
          </p>
        )}

        <Link href={href} className="block space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="text-muted-foreground">Progress</span>
            <span style={{ color: greenDone ? "var(--success)" : undefined }}>
              {project.pct}%
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-secondary">
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${project.pct}%`,
                backgroundColor: greenDone ? "var(--success)" : color,
              }}
            />
          </div>
        </Link>

        <div className="flex items-center justify-between">
          <AvatarStack profiles={project.assignees} />
          <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
            <CheckCircle2 className="size-3.5" style={{ color: "var(--success)" }} />
            {project.doneCount} done
          </span>
        </div>
      </div>
    </div>
  );
}
