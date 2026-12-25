"use client";

import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { useProject } from "@/components/project/project-context";
import { AssigneeAvatar } from "@/components/task/task-bits";
import { ViewToolbar } from "@/components/views/view-toolbar";
import { NewTaskShortcut } from "@/components/views/new-task-dialog";
import { useProjectView, type ProjectViewProps } from "@/components/views/use-project-view";
import { useTaskMutations } from "@/components/views/use-task-mutations";
import { addDays, dayToTimestamp, isOverdue, toLocalDay } from "@/lib/dates";
import { canWrite } from "@/lib/rbac";
import {
  addMonths,
  daysBetween,
  monthOf,
  resizeDates,
  shiftDates,
  startOfWeek,
  taskSpan,
  type DateChange,
  type Span,
} from "@/lib/schedule";
import { cn } from "@/lib/utils";
import { groupTasks, sortTasks, type ViewContext } from "@/lib/view-config";
import type { TaskWithLabels } from "@/lib/queries";

const ZOOMS = [
  { label: "Day", px: 38 },
  { label: "Week", px: 16 },
  { label: "Month", px: 5 },
] as const;
const SIDE_PX = 260;
const ROW_PX = 36;

/** Days drawn: every task plus some room, within reason of today. */
function chartRange(tasks: TaskWithLabels[], today: string): Span {
  let start = addDays(today, -28);
  let end = addDays(today, 90);
  for (const t of tasks) {
    const span = taskSpan(t);
    if (!span) continue;
    if (span.start < addDays(start, 14)) start = addDays(span.start, -14);
    if (span.end > addDays(end, -30)) end = addDays(span.end, 30);
  }
  // A typo like the year 2206 shouldn't draw a century.
  const min = addDays(today, -730);
  const max = addDays(today, 1095);
  return { start: startOfWeek(start < min ? min : start), end: end > max ? max : end };
}

export function TimelineView(props: ProjectViewProps) {
  const { role, setOpenTaskId } = useProject();
  const writable = canWrite(role);
  const { view, setView, tasks, filtered, ctx, statuses, labels, members, today } =
    useProjectView(props);
  const { patch } = useTaskMutations();
  const [zoom, setZoom] = useState(1);
  const px = ZOOMS[zoom].px;

  const { start, end } = useMemo(() => chartRange(tasks, today), [tasks, today]);
  const width = (daysBetween(start, end) + 1) * px;
  const groups = useMemo(
    () => groupTasks(sortTasks(filtered, view.sort, ctx), view.group, ctx),
    [filtered, view.sort, view.group, ctx],
  );

  const scroller = useRef<HTMLDivElement>(null);
  const goToday = () =>
    scroller.current?.scrollTo({ left: Math.max(0, (daysBetween(start, today) - 7) * px) });

  // Open on today, and keep the same days in view when the zoom changes or
  // the chart grows to the left.
  const shown = useRef<{ start: string; px: number } | null>(null);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const old = shown.current;
    shown.current = { start, px };
    const day = old
      ? el.scrollLeft / old.px + daysBetween(start, old.start)
      : daysBetween(start, today) - 7;
    el.scrollLeft = Math.max(0, day * px);
  }, [start, px, today]);

  function change(task: TaskWithLabels, next: DateChange) {
    patch(task.id, {
      start_date: next.start_date,
      due_date: next.due_date && dayToTimestamp(next.due_date),
    });
  }

  return (
    <div className="flex h-full flex-col">
      <ViewToolbar
        view={view}
        setView={setView}
        statuses={statuses}
        labels={labels}
        members={members}
        grouping
        shown={filtered.length}
        total={tasks.length}
      >
        <Button variant="outline" size="sm" onClick={goToday}>
          Today
        </Button>
        <div role="group" aria-label="Zoom" className="flex rounded-lg border p-0.5">
          {ZOOMS.map((z, i) => (
            <button
              key={z.label}
              type="button"
              aria-pressed={i === zoom}
              onClick={() => setZoom(i)}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs font-medium text-muted-foreground",
                i === zoom && "bg-secondary text-foreground",
              )}
            >
              {z.label}
            </button>
          ))}
        </div>
      </ViewToolbar>

      <div ref={scroller} data-timeline className="min-h-0 flex-1 overflow-auto">
        <div className="relative flex min-h-full flex-col" style={{ width: SIDE_PX + width }}>
          <Header start={start} end={end} px={px} today={today} />
          {/* Weekend shading and the today line, behind every row. */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0"
            style={{
              left: SIDE_PX,
              width,
              backgroundImage: `linear-gradient(to right, transparent ${5 * px}px, var(--secondary) ${5 * px}px)`,
              backgroundSize: `${7 * px}px 100%`,
            }}
          >
            <div
              className="absolute inset-y-0 w-0.5 bg-primary/60"
              style={{ left: (daysBetween(start, today) + 0.5) * px }}
            />
          </div>

          {groups.map((g) => (
            <section key={g.key} aria-label={g.name} className="relative">
              {view.group !== "none" && (
                <div className="border-b bg-muted">
                  <h3
                    className="sticky left-0 flex items-center gap-2 px-4 py-1.5 text-[13px] font-semibold"
                    style={{ width: SIDE_PX }}
                  >
                    {g.color && (
                      <span
                        className="size-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: g.color }}
                      />
                    )}
                    <span className="truncate">{g.name}</span>
                    <span className="font-medium text-muted-foreground">{g.tasks.length}</span>
                  </h3>
                </div>
              )}
              {g.tasks.map((t) => (
                <Row
                  key={t.id}
                  task={t}
                  ctx={ctx}
                  start={start}
                  px={px}
                  writable={writable}
                  onOpen={setOpenTaskId}
                  onChange={change}
                />
              ))}
            </section>
          ))}
          {filtered.length === 0 && (
            <p
              className="sticky left-0 p-6 text-sm text-muted-foreground"
              style={{ width: SIDE_PX + 200 }}
            >
              {tasks.length === 0 ? "No tasks yet." : "No tasks match these filters."}
            </p>
          )}
          {/* Keeps the name column solid below the last row. */}
          <div className="relative flex flex-1">
            <div
              className="sticky left-0 border-r bg-background"
              style={{ width: SIDE_PX }}
            />
          </div>
        </div>
      </div>
      <NewTaskShortcut />
    </div>
  );
}

