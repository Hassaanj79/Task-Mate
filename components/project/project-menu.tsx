"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Archive, FolderPlus, Lock, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useRole, useShell } from "@/components/app/shell-context";
import { ManageAccess } from "@/components/project/manage-access";
import { ProjectDialog } from "@/components/project/project-dialog";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { deleteProject, setProjectArchived } from "@/lib/actions/projects";
import type { Project } from "@/lib/database.types";
import { projectsBelow } from "@/lib/project-tree";
import { canManageMembers, canWrite } from "@/lib/rbac";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

type MenuProject = Pick<Project, "id" | "name" | "color" | "icon">;
type Named = { id: string; name: string };

/** What can be done with a project, behind three dots. Nothing for viewers. */
export function ProjectMenu({ project, className }: { project: MenuProject; className?: string }) {
  const { activeSlug, activeOrg, currentUserId } = useShell();
  const role = useRole("tasks");
  const [open, setOpen] = useState<"sub" | "edit" | "access" | "archive" | "delete" | null>(null);
  if (!canWrite(role)) return null;
  const close = () => setOpen(null);
  const dialog = {
    open: true,
    onOpenChange: (v: boolean) => !v && close(),
    orgId: activeOrg.id,
    orgSlug: activeSlug,
  };

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            aria-label={`More for ${project.name}`}
            className={cn(
              "flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition hover:bg-secondary hover:text-foreground",
              className,
            )}
          >
            <MoreHorizontal className="size-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-52 [&_[role=menuitem]]:gap-2.5 [&_[role=menuitem]]:px-2 [&_[role=menuitem]]:py-1.5 [&_[role=menuitem]]:whitespace-nowrap">
          <DropdownMenuItem onClick={() => setOpen("sub")}>
            <FolderPlus className="size-4" /> Add sub-project
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setOpen("edit")}>
            <Pencil className="size-4" /> Edit
          </DropdownMenuItem>
          {canManageMembers(role) && (
            <DropdownMenuItem onClick={() => setOpen("access")}>
              <Lock className="size-4" /> Manage access
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={() => setOpen("archive")}>
            <Archive className="size-4" /> Archive
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => setOpen("delete")}>
            <Trash2 className="size-4" /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {open === "edit" && <ProjectDialog {...dialog} project={project} />}
      {open === "sub" && <ProjectDialog {...dialog} parentId={project.id} parentName={project.name} />}
      {open === "access" && (
        <ManageAccess
          {...dialog}
          projectId={project.id}
          projectName={project.name}
          creatorId={currentUserId}
        />
      )}
      {(open === "archive" || open === "delete") && (
        <RemoveProject action={open} project={project} onClose={close} />
      )}
    </>
  );
}

/** Asks before a project is deleted or archived, naming the sub-projects that go with it. */
export function RemoveProject({
  action,
  project,
  onClose,
}: {
  action: "archive" | "delete";
  project: Named;
  onClose: () => void;
}) {
  const { activeSlug, activeOrg } = useShell();
  const router = useRouter();
  const [pending, start] = useTransition();
  // Archived ones too: the menu doesn't know them, but they're deleted as well.
  const { data: below, isError } = useQuery({
    queryKey: ["projects-below", project.id],
    queryFn: async () => {
      const { data, error } = await createClient()
        .from("projects")
        .select("id, name, parent_id")
        .eq("org_id", activeOrg.id)
        .order("created_at");
      if (error) throw error;
      return projectsBelow(data, project.id);
    },
    staleTime: 0,
    gcTime: 0,
    retry: 1,
  });
  const deleting = action === "delete";
  const n = below?.length ?? 0;
  const them = n === 1 ? "its sub-project" : `its ${n} sub-projects`;

  function go() {
    start(async () => {
      const res = deleting
        ? await deleteProject(project.id, activeSlug)
        : await setProjectArchived(project.id, activeSlug, true);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(deleting ? "Project deleted" : "Project archived");
      onClose();
      // Not on a page of something that's gone.
      const gone = [project.id, ...(deleting ? (below ?? []).map((p) => p.id) : [])];
      if (gone.some((id) => window.location.pathname.includes(`/projects/${id}/`)))
        router.push(`/${activeSlug}/projects`);
      else router.refresh();
    });
  }

  return (
    <AlertDialog open onOpenChange={(v) => !v && !pending && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {deleting ? "Delete" : "Archive"} “{project.name}”{deleting && n > 0 && ` and ${them}`}?
          </AlertDialogTitle>
          <AlertDialogDescription>
            {deleting
              ? "All tasks, comments, attachments and forms in it are deleted for good. This can't be undone."
              : "You can restore it from the Archive for 30 days. After that it's deleted for good."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {isError && (
          <p role="alert" className="text-sm text-destructive">
            Couldn&apos;t check for sub-projects. Any it has are deleted along with it.
          </p>
        )}
        {n > 0 && (
          <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm">
            <p className="font-medium">
              {deleting
                ? `${n === 1 ? "This sub-project is" : "These sub-projects are"} deleted too, with everything in ${n === 1 ? "it" : "them"}:`
                : `${n === 1 ? "This sub-project isn't" : "These sub-projects aren't"} archived, but ${n === 1 ? "is" : "are"} deleted along with it after 30 days:`}
            </p>
            <ul className="mt-1.5 max-h-40 list-disc overflow-y-auto pl-5">
              {below!.map((p) => (
                <li key={p.id} className="break-words">
                  {p.name}
                </li>
              ))}
            </ul>
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={pending || (!below && !isError)}
            onClick={(e) => {
              e.preventDefault();
              go();
            }}
            className={deleting ? "bg-destructive text-white hover:bg-destructive/90" : undefined}
          >
            {!deleting ? "Archive" : n > 0 ? `Delete all ${n + 1}` : "Delete"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
