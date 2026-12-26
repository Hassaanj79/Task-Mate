"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, Plus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Section } from "@/components/task/property-row";
import { Checkbox } from "@/components/ui/checkbox";
import { AssigneePicker } from "@/components/task/assignee-picker";
import { DueDateBadge, PriorityFlag } from "@/components/task/task-bits";
import { useProject } from "@/components/project/project-context";
import { fetchSubtasks, qk } from "@/lib/queries";
import {
  archiveTask,
  createTask,
  restoreTask,
  setTaskAssignee,
  updateTaskFields,
} from "@/lib/actions/tasks";
import { completeStatusId, doneStatusIds, openStatusId } from "@/lib/status";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import type { TaskStatus } from "@/lib/database.types";

// Subtasks are ordinary tasks with a parent_id: each opens in the task panel
// with its own description, dates, assignees, comments and subtasks.
export function SubtaskList({
  parentId,
  statuses,
  canWrite,
}: {
  parentId: string;
  statuses: TaskStatus[];
  canWrite: boolean;
}) {
  const { orgId, projectId, members, setOpenTaskId } = useProject();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");

  const { data: subtasks = [] } = useQuery({
    queryKey: qk.subtasks(parentId),
    queryFn: () => fetchSubtasks(parentId),
  });

  const doneIds = doneStatusIds(statuses);
  const isDone = (statusId: string | null) => statusId !== null && doneIds.has(statusId);

  function refresh() {
    queryClient.invalidateQueries({ queryKey: qk.subtasks(parentId) });
    // Cards show subtask progress.
    queryClient.invalidateQueries({ queryKey: qk.tasks(projectId) });
  }

  function settle(res: { error: string | null }) {
    if (res.error) toast.error(res.error);
    else refresh();
    return !res.error;
  }

  async function add() {
    const t = title.trim();
    if (!t) return;
    const res = await createTask({
      orgId,
      projectId,
      statusId: openStatusId(statuses),
      title: t,
      parentId,
    });
    if (settle({ error: res.error })) setTitle("");
  }

  async function toggle(id: string, done: boolean) {
    const target = done ? completeStatusId(statuses) : openStatusId(statuses);
    if (!target) {
      toast.error(
        `This project has no ${done ? "Done" : "open"} column. Set one under Columns on the board.`,
      );
      return;
    }
    settle(await updateTaskFields(id, orgId, { status_id: target }));
  }

  async function archive(id: string) {
    if (!settle(await archiveTask(id))) return;
    toast("Subtask archived", {
      description: "Kept for 30 days in the archive.",
      action: { label: "Undo", onClick: async () => settle(await restoreTask(id)) },
    });
  }

  const done = subtasks.filter((s) => isDone(s.status_id)).length;

  return (
    <Section title="Subtasks" count={subtasks.length > 0 ? `${done} / ${subtasks.length}` : null}>
      {subtasks.length > 0 && (
        <div className="mb-2 h-1 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-success transition-[width]"
            style={{ width: `${(done / subtasks.length) * 100}%` }}
          />
        </div>
      )}
      {subtasks.map((s) => {
        const complete = isDone(s.status_id);
        return (
          <div
            key={s.id}
            className="group flex min-h-10 items-center gap-2.5 border-b px-1.5 py-1 hover:bg-muted/60"
          >
            <Checkbox
              checked={complete}
              disabled={!canWrite}
              aria-label={`Complete ${s.title}`}
              onCheckedChange={(v) => toggle(s.id, Boolean(v))}
            />
            <button
              type="button"
              onClick={() => setOpenTaskId(s.id)}
              className={cn(
                "min-w-0 flex-1 truncate text-left text-sm hover:underline",
                complete && "text-muted-foreground line-through",
              )}
            >
              {s.title}
            </button>
            <PriorityFlag priority={s.priority} />
            <DueDateBadge due={s.due_date} done={complete} />
            <AssigneePicker
              value={s.assignee_ids}
              members={members}
              disabled={!canWrite}
              onToggle={async (userId, attach) =>
                settle(await setTaskAssignee(s.id, orgId, userId, attach))
              }
            />
            {canWrite && (
              <button
                type="button"
                onClick={() => archive(s.id)}
                aria-label={`Archive ${s.title}`}
                title="Archive subtask"
                className="text-muted-foreground opacity-0 transition hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
              >
                <Archive className="size-3.5" />
              </button>
            )}
          </div>
        );
      })}
      {canWrite && (
        <div className="flex items-center gap-2 px-1.5 pt-1">
          <Plus className="size-4 text-muted-foreground" />
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Add a subtask"
            className="h-8 border-0 px-0 shadow-none focus-visible:ring-0"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
            }}
          />
        </div>
      )}
    </Section>
  );
}