const Header = memo(function Header({
  start,
  end,
  px,
  today,
}: Span & { px: number; today: string }) {
  const months: { month: string; left: number; width: number }[] = [];
  for (let m = monthOf(start); m <= monthOf(end); m = addMonths(m, 1)) {
    const from = `${m}-01` < start ? start : `${m}-01`;
    const next = `${addMonths(m, 1)}-01`;
    const to = next > end ? addDays(end, 1) : next;
    months.push({
      month: m,
      left: daysBetween(start, from) * px,
      width: daysBetween(from, to) * px,
    });
  }
  // One label per day when they fit, otherwise one per week.
  const step = px >= 30 ? 1 : 7;
  const ticks: string[] = [];
  if (px * step >= 30)
    for (let d = start; d <= end; d = addDays(d, step)) ticks.push(d);

  return (
    <div className="sticky top-0 z-20 flex h-12 border-b bg-background">
      <div
        className="sticky left-0 z-10 flex shrink-0 items-end border-r bg-background px-4 pb-1.5 text-xs font-medium text-muted-foreground"
        style={{ width: SIDE_PX }}
      >
        Task
      </div>
      <div className="relative flex-1 overflow-clip">
        {months.map((m) => (
          <div
            key={m.month}
            className="absolute top-0 h-6 border-l pl-2 pt-1 text-xs font-semibold"
            style={{ left: m.left, width: m.width }}
          >
            <span className="sticky truncate" style={{ left: SIDE_PX + 8 }}>
              {m.width > 60 && format(toLocalDay(`${m.month}-01`), m.width > 110 ? "MMMM yyyy" : "MMM yy")}
            </span>
          </div>
        ))}
        {ticks.map((d) => (
          <div
            key={d}
            className={cn(
              "absolute bottom-0 h-6 pt-1 text-center text-[11px] text-muted-foreground",
              step === 7 && "border-l pl-1 text-left",
              step === 1 && d === today && "font-bold text-primary",
            )}
            style={{ left: daysBetween(start, d) * px, width: px * step }}
          >
            {Number(d.slice(8))}
          </div>
        ))}
      </div>
    </div>
  );
});

type Drag = { mode: "move" | "start" | "end"; fromX: number; days: number; moved: boolean };

