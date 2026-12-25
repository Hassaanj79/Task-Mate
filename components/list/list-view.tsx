"use client";

import { useCallback, useMemo, useRef, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { BulkBar } from "@/components/list/bulk-bar";
import { ListRow } from "@/components/list/list-row";
import { useProject } from "@/components/project/project-context";
import { ViewToolbar } from "@/components/views/view-toolbar";
import { NewTaskShortcut } from "@/components/views/new-task-dialog";
import { useProjectView, type ProjectViewProps } from "@/components/views/use-project-view";
import { useTaskMutations } from "@/components/views/use-task-mutations";
import { createTask } from "@/lib/actions/tasks";
import { canWrite } from "@/lib/rbac";
import { openStatusId } from "@/lib/status";
import { cn } from "@/lib/utils";
import {
  groupTasks,
  sortTasks,
  type SortField,
  type TaskGroup,
  type ViewConfig,
} from "@/lib/view-config";

/** Rows shown per group before "Show more", to keep long lists quick. */
const PAGE = 50;

const COLUMNS: { label: string; sort?: SortField; width?: string }[] = [
  { label: "Title", sort: "title", width: "sticky left-0 z-[1] bg-background" },
  { label: "Status", sort: "status", width: "w-36" },
  { label: "Assignee", sort: "assignee", width: "w-24" },
  { label: "Priority", sort: "priority", width: "w-32" },
  { label: "Type", width: "w-40" },
  { label: "Start", sort: "start", width: "w-28" },
  { label: "Due", sort: "due", width: "w-28" },
];

const FIELD_WIDTH = 152;

export function ListView(props: ProjectViewProps) {
  const { role, setOpenTaskId } = useProject();
  const writable = canWrite(role);
  const { view, setView, tasks, filtered, ctx, statuses, labels, members, today } =
    useProjectView(props);
  const mutations = useTaskMutations();
  const columns = [
    ...COLUMNS,
    ...ctx.fields.map((f) => ({ label: f.name, sort: `cf:${f.id}` as const, width: "w-38" })),
  ];

  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [limits, setLimits] = useState<Record<string, number>>({});
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());

  const groups = useMemo(
    () => groupTasks(sortTasks(filtered, view.sort, ctx), view.group, ctx),
    [filtered, view.sort, view.group, ctx],
  );
  // Only what the filters let through: a bulk edit must never reach a task
  // that isn't on screen.
  const selected = useMemo(() => filtered.filter((t) => picked.has(t.id)), [filtered, picked]);

  // Rows currently on screen, for shift-click ranges.
  const anchor = useRef<string | null>(null);
  const shownIds = useRef<string[]>([]);
  const limitOf = (g: TaskGroup) => limits[`${view.group}:${g.key}`] ?? PAGE;
  const visibleIds = groups
    .filter((g) => !collapsed.has(`${view.group}:${g.key}`))
    .flatMap((g) => g.tasks.slice(0, limitOf(g)).map((t) => t.id));

  const pick = useCallback((ids: string[], on: boolean) => {
    setPicked((old) => {
      const next = new Set(old);
      for (const id of ids) if (on) next.add(id); else next.delete(id);
      return next;
    });
  }, []);

  const onSelect = useCallback(
    (id: string, on: boolean, range: boolean) => {
      const ids = shownIds.current;
      const from = anchor.current ? ids.indexOf(anchor.current) : -1;
      const to = ids.indexOf(id);
      anchor.current = id;
      if (range && from >= 0 && to >= 0)
        pick(ids.slice(Math.min(from, to), Math.max(from, to) + 1), on);
      else pick([id], on);
    },
    [pick],
  );

  return (
    <div className="relative flex h-full flex-col">
      <ViewToolbar
        view={view}
        setView={setView}
        statuses={statuses}
        labels={labels}
        members={members}
        grouping
        shown={filtered.length}
        total={tasks.length}
      />

      <div
        className={cn("min-h-0 flex-1 overflow-auto", selected.length > 0 && "pb-20")}
        onClickCapture={() => {
          shownIds.current = visibleIds;
        }}
      >
        <table
          style={{ minWidth: (ctx.fields.length > 0 ? 1060 : 980) + ctx.fields.length * FIELD_WIDTH }}
          className="w-full table-fixed border-separate border-spacing-0 [&_td]:border-b">
          <thead className="sticky top-0 z-10 bg-background">
            <tr className="[&>th]:border-b">
              <th className="w-10 pl-3 text-left">
                {writable && filtered.length > 0 && (
                  <Checkbox
                    aria-label="Select all tasks"
                    checked={
                      selected.length === 0
                        ? false
                        : selected.length === filtered.length || "indeterminate"
                    }
                    onCheckedChange={() =>
                      pick(
                        filtered.map((t) => t.id),
                        selected.length < filtered.length,
                      )
                    }
                  />
                )}
              </th>
              {columns.map((c) => (
                <SortHeader key={c.sort ?? c.label} column={c} sort={view.sort} setView={setView} />
              ))}
            </tr>
          </thead>
          {groups.map((g) => {
            const id = `${view.group}:${g.key}`;
            const open = !collapsed.has(id);
            const limit = limitOf(g);
            const chosen = g.tasks.filter((t) => picked.has(t.id)).length;
            return (
              <tbody key={id}>
                <tr>
                  <td className="bg-muted pl-3">
                    {writable && g.tasks.length > 0 && (
                      <Checkbox
                        aria-label={`Select all in ${g.name}`}
                        checked={
                          chosen === 0 ? false : chosen === g.tasks.length || "indeterminate"
                        }
                        onCheckedChange={() =>
                          pick(
                            g.tasks.map((t) => t.id),
                            chosen < g.tasks.length,
                          )
                        }
                      />
                    )}
                  </td>
                  <td colSpan={columns.length} className="bg-muted">
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() =>
                        setCollapsed((old) => {
                          const next = new Set(old);
                          if (!next.delete(id)) next.add(id);
                          return next;
                        })
                      }
                      className="sticky left-0 flex items-center gap-2 px-1 py-2 text-left text-[13px] font-semibold"
                    >
                      <ChevronRight
                        className={cn("size-4 transition-transform", open && "rotate-90")}
                      />
                      {g.color && (
                        <span
                          className="size-2.5 rounded-full"
                          style={{ backgroundColor: g.color }}
                        />
                      )}
                      {g.name}
                      <span className="font-medium text-muted-foreground">{g.tasks.length}</span>
                    </button>
                  </td>
                </tr>
                {open &&
                  g.tasks
                    .slice(0, limit)
                    .map((t) => (
                      <ListRow
                        key={t.id}
                        task={t}
                        ctx={ctx}
                        writable={writable}
                        selected={picked.has(t.id)}
                        onSelect={onSelect}
                        onOpen={setOpenTaskId}
                        mutations={mutations}
                      />
                    ))}
                {open && g.tasks.length > limit && (
                  <tr>
                    <td />
                    <td colSpan={columns.length}>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setLimits((l) => ({ ...l, [id]: limit + 200 }))}
                      >
                        Show more ({g.tasks.length - limit} hidden)
                      </Button>
                    </td>
                  </tr>
                )}
                {open && writable && g.preset && (
                  <tr>
                    <td />
                    <td colSpan={columns.length}>
                      <AddRow
                        group={g}
                        fallbackStatus={openStatusId(statuses)}
                        onAdded={mutations.refresh}
                      />
                    </td>
                  </tr>
                )}
              </tbody>
            );
          })}
        </table>
        {filtered.length === 0 && tasks.length > 0 && (
          <p className="p-10 text-center text-sm text-muted-foreground">
            No tasks match these filters.
          </p>
        )}
      </div>

      {writable && selected.length > 0 && (
        <BulkBar
          selected={selected}
          statuses={statuses}
          labels={labels}
          today={today}
          onClear={() => setPicked(new Set())}
        />
      )}
      <NewTaskShortcut />
    </div>
  );
}

