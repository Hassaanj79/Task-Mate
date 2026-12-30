"use client";

import { useState, useTransition } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useDroppable } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Plus,
  MoreHorizontal,
  Pencil,
  Trash2,
  ArrowLeft,
  ArrowRight,
  GripVertical,
  ListChecks,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import { TaskCard } from "@/components/board/task-card";
import { InlineQuickAdd } from "@/components/board/inline-quick-add";
import { useProject } from "@/components/project/project-context";
import { canWrite } from "@/lib/rbac";
import { renameStatus, deleteStatus } from "@/lib/actions/statuses";
import { qk } from "@/lib/queries";
import { toast } from "sonner";
import type { Label, Profile, TaskStatus } from "@/lib/database.types";
import type { TaskWithLabels } from "@/lib/queries";

export function KanbanColumn({
  status,
  tasks,
  labels,
  members,
  doneIds,
  adding,
  onStartAdd,
  onCloseAdd,
  canMoveLeft,
  canMoveRight,
  onMove,
  picked,
  selecting,
  lifting,
  onSelect,
}: {
  status: TaskStatus;
  tasks: TaskWithLabels[];
  labels: Label[];
  members: Profile[];
  doneIds: Set<string>;
  adding: boolean;
  onStartAdd: (statusId: string) => void;
  onCloseAdd: () => void;
  canMoveLeft?: boolean;
  canMoveRight?: boolean;
  onMove?: (dir: "left" | "right") => void;
  picked: ReadonlySet<string>;
  selecting: boolean;
  /** The selected cards are being dragged. */
  lifting: boolean;
  onSelect?: (ids: string[], on: boolean) => void;
}) {
  const { role, projectId } = useProject();
  const queryClient = useQueryClient();
  const writable = canWrite(role);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(status.name);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [, start] = useTransition();

  // Column reordering (horizontal sortable).
  const {
    setNodeRef: setSortableRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: status.id,
    data: { type: "column-sort", statusId: status.id },
    disabled: !writable || renaming,
  });

  // Task drop target (distinct id so it doesn't clash with the sortable id).
  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: `drop-${status.id}`,
    data: { type: "column", statusId: status.id },
  });

  function saveName() {
    setRenaming(false);
    if (name.trim() && name !== status.name) {
      start(async () => {
        const res = await renameStatus(status.id, name.trim());
        if (res.error) toast.error(res.error);
        else queryClient.invalidateQueries({ queryKey: qk.statuses(projectId) });
      });
    } else {
      setName(status.name);
    }
  }

  function doDelete() {
    setConfirmDelete(false);
    start(async () => {
      const res = await deleteStatus(status.id);
      if (res.error) toast.error(res.error);
      else {
        toast.success("Column deleted");
        queryClient.invalidateQueries({ queryKey: qk.statuses(projectId) });
        queryClient.invalidateQueries({ queryKey: qk.tasks(projectId) });
      }
    });
  }

  return (
    <div
      ref={setSortableRef}
      style={
        {
          transform: CSS.Translate.toString(transform),
          transition,
          "--tone": status.color ?? "#94a3b8",
        } as React.CSSProperties
      }
      {...attributes}
      className={cn(
        "group/col flex h-full min-h-0 w-64 shrink-0 flex-col rounded-xl border-t-3 border-(--tone) bg-[color-mix(in_srgb,var(--tone)_var(--tone-mix),var(--background))]",
        isDragging && "opacity-50",
      )}
    >
      <div className="flex shrink-0 items-center justify-between px-3 pt-2 pb-1">
        <div className="flex min-w-0 items-center gap-1.5">
          {writable && (
            <button
              {...listeners}
              className="-ml-1 flex size-5 cursor-grab items-center justify-center rounded text-muted-foreground opacity-0 transition hover:text-foreground group-hover/col:opacity-100 active:cursor-grabbing"
              title="Drag to reorder"
              aria-label="Drag column"
            >
              <GripVertical className="size-4" />
            </button>
          )}
          <span
            className="size-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: status.color ?? "#94a3b8" }}
          />
          {renaming ? (
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={saveName}
              onKeyDown={(e) => {
                if (e.key === "Enter") saveName();
                if (e.key === "Escape") {
                  setName(status.name);
                  setRenaming(false);
                }
              }}
              className="w-28 rounded border bg-card px-1 text-[13px] font-semibold outline-none"
            />
          ) : (
            <span className="truncate text-[13px] font-semibold">{status.name}</span>
          )}
          <span className="rounded-full bg-card px-1.5 text-xs leading-5 font-semibold text-secondary-foreground tabular-nums">
            {tasks.length}
          </span>
        </div>
        {writable && (
          <div className="flex items-center gap-0.5">
            <button
              onClick={() => onStartAdd(status.id)}
              title="Add task"
              className="flex size-6 items-center justify-center rounded-md text-muted-foreground transition hover:bg-accent hover:text-accent-foreground"
            >
              <Plus className="size-4" />
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex size-6 items-center justify-center rounded-md text-muted-foreground transition hover:bg-accent hover:text-accent-foreground">
                  <MoreHorizontal className="size-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {onSelect && tasks.length > 0 && (
                  <DropdownMenuItem onClick={() => onSelect(tasks.map((t) => t.id), true)}>
                    <ListChecks className="size-4" /> Select all tasks
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={() => setRenaming(true)}>
                  <Pencil className="size-4" /> Rename
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!canMoveLeft}
                  onClick={() => onMove?.("left")}
                >
                  <ArrowLeft className="size-4" /> Move left
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!canMoveRight}
                  onClick={() => onMove?.("right")}
                >
                  <ArrowRight className="size-4" /> Move right
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => setConfirmDelete(true)}
                  variant="destructive"
                >
                  <Trash2 className="size-4" /> Delete column
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>

      <div
        ref={setDropRef}
        className={cn(
          "flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto rounded-lg border-[1.5px] p-1.5 transition-colors",
          isOver ? "border-(--tone)" : "border-transparent",
        )}
      >
        <SortableContext
          items={tasks.map((t) => t.id)}
          strategy={verticalListSortingStrategy}
        >
          {tasks.map((t) => (
            <TaskCard
              key={t.id}
              task={t}
              labels={labels}
              members={members}
              doneIds={doneIds}
              selected={picked.has(t.id)}
              selecting={selecting}
              lifted={lifting && picked.has(t.id)}
              onSelect={onSelect}
            />
          ))}
        </SortableContext>

        {adding && writable && (
          <InlineQuickAdd statusId={status.id} onClose={onCloseAdd} />
        )}

        {writable && !adding && tasks.length === 0 && (
          <button
            onClick={() => onStartAdd(status.id)}
            className="flex items-center justify-center gap-1.5 rounded-[var(--radius)] border-[1.5px] border-dashed px-3 py-3 text-xs font-medium text-muted-foreground transition hover:border-primary hover:bg-card hover:text-accent-foreground"
            style={{ borderColor: "var(--border-strong)" }}
          >
            <Plus className="size-4" /> Add task
          </button>
        )}

        {writable && !adding && tasks.length > 0 && (
          <button
            onClick={() => onStartAdd(status.id)}
            className="flex items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-medium text-muted-foreground transition hover:bg-accent hover:text-accent-foreground"
          >
            <Plus className="size-4" /> Add task
          </button>
        )}
      </div>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{status.name}” column?</AlertDialogTitle>
            <AlertDialogDescription>
              Tasks in this column won&apos;t be deleted, but they&apos;ll lose
              their status until you move them to another column.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={doDelete}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
