"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  ChevronDown,
  ChevronRight,
  FolderKanban,
  FolderPlus,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useShell } from "@/components/app/shell-context";
import { ManageAccess } from "@/components/project/manage-access";
import { ProjectDialog } from "@/components/project/project-dialog";
import { ProjectIcon } from "@/components/project/project-icon";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { deleteProject, setProjectArchived } from "@/lib/actions/projects";
import type { Project } from "@/lib/database.types";
import { projectTree } from "@/lib/project-tree";
import { canManageMembers, canWrite } from "@/lib/rbac";

type TreeProject = Pick<Project, "id" | "name" | "color" | "icon" | "parent_id">;

/** Every project with its sub-projects, and what can be done with them. */
export function ProjectTree() {
  const { activeSlug, activeOrg, projects, role, currentUserId } = useShell();
  const base = `/${activeSlug}`;
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<TreeProject | null>(null);
  const [subParent, setSubParent] = useState<TreeProject | null>(null);
  const [accessOf, setAccessOf] = useState<TreeProject | null>(null);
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
                orgSlug={activeSlug}
                writable={writable}
                manageAccess={canManageMembers(role)}
                onEdit={setEditing}
                onAddSub={setSubParent}
                onAccess={setAccessOf}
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
      {editing && (
        <ProjectDialog
          open={!!editing}
          onOpenChange={(v) => !v && setEditing(null)}
          orgId={activeOrg.id}
          orgSlug={activeSlug}
          project={editing}
        />
      )}
      {subParent && (
        <ProjectDialog
          open={!!subParent}
          onOpenChange={(v) => !v && setSubParent(null)}
          orgId={activeOrg.id}
          orgSlug={activeSlug}
          parentId={subParent.id}
          parentName={subParent.name}
        />
      )}
      {accessOf && (
        <ManageAccess
          open={!!accessOf}
          onOpenChange={(v) => !v && setAccessOf(null)}
          orgId={activeOrg.id}
          orgSlug={activeSlug}
          projectId={accessOf.id}
          projectName={accessOf.name}
          creatorId={currentUserId}
        />
      )}
    </div>
  );
}

function ProjectRow({
  project,
  depth,
  childrenOf,
  base,
  orgSlug,
  writable,
  manageAccess,
  onEdit,
  onAddSub,
  onAccess,
}: {
  project: TreeProject;
  depth: number;
  childrenOf: Map<string | null, TreeProject[]>;
  base: string;
  orgSlug: string;
  writable: boolean;
  manageAccess: boolean;
  onEdit: (p: TreeProject) => void;
  onAddSub: (p: TreeProject) => void;
  onAccess: (p: TreeProject) => void;
}) {
  const router = useRouter();
  const [, start] = useTransition();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const href = `${base}/projects/${project.id}/board`;
  const kids = childrenOf.get(project.id) ?? [];

  function archive() {
    start(async () => {
      const res = await setProjectArchived(project.id, orgSlug, true);
      if (res?.error) toast.error(res.error);
      else {
        toast.success("Project archived");
        router.refresh();
      }
    });
  }

  function remove() {
    setConfirmDelete(false);
    start(async () => {
      const res = await deleteProject(project.id, orgSlug);
      if (res?.error) toast.error(res.error);
      else {
        toast.success("Project deleted");
        router.refresh();
      }
    });
  }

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
      {writable && (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <button aria-label={`More for ${project.name}`}
              className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition hover:bg-secondary hover:text-foreground">
              <MoreHorizontal className="size-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              onClick={() => onAddSub(project)}
              className="whitespace-nowrap"
            >
              <FolderPlus className="size-4 shrink-0" /> Sub-project
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onEdit(project)}>
              <Pencil className="size-4" /> Edit
            </DropdownMenuItem>
            {manageAccess && (
              <DropdownMenuItem onClick={() => onAccess(project)}>
                <Lock className="size-4" /> Manage access
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={archive}>
              <Archive className="size-4" /> Archive
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => setConfirmDelete(true)}
              className="text-destructive focus:text-destructive"
            >
              <Trash2 className="size-4" /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{project.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes the project and all of its tasks,
              comments, and attachments. To keep it recoverable for 30 days,
              archive it instead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={remove}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
    {expanded &&
      kids.map((child) => (
        <ProjectRow
          key={child.id}
          project={child}
          depth={depth + 1}
          childrenOf={childrenOf}
          base={base}
          orgSlug={orgSlug}
          writable={writable}
          manageAccess={manageAccess}
          onEdit={onEdit}
          onAddSub={onAddSub}
          onAccess={onAccess}
        />
      ))}
    </>
  );
}