function SortHeader({
  column,
  sort,
  setView,
}: {
  column: { label: string; sort?: SortField; width?: string };
  sort: ViewConfig["sort"];
  setView: (v: Partial<ViewConfig>) => void;
}) {
  const field = column.sort;
  const active = field !== undefined && sort?.field === field;
  // Priority is most useful with urgent on top, so it starts descending.
  const firstDesc = field === "priority";
  const Icon = !active ? ArrowUpDown : sort!.desc ? ArrowDown : ArrowUp;
  return (
    <th
      aria-sort={active ? (sort!.desc ? "descending" : "ascending") : undefined}
      className={cn(
        "h-9 px-3 text-left text-xs font-medium text-muted-foreground",
        column.width,
      )}
    >
      {field ? (
        <button
          type="button"
          className={cn("flex max-w-full items-center gap-1 hover:text-foreground", active && "text-foreground")}
          onClick={() =>
            setView({
              sort: !active
                ? { field, desc: firstDesc }
                : sort!.desc === firstDesc
                  ? { field, desc: !firstDesc }
                  : null,
            })
          }
        >
          <span className="truncate">{column.label}</span>
          <Icon className={cn("size-3 shrink-0", !active && "opacity-40")} />
        </button>
      ) : (
        column.label
      )}
    </th>
  );
}

/** "Add task" line; the new task takes on the group's value. */
function AddRow({
  group,
  fallbackStatus,
  onAdded,
}: {
  group: TaskGroup;
  fallbackStatus: string | null;
  onAdded: () => void;
}) {
  const { orgId, projectId } = useProject();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [pending, start] = useTransition();

  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-1.5 px-2 py-2 text-left text-sm text-muted-foreground hover:text-foreground"
      >
        <Plus className="size-4" /> Add task
      </button>
    );

  return (
    <input
      autoFocus
      aria-label={`New task in ${group.name}`}
      placeholder="What needs to be done? Enter to add, Esc to close"
      value={title}
      readOnly={pending}
      onChange={(e) => setTitle(e.target.value)}
      onBlur={() => !title.trim() && setOpen(false)}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          setTitle("");
          setOpen(false);
        }
        if (e.key !== "Enter" || !title.trim() || pending) return;
        const { status_id, ...preset } = group.preset ?? {};
        start(async () => {
          const res = await createTask({
            orgId,
            projectId,
            statusId: status_id ?? fallbackStatus,
            title,
            preset,
          });
          if (res.error) toast.error(res.error);
          else {
            setTitle("");
            onAdded();
          }
        });
      }}
      className="my-1 w-full rounded-md border bg-card px-2 py-1.5 text-sm outline-none focus:border-ring"
    />
  );
}
