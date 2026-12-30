"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  CalendarDays,
  CircleDot,
  Flag,
  IterationCw,
  Loader2,
  Tag,
  UserPlus,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AssigneeAvatar } from "@/components/task/task-bits";
import { DateMenu, PriorityMenu, StatusMenu } from "@/components/task/field-menus";
import { Dot } from "@/components/views/view-toolbar";
import { useProject } from "@/components/project/project-context";
import { bulkUpdateTasks, type BulkChange } from "@/lib/actions/bulk";
import { useSprints } from "@/components/sprints/use-sprints";
import { displayName } from "@/lib/format";
import type { TaskWithLabels } from "@/lib/queries";
import type { Label, TaskStatus } from "@/lib/database.types";

const CHUNK = 100;
const plural = (n: number) => `${n} task${n === 1 ? "" : "s"}`;

/** Saves one change to any number of tasks, and has them read again. */
export function useBulkUpdate() {
  const { orgId } = useProject();
  const queryClient = useQueryClient();

  return async function apply(ids: string[], change: BulkChange) {
    const changed: string[] = [];
    let conflicts = 0;
    let error: string | null = null;
    for (let i = 0; i < ids.length && !error; i += CHUNK) {
      try {
        const res = await bulkUpdateTasks(orgId, ids.slice(i, i + CHUNK), change);
        error = res.error;
        changed.push(...res.changed);
        conflicts += res.conflicts;
      } catch {
        error = "Couldn't reach the server.";
      }
    }
    for (const key of ["tasks", "task", "activity", "planning"])
      queryClient.invalidateQueries({ queryKey: [key] });
    return { changed, conflicts, error };
  };
}

export function BulkBar({
  selected,
  statuses,
  labels,
  today,
  onClear,
}: {
  selected: TaskWithLabels[];
  statuses: TaskStatus[];
  labels: Label[];
  today: string;
  onClear: () => void;
}) {
  const { orgId, members } = useProject();
  const apply = useBulkUpdate();
  const { sprints, available: hasSprints } = useSprints(orgId);
  const [busy, setBusy] = useState(false);

  async function run(change: BulkChange) {
    if (busy) return;
    setBusy(true);
    const { changed, conflicts, error } = await apply(
      selected.map((t) => t.id),
      change,
    );
    setBusy(false);

    if (error) {
      toast.error(
        changed.length ? `${error} ${plural(changed.length)} already updated.` : error,
      );
      return;
    }
    if (conflicts > 0)
      toast.warning(`${plural(conflicts)} skipped: they start after that date.`);
    if (change.kind === "archive") {
      onClear();
      toast(`${plural(changed.length)} archived`, {
        description: "Kept for 30 days in the archive.",
        action: {
          label: "Undo",
          onClick: async () => {
            const res = await apply(changed, { kind: "restore" });
            if (res.error) toast.error(res.error);
          },
        },
      });
    } else if (changed.length > 0) toast.success(`${plural(changed.length)} updated`);
    else if (conflicts === 0) toast("Nothing to change");
  }

  const trigger = (icon: React.ReactNode, text: string) => (
    <Button variant="ghost" size="sm" disabled={busy}>
      {icon} {text}
    </Button>
  );

  return (
    <div
      role="toolbar"
      aria-label="Bulk actions"
      // On the left: toasts appear bottom right and would cover the buttons.
      className="absolute inset-x-6 bottom-5 z-30 flex w-fit max-w-[calc(100%-3rem)] items-center gap-1 overflow-x-auto rounded-xl border bg-popover p-1.5 shadow-lg"
    >
      <span className="flex shrink-0 items-center gap-2 px-2 text-sm font-medium">
        {busy && <Loader2 className="size-4 animate-spin" />}
        {selected.length} selected
      </span>
      <StatusMenu statuses={statuses} onPick={(statusId) => run({ kind: "status", statusId })}>
        {trigger(<CircleDot className="size-4" />, "Status")}
      </StatusMenu>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          {trigger(<UserPlus className="size-4" />, "Assignee")}
        </DropdownMenuTrigger>
        <DropdownMenuContent className="max-h-80 w-60">
          <ToggleItems
            items={members.map((m) => ({
              id: m.id,
              node: (
                <>
                  <AssigneeAvatar profile={m} />
                  <span className="truncate">{displayName(m)}</span>
                </>
              ),
            }))}
            has={(id) => selected.some((t) => t.assignee_ids.includes(id))}
            hasAll={(id) => selected.every((t) => t.assignee_ids.includes(id))}
            onPick={(userId, attach) => run({ kind: "assignee", userId, attach })}
          />
        </DropdownMenuContent>
      </DropdownMenu>
      <PriorityMenu onPick={(priority) => run({ kind: "priority", priority })}>
        {trigger(<Flag className="size-4" />, "Priority")}
      </PriorityMenu>
      <DateMenu
        label="Due date for selected tasks"
        value={null}
        today={today}
        onPick={(day) => run({ kind: "due", day })}
      >
        {trigger(<CalendarDays className="size-4" />, "Due date")}
      </DateMenu>
      {labels.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            {trigger(<Tag className="size-4" />, "Type")}
          </DropdownMenuTrigger>
          <DropdownMenuContent className="max-h-80 w-60">
            <ToggleItems
              items={labels.map((l) => ({
                id: l.id,
                node: <Dot color={l.color} name={l.name} />,
              }))}
              has={(id) => selected.some((t) => t.label_ids.includes(id))}
              hasAll={(id) => selected.every((t) => t.label_ids.includes(id))}
              onPick={(labelId, attach) => run({ kind: "label", labelId, attach })}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {hasSprints && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            {trigger(<IterationCw className="size-4" />, "Sprint")}
          </DropdownMenuTrigger>
          <DropdownMenuContent className="max-h-80 w-60">
            {sprints
              .filter((s) => !s.completed_at)
              .map((s) => (
                <DropdownMenuItem
                  key={s.id}
                  onSelect={() => run({ kind: "sprint", sprintId: s.id })}
                >
                  <span className="truncate">{s.name}</span>
                </DropdownMenuItem>
              ))}
            <DropdownMenuItem onSelect={() => run({ kind: "sprint", sprintId: null })}>
              No sprint
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <Button variant="ghost" size="sm" disabled={busy} onClick={() => run({ kind: "archive" })}>
        <Archive className="size-4" /> Archive
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="size-7 shrink-0"
        aria-label="Clear selection"
        onClick={onClear}
      >
        <X className="size-4" />
      </Button>
    </div>
  );
}

/** "Add" for whatever some tasks lack, "Remove" for whatever some have. */
function ToggleItems({
  items,
  has,
  hasAll,
  onPick,
}: {
  items: { id: string; node: React.ReactNode }[];
  has: (id: string) => boolean;
  hasAll: (id: string) => boolean;
  onPick: (id: string, attach: boolean) => void;
}) {
  const add = items.filter((i) => !hasAll(i.id));
  const remove = items.filter((i) => has(i.id));
  return (
    <>
      {add.length > 0 && <DropdownMenuLabel>Add</DropdownMenuLabel>}
      {add.map((i) => (
        <DropdownMenuItem key={`add-${i.id}`} onSelect={() => onPick(i.id, true)}>
          {i.node}
        </DropdownMenuItem>
      ))}
      {remove.length > 0 && <DropdownMenuLabel>Remove</DropdownMenuLabel>}
      {remove.map((i) => (
        <DropdownMenuItem key={`remove-${i.id}`} onSelect={() => onPick(i.id, false)}>
          {i.node}
        </DropdownMenuItem>
      ))}
    </>
  );
}