const Row = memo(function Row({
  task,
  ctx,
  start,
  px,
  writable,
  onOpen,
  onChange,
}: {
  task: TaskWithLabels;
  ctx: ViewContext;
  start: string;
  px: number;
  writable: boolean;
  onOpen: (id: string) => void;
  onChange: (task: TaskWithLabels, next: DateChange) => void;
}) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const [hoverDay, setHoverDay] = useState<string | null>(null);
  const status = ctx.statuses.find((s) => s.id === task.status_id);
  const color = status?.color ?? "#94a3b8";
  const done = status?.category === "done";
  const late = !done && task.due_date !== null && isOverdue(task.due_date, ctx.today);
  const assignee = ctx.members.find((m) => m.id === task.assignee_ids[0]);

  const preview: DateChange =
    !drag || drag.days === 0
      ? task
      : drag.mode === "move"
        ? shiftDates(task, drag.days)
        : resizeDates(task, drag.mode, drag.days);
  const span = taskSpan(preview);

  const dayAt = (e: React.MouseEvent<HTMLElement>) =>
    addDays(
      start,
      Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left) / px),
    );

  // Pointer capture keeps the drag going when the pointer leaves the bar.
  const handlers = (mode: Drag["mode"]) =>
    writable
      ? {
          onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            e.currentTarget.setPointerCapture(e.pointerId);
            setDrag({ mode, fromX: e.clientX, days: 0, moved: false });
          },
          onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
            if (!drag || drag.mode !== mode) return;
            e.stopPropagation();
            const dx = e.clientX - drag.fromX;
            const days = Math.round(dx / px);
            const moved = drag.moved || Math.abs(dx) > 3;
            if (days !== drag.days || moved !== drag.moved) setDrag({ ...drag, days, moved });
          },
          onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
            if (!drag || drag.mode !== mode) return;
            e.stopPropagation();
            setDrag(null);
            if (drag.days !== 0) onChange(task, preview);
            else if (!drag.moved) onOpen(task.id);
          },
          onPointerCancel: () => setDrag(null),
        }
      : {};

  const label = span
    ? span.start === span.end
      ? format(toLocalDay(span.start), "MMM d")
      : `${format(toLocalDay(span.start), "MMM d")} – ${format(toLocalDay(span.end), "MMM d")}`
    : "";
  const left = span ? daysBetween(start, span.start) * px : 0;
  const barWidth = span ? Math.max((daysBetween(span.start, span.end) + 1) * px, 8) : 0;

  return (
    <div className="flex border-b" style={{ height: ROW_PX }}>
      <div
        className="sticky left-0 z-10 flex shrink-0 items-center gap-2 border-r bg-background px-4"
        style={{ width: SIDE_PX }}
      >
        <button
          type="button"
          onClick={() => onOpen(task.id)}
          title={task.title}
          className={cn(
            "min-w-0 flex-1 truncate text-left text-sm hover:underline",
            done && "text-muted-foreground line-through",
          )}
        >
          {task.title}
        </button>
        <AssigneeAvatar profile={assignee} />
      </div>

      {span ? (
        <div className="relative flex-1 overflow-clip">
          <div
            data-bar={task.id}
            role={writable ? undefined : "button"}
            title={`${task.title} · ${label}`}
            onClick={writable ? undefined : () => onOpen(task.id)}
            {...handlers("move")}
            className={cn(
              "group/bar absolute top-1.5 flex h-6 touch-none select-none items-center rounded-md",
              writable ? "cursor-grab" : "cursor-pointer",
              drag && "cursor-grabbing shadow-md ring-2 ring-ring",
              done && "opacity-60",
              late && "ring-1 ring-destructive",
            )}
            style={{ left, width: barWidth, backgroundColor: color }}
          >
            {writable &&
              (["start", "end"] as const).map((edge) => (
                <span
                  key={edge}
                  data-edge={edge}
                  {...handlers(edge)}
                  className={cn(
                    "absolute inset-y-0 z-[1] w-2 cursor-ew-resize touch-none rounded-md bg-black/25 opacity-0 group-hover/bar:opacity-100",
                    edge === "start" ? "left-0" : "right-0",
                    barWidth < 24 && (edge === "start" ? "-left-1.5" : "-right-1.5"),
                  )}
                />
              ))}
            {/* Next to the bar, where it's readable on any status colour. */}
            <span className="pointer-events-none absolute left-full whitespace-nowrap pl-2.5 text-xs text-muted-foreground">
              {drag ? label : task.title}
            </span>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={!writable}
          data-unscheduled={task.id}
          aria-label={`Schedule ${task.title}`}
          className="relative flex-1 cursor-copy disabled:cursor-default"
          onMouseMove={(e) => {
            const day = dayAt(e);
            if (day !== hoverDay) setHoverDay(day);
          }}
          onMouseLeave={() => setHoverDay(null)}
          onClick={(e) => {
            // From the keyboard there's no position: open the task instead.
            if (e.detail === 0) return onOpen(task.id);
            const day = dayAt(e);
            onChange(task, { start_date: day, due_date: day });
          }}
        >
          {hoverDay && writable && (
            <span
              className="pointer-events-none absolute top-1.5 flex h-6 items-center rounded-md border border-dashed border-ring"
              style={{ left: daysBetween(start, hoverDay) * px, width: Math.max(px, 8) }}
            >
              <span className="absolute left-full whitespace-nowrap pl-2 text-xs text-muted-foreground">
                Schedule for {format(toLocalDay(hoverDay), "MMM d")}
              </span>
            </span>
          )}
        </button>
      )}
    </div>
  );
});
