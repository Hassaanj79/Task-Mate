"use client";

import { memo, useState } from "react";
import { MessageSquare, Pencil } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AvatarStack,
  DueDateBadge,
  LabelChip,
  PriorityFlag,
  SubtaskProgress,
  TaskTypeIcon,
} from "@/components/task/task-bits";
import { AssigneePicker } from "@/components/task/assignee-picker";
import { DateMenu, PriorityMenu, StatusMenu } from "@/components/task/field-menus";
import { Dot } from "@/components/views/view-toolbar";
import type { useTaskMutations } from "@/components/views/use-task-mutations";
import { dayToTimestamp } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { TaskWithLabels } from "@/lib/queries";
import type { ViewContext } from "@/lib/view-config";

const cell = "h-10 px-2 align-middle";
const edit =
  "flex min-h-7 max-w-full items-center rounded-md px-1.5 text-left text-sm hover:bg-accent";
const dash = <span className="text-muted-foreground">—</span>;

export const ListRow = memo(function ListRow({
  task,
  ctx,
  writable,
  selected,
  onSelect,
  onOpen,
  mutations,
}: {
  task: TaskWithLabels;
  ctx: ViewContext;
  writable: boolean;
  selected: boolean;
  onSelect: (id: string, on: boolean, range: boolean) => void;
  onOpen: (id: string) => void;
  mutations: ReturnType<typeof useTaskMutations>;
}) {
  const [renaming, setRenaming] = useState(false);
  const status = ctx.statuses.find((s) => s.id === task.status_id);
  const done = status?.category === "done";
  const labels = ctx.labels.filter((l) => task.label_ids.includes(l.id));
  const people = ctx.members.filter((m) => task.assignee_ids.includes(m.id));

  function rename(value: string) {
    setRenaming(false);
    const title = value.trim();
    if (title && title !== task.title) mutations.patch(task.id, { title });
  }

  const statusFace = status ? <Dot color={status.color} name={status.name} /> : dash;
  const priorityFace =
    task.priority === "none" ? dash : <PriorityFlag priority={task.priority} showLabel />;

  const date = (field: "start_date" | "due_date", label: string) => {
    const value = task[field];
    const face = value ? (
      <DueDateBadge due={value} done={done || field === "start_date"} />
    ) : (
      dash
    );
    if (!writable) return face;
    return (
      <DateMenu
        label={label}
        value={value}
        today={ctx.today}
        onPick={(day) =>
          mutations.patch(task.id, {
            [field]: day && field === "due_date" ? dayToTimestamp(day) : day,
          })
        }
      >
        <button type="button" aria-label={`${label} of ${task.title}`} className={edit}>
          {face}
        </button>
      </DateMenu>
    );
  };

  return (
    <tr
      // Anywhere that isn't a control opens the task. Clicks in this row's
      // menus also arrive here, from outside the row.
      onClick={(e) => {
        const el = e.target as HTMLElement;
        if (e.currentTarget.contains(el) && !el.closest("button, input")) onOpen(task.id);
      }}
      className={cn("group/row cursor-pointer hover:bg-muted", selected && "bg-accent/50")}
    >
      <td className={cn(cell, "w-10 pl-3")}>
        {writable && (
          <Checkbox
            aria-label={`Select ${task.title}`}
            checked={selected}
            onClick={(e) => {
              e.preventDefault();
              onSelect(task.id, !selected, e.shiftKey);
            }}
            className={cn(
              "transition-opacity focus-visible:opacity-100 group-hover/row:opacity-100",
              !selected && "sm:opacity-30",
            )}
          />
        )}
      </td>
      <td className={cn(cell, "max-w-0")}>
        <div className="flex items-center gap-2">
          <TaskTypeIcon type={task.type} className="size-4 shrink-0" />
          {renaming ? (
            <input
              autoFocus
              aria-label="Task title"
              defaultValue={task.title}
              onBlur={(e) => rename(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") setRenaming(false);
              }}
              className="w-full rounded border bg-card px-1.5 py-1 text-sm font-medium outline-none focus:border-ring"
            />
          ) : (
            <>
              <button
                type="button"
                onClick={() => onOpen(task.id)}
                title={task.title}
                className={cn(
                  "min-w-0 truncate py-2 text-left text-sm font-medium hover:underline",
                  done && "text-muted-foreground line-through",
                )}
              >
                {task.title}
              </button>
              {writable && (
                <button
                  type="button"
                  aria-label={`Rename ${task.title}`}
                  onClick={() => setRenaming(true)}
                  className="shrink-0 rounded p-1 text-muted-foreground opacity-0 hover:bg-accent focus-visible:opacity-100 group-hover/row:opacity-100"
                >
                  <Pencil className="size-3.5" />
                </button>
              )}
              <span className="ml-auto flex shrink-0 items-center gap-2">
                <SubtaskProgress
                  done={task.subtask_status_ids.filter((s) => s && ctx.doneIds.has(s)).length}
                  total={task.subtask_status_ids.length}
                />
                {task.comment_count > 0 && (
                  <span
                    title={`${task.comment_count} comments`}
                    className="flex items-center gap-1 text-xs text-muted-foreground"
                  >
                    <MessageSquare className="size-3.5" /> {task.comment_count}
                  </span>
                )}
              </span>
            </>
          )}
        </div>
      </td>
      <td className={cell}>
        {writable ? (
          <StatusMenu
            statuses={ctx.statuses}
            onPick={(id) => mutations.patch(task.id, { status_id: id })}
          >
            <button
              type="button"
              aria-label={`Status of ${task.title}: ${status?.name ?? "none"}`}
              className={cn(edit, "gap-1.5")}
            >
              {statusFace}
            </button>
          </StatusMenu>
        ) : (
          <span className="flex items-center gap-1.5 text-sm">{statusFace}</span>
        )}
      </td>
      <td className={cell}>
        {writable ? (
          <AssigneePicker
            value={task.assignee_ids}
            members={ctx.members}
            onToggle={(userId, attach) => mutations.toggleAssignee(task.id, userId, attach)}
          />
        ) : people.length > 0 ? (
          <AvatarStack profiles={people} max={3} />
        ) : (
          dash
        )}
      </td>
      <td className={cell}>
        {writable ? (
          <PriorityMenu onPick={(priority) => mutations.patch(task.id, { priority })}>
            <button type="button" aria-label={`Priority of ${task.title}`} className={edit}>
              {priorityFace}
            </button>
          </PriorityMenu>
        ) : (
          priorityFace
        )}
      </td>
      <td className={cell}>
        <span className="flex items-center gap-1 overflow-hidden">
          {labels.length === 0 && dash}
          {labels.slice(0, 2).map((l) => (
            <LabelChip key={l.id} label={l} />
          ))}
          {labels.length > 2 && (
            <span className="text-xs text-muted-foreground">+{labels.length - 2}</span>
          )}
        </span>
      </td>
      <td className={cell}>{date("start_date", "Start date")}</td>
      <td className={cn(cell, "pr-4")}>{date("due_date", "Due date")}</td>
    </tr>
  );
});
