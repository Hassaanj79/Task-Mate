"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Archive, RotateCcw, Trash2 } from "lucide-react";
import { EmptyState } from "@/components/app/empty-state";
import { PageBody, PageHeader } from "@/components/app/page-header";
import { listClass, Section } from "@/components/app/section";
import { Button } from "@/components/ui/button";
import { ProjectTile } from "@/components/project/project-icon";
import { RemoveProject } from "@/components/project/project-menu";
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
import { restoreTask, deleteTask } from "@/lib/actions/tasks";
import { setProjectArchived } from "@/lib/actions/projects";
import { toast } from "sonner";

export type ArchivedItem = {
  id: string;
  kind: "task" | "project";
  title: string;
  subtitle: string;
  archivedAt: string;
  color: string | null;
  icon: string | null;
};

const RETENTION_DAYS = 30;

function daysLeft(archivedAt: string) {
  const ms = new Date(archivedAt).getTime() + RETENTION_DAYS * 86400000 - Date.now();
  return Math.max(0, Math.ceil(ms / 86400000));
}

export function ArchiveView({
  orgSlug,
  projects,
  tasks,
  writable,
}: {
  orgSlug: string;
  writable: boolean;
  projects: ArchivedItem[];
  tasks: ArchivedItem[];
}) {
  const router = useRouter();
  const [, start] = useTransition();
  const [asking, setAsking] = useState<ArchivedItem | null>(null);

  function restore(item: ArchivedItem) {
    start(async () => {
      const res =
        item.kind === "task"
          ? await restoreTask(item.id)
          : await setProjectArchived(item.id, orgSlug, false);
      if (res?.error) toast.error(res.error);
      else {
        toast.success("Restored");
        router.refresh();
      }
    });
  }

  function purge(item: ArchivedItem) {
    start(async () => {
      const res = await deleteTask(item.id);
      if (res?.error) toast.error(res.error);
      else {
        toast.success("Deleted permanently");
        router.refresh();
      }
    });
  }

  const empty = projects.length === 0 && tasks.length === 0;

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        text={`Archived items are kept for ${RETENTION_DAYS} days, then permanently deleted automatically.${writable ? " Restore anything you want to keep." : ""}`}
      />
      <PageBody>
          {empty && <EmptyState title="The archive is empty" text="Tasks and projects you archive can be restored from here." />}

          {projects.length > 0 && (
            <Section title="Projects" count={projects.length}>
              <div className={listClass}>
              {projects.map((p) => (
                <Row
                  key={p.id}
                  item={p}
                  writable={writable}
                  onRestore={() => restore(p)}
                  onPurge={() => setAsking(p)}
                />
              ))}
              </div>
            </Section>
          )}

          {tasks.length > 0 && (
            <Section title="Tasks" count={tasks.length}>
              <div className={listClass}>
              {tasks.map((t) => (
                <Row
                  key={t.id}
                  item={t}
                  writable={writable}
                  onRestore={() => restore(t)}
                  onPurge={() => setAsking(t)}
                />
              ))}
              </div>
            </Section>
          )}
      </PageBody>

      {asking?.kind === "project" && (
        <RemoveProject
          action="delete"
          project={{ id: asking.id, name: asking.title }}
          onClose={() => setAsking(null)}
        />
      )}
      {asking?.kind === "task" && (
        <AlertDialog open onOpenChange={(v) => !v && setAsking(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete “{asking.title}”?</AlertDialogTitle>
              <AlertDialogDescription>
                The task, its subtasks, comments and attachments are deleted for good. This can&apos;t be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => purge(asking)}
                className="bg-destructive text-white hover:bg-destructive/90"
              >
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}

function Row({
  item,
  writable,
  onRestore,
  onPurge,
}: {
  item: ArchivedItem;
  writable: boolean;
  onRestore: () => void;
  onPurge: () => void;
}) {
  const left = daysLeft(item.archivedAt);
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      {item.kind === "project" ? (
        <ProjectTile icon={item.icon} color={item.color} className="size-8" />
      ) : (
        <span className="flex size-8 items-center justify-center rounded-lg bg-secondary text-muted-foreground">
          <Archive className="size-4" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13.5px] font-medium">{item.title}</p>
        <p className="truncate text-[12px] text-muted-foreground">
          {item.subtitle}
        </p>
      </div>
      <span
        className={`text-[12px] font-medium ${left <= 5 ? "text-destructive" : "text-muted-foreground"}`}
      >
        {left} day{left === 1 ? "" : "s"} left
      </span>
      {writable && (
        <>
          <Button variant="ghost" size="sm" onClick={onRestore}>
            <RotateCcw className="size-3.5" /> Restore
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground hover:text-destructive"
            onClick={onPurge}
            title="Delete permanently"
            aria-label={`Delete ${item.title} permanently`}
          >
            <Trash2 className="size-4" />
          </Button>
        </>
      )}
    </div>
  );
}
