"use client";

import { useCallback, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCorners,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  horizontalListSortingStrategy,
} from "@dnd-kit/sortable";
import { KanbanColumn } from "@/components/board/kanban-column";
import { TaskCard } from "@/components/board/task-card";
import { AddColumn } from "@/components/board/add-column";
import { BulkBar, useBulkUpdate } from "@/components/list/bulk-bar";
import { ManageColumns } from "@/components/board/manage-columns";
import { useProject } from "@/components/project/project-context";
import { warnIfWaiting } from "@/components/views/use-extras";
import { qk, type TaskWithLabels } from "@/lib/queries";
import { moveTask } from "@/lib/actions/tasks";
import { reorderStatuses } from "@/lib/actions/statuses";
import { POSITION_STEP } from "@/lib/constants";
import { canWrite } from "@/lib/rbac";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { NewTaskShortcut } from "@/components/views/new-task-dialog";
import { ViewToolbar } from "@/components/views/view-toolbar";
import { useProjectView, type ProjectViewProps } from "@/components/views/use-project-view";
import { Columns3 } from "lucide-react";
import { toast } from "sonner";
import type { TaskStatus } from "@/lib/database.types";

export function BoardView(props: ProjectViewProps) {
  const { orgId, projectId, role } = useProject();
  const {
    view,
    setView,
    tasks,
    filtered: filteredTasks,
    statuses,
    labels,
    members,
    doneIds,
    today,
  } = useProjectView(props);
  const queryClient = useQueryClient();
  const writable = canWrite(role);
  const [activeTask, setActiveTask] = useState<TaskWithLabels | null>(null);
  const [activeColumn, setActiveColumn] = useState<TaskStatus | null>(null);
  const [addingStatusId, setAddingStatusId] = useState<string | null>(null);

  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const bulkUpdate = useBulkUpdate();
  // Only what the filters let through: a change must never reach a task that isn't on screen.
  const selected = useMemo(() => filteredTasks.filter((t) => picked.has(t.id)), [filteredTasks, picked]);
  const clear = () => setPicked(new Set());
  const onSelect = useCallback((ids: string[], on: boolean) => {
    setPicked((old) => {
      const next = new Set(old);
      for (const id of ids) if (on) next.add(id); else next.delete(id);
      return next;
    });
  }, []);
  // Dragging a selected card takes the others along.
  const group = activeTask && selected.some((t) => t.id === activeTask.id) ? selected : [];

  const [manageOpen, setManageOpen] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );

  const byStatus = useMemo(() => {
    const map = new Map<string, TaskWithLabels[]>();
    for (const s of statuses) map.set(s.id, []);
    const unassigned: TaskWithLabels[] = [];
    for (const t of [...filteredTasks].sort((a, b) => a.position - b.position)) {
      if (t.status_id && map.has(t.status_id)) map.get(t.status_id)!.push(t);
      else unassigned.push(t);
    }
    return { map, unassigned };
  }, [statuses, filteredTasks]);

  function moveColumn(statusId: string, dir: "left" | "right") {
    const ordered = [...statuses].sort((a, b) => a.position - b.position);
    const i = ordered.findIndex((s) => s.id === statusId);
    const j = dir === "left" ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= ordered.length) return;
    const a = ordered[i];
    const b = ordered[j];
    queryClient.setQueryData<TaskStatus[]>(qk.statuses(projectId), (old) =>
      (old ?? []).map((s) =>
        s.id === a.id
          ? { ...s, position: b.position }
          : s.id === b.id
            ? { ...s, position: a.position }
            : s,
      ),
    );
    reorderStatuses([
      { id: a.id, position: b.position },
      { id: b.id, position: a.position },
    ]).then((res) => {
      if (res.error) {
        toast.error(res.error);
        queryClient.invalidateQueries({ queryKey: qk.statuses(projectId) });
      }
    });
  }

  // Reorder columns by their ids (active first, dropped onto target).
  function reorderColumns(activeId: string, overStatusId: string) {
    const ordered = [...statuses].sort((a, b) => a.position - b.position);
    const from = ordered.findIndex((s) => s.id === activeId);
    const to = ordered.findIndex((s) => s.id === overStatusId);
    if (from < 0 || to < 0 || from === to) return;
    const next = arrayMove(ordered, from, to);
    const updates = next.map((s, i) => ({ id: s.id, position: i }));
    queryClient.setQueryData<TaskStatus[]>(qk.statuses(projectId), (old) =>
      (old ?? []).map((s) => {
        const u = updates.find((x) => x.id === s.id);
        return u ? { ...s, position: u.position } : s;
      }),
    );
    reorderStatuses(updates).then((res) => {
      if (res.error) {
        toast.error(res.error);
        queryClient.invalidateQueries({ queryKey: qk.statuses(projectId) });
      }
    });
  }

  function onDragStart(e: DragStartEvent) {
    const data = e.active.data.current as { type?: string } | undefined;
    if (data?.type === "column-sort") {
      setActiveColumn(statuses.find((s) => s.id === e.active.id) ?? null);
      return;
    }
    const t = tasks.find((x) => x.id === e.active.id);
    setActiveTask(t ?? null);
  }

  function onDragEnd(e: DragEndEvent) {
    setActiveTask(null);
    const wasColumn = activeColumn;
    setActiveColumn(null);
    const { active, over } = e;
    if (!over) return;

    // Column reorder branch.
    if (wasColumn || (active.data.current as { type?: string })?.type === "column-sort") {
      const overData = over.data.current as
        | { type?: string; statusId?: string; task?: TaskWithLabels }
        | undefined;
      const overStatusId =
        overData?.statusId ?? overData?.task?.status_id ?? String(over.id);
      reorderColumns(String(active.id), overStatusId);
      return;
    }

    const activeId = String(active.id);
    const moved = tasks.find((t) => t.id === activeId);
    if (!moved) return;

    // Resolve destination column.
    const overData = over.data.current as
      | { type: "column" | "column-sort"; statusId: string }
      | { type: "task"; task: TaskWithLabels }
      | undefined;
    let destStatus: string | null;
    let overTaskId: string | null = null;
    if (overData?.type === "column" || overData?.type === "column-sort") {
      destStatus = overData.statusId;
    } else if (overData?.type === "task") {
      destStatus = overData.task.status_id;
      overTaskId = overData.task.id;
    } else {
      destStatus = moved.status_id;
    }

    const column = [...tasks]
      .filter((t) => t.status_id === destStatus && t.id !== activeId)
      .sort((a, b) => a.position - b.position);

    let index = column.length;
    if (overTaskId) {
      const i = column.findIndex((t) => t.id === overTaskId);
      if (i >= 0) index = i;
    }

    const prev = column[index - 1]?.position;
    const next = column[index]?.position;
    let newPos: number;
    if (prev == null && next == null) newPos = POSITION_STEP;
    else if (prev == null) newPos = next! / 2;
    else if (next == null) newPos = prev + POSITION_STEP;
    else newPos = (prev + next) / 2;

    // The rest of the selection follows the card that was dragged.
    const rest = selected.some((t) => t.id === activeId)
      ? selected.filter((t) => t.id !== activeId && t.status_id !== destStatus).map((t) => t.id)
      : [];
    const still = destStatus === moved.status_id && newPos === moved.position;
    if (still && rest.length === 0) return;

    // Optimistic update.
    queryClient.setQueryData<TaskWithLabels[]>(qk.tasks(projectId), (old) =>
      (old ?? []).map((t) =>
        t.id === activeId
          ? { ...t, status_id: destStatus, position: newPos }
          : rest.includes(t.id)
            ? { ...t, status_id: destStatus }
            : t,
      ),
    );

    if (destStatus !== moved.status_id)
      warnIfWaiting(queryClient, projectId, activeId, destStatus);
    if (rest.length > 0 && destStatus) {
      void moveGroup(still ? null : { id: activeId, position: newPos }, rest, destStatus);
      return;
    }
    moveTask(activeId, orgId, destStatus, newPos).then((res) => {
      if (res.error) toast.error(res.error);
      // A finished task may free others, or bring its next repeat.
      if (res.error || destStatus !== moved.status_id)
        queryClient.invalidateQueries({ queryKey: qk.tasks(projectId) });
    });
  }

  // One after the other, so the tasks are only read again once all have moved.
  async function moveGroup(first: { id: string; position: number } | null, rest: string[], statusId: string) {
    clear();
    let error: string | null = null;
    try {
      if (first) error = (await moveTask(first.id, orgId, statusId, first.position)).error;
    } catch {
      error = "Couldn't reach the server.";
    }
    const res = error ? { changed: [], error } : await bulkUpdate(rest, { kind: "status", statusId });
    if (res.error) {
      toast.error(res.error);
      queryClient.invalidateQueries({ queryKey: qk.tasks(projectId) });
      return;
    }
    const n = res.changed.length + (first ? 1 : 0);
    toast.success(`${n} tasks moved to ${statuses.find((s) => s.id === statusId)?.name ?? "the column"}`);
  }

  return (
    <div className="relative flex h-full flex-col">
      <ViewToolbar
        view={view}
        setView={setView}
        statuses={statuses}
        labels={labels}
        members={members}
        shown={filteredTasks.length}
        total={tasks.length}
      >
        {writable && (
          <Button variant="outline" size="sm" onClick={() => setManageOpen(true)}>
            <Columns3 className="size-4" /> Columns
          </Button>
        )}
      </ViewToolbar>

      <DndContext
        id="board-dnd"
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
      >
        <div
          className={cn(
            "flex min-h-0 flex-1 gap-4 overflow-x-auto overflow-y-hidden p-6",
            selected.length > 0 && "pb-20",
          )}
        >
          <SortableContext
            items={statuses.map((s) => s.id)}
            strategy={horizontalListSortingStrategy}
          >
            {statuses.map((status, i) => (
              <KanbanColumn
                key={status.id}
                status={status}
                tasks={byStatus.map.get(status.id) ?? []}
                labels={labels}
                members={members}
                doneIds={doneIds}
                adding={addingStatusId === status.id}
                onStartAdd={(id) => setAddingStatusId(id)}
                onCloseAdd={() => setAddingStatusId(null)}
                canMoveLeft={i > 0}
                canMoveRight={i < statuses.length - 1}
                onMove={(dir) => moveColumn(status.id, dir)}
                picked={picked}
                selecting={selected.length > 0}
                lifting={group.length > 1}
                onSelect={writable ? onSelect : undefined}
              />
            ))}
          </SortableContext>
          {writable && <AddColumn count={statuses.length} />}
          {statuses.length === 0 && !writable && (
            <p className="text-sm text-muted-foreground">No board columns yet.</p>
          )}
        </div>

        <DragOverlay>
          {activeTask ? (
            <div className="relative">
              <TaskCard task={activeTask} labels={labels} members={members} doneIds={doneIds} overlay />
              {group.length > 1 && (
                <span className="absolute -top-2 -right-2 flex h-6 min-w-6 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground tabular-nums shadow-md">
                  {group.length}
                </span>
              )}
            </div>
          ) : activeColumn ? (
            <div className="w-64 rounded-[var(--radius)] border bg-card p-2 shadow-lg">
              <div className="flex items-center gap-2 px-1.5 py-1">
                <span
                  className="size-2.5 rounded-full"
                  style={{ backgroundColor: activeColumn.color ?? "#94a3b8" }}
                />
                <span className="text-[13px] font-semibold">{activeColumn.name}</span>
              </div>
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {writable && selected.length > 0 && (
        <BulkBar selected={selected} statuses={statuses} labels={labels} today={today} onClear={clear} />
      )}
      <ManageColumns
        open={manageOpen}
        onOpenChange={setManageOpen}
        orgId={orgId}
        projectId={projectId}
        statuses={statuses}
      />
      <NewTaskShortcut />
    </div>
  );
}
