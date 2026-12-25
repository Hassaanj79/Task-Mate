"use client";

import { useMemo, useState } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { format } from "date-fns";
import { ChevronLeft, ChevronRight, Inbox, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { QuickAddTask } from "@/components/board/quick-add-task";
import { useProject } from "@/components/project/project-context";
import { ViewToolbar } from "@/components/views/view-toolbar";
import { NewTaskShortcut } from "@/components/views/new-task-dialog";
import { useProjectView, type ProjectViewProps } from "@/components/views/use-project-view";
import { useTaskMutations } from "@/components/views/use-task-mutations";
import { addDays, dayToTimestamp, isOverdue, toLocalDay } from "@/lib/dates";
import { canWrite } from "@/lib/rbac";
import { openStatusId } from "@/lib/status";
import {
  addMonths,
  daysBetween,
  layoutWeek,
  monthOf,
  monthWeeks,
  shiftDates,
  taskSpan,
  type Segment,
} from "@/lib/schedule";
import { cn } from "@/lib/utils";
import { sortTasks, type ViewContext } from "@/lib/view-config";
import type { TaskWithLabels } from "@/lib/queries";

const LANES = 3;
const LANE_PX = 24;
const HEADER_PX = 30;
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

type DragData = { task: TaskWithLabels; from: string | null; days: number };

export function CalendarView(props: ProjectViewProps) {
  const { role, setOpenTaskId } = useProject();
  const writable = canWrite(role);
  const { view, setView, tasks, filtered, ctx, statuses, labels, members, today } =
    useProjectView(props);
  const { patch } = useTaskMutations();

  // null follows today, including when the viewer's day differs from the
  // server's.
  const [chosen, setChosen] = useState<string | null>(null);
  const month = chosen ?? monthOf(today);
  const [trayOpen, setTrayOpen] = useState(false);
  const [addDay, setAddDay] = useState<string | null>(null);
  const [dragging, setDragging] = useState<TaskWithLabels | null>(null);
  // Which day of a multi-day bar was grabbed.
  const [grabbed, setGrabbed] = useState<string | null>(null);

  const sorted = useMemo(() => sortTasks(filtered, view.sort, ctx), [filtered, view.sort, ctx]);
  const undated = useMemo(() => sorted.filter((t) => !taskSpan(t)), [sorted]);
  const weeks = useMemo(
    () => monthWeeks(month).map((monday) => ({ monday, segments: layoutWeek(sorted, monday) })),
    [month, sorted],
  );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );

  function onDragStart(e: DragStartEvent) {
    const data = e.active.data.current as DragData;
    setDragging(data.task);
    const rect = (e.activatorEvent.target as HTMLElement)
      .closest("[data-segment]")
      ?.getBoundingClientRect();
    const x = (e.activatorEvent as PointerEvent).clientX;
    const offset = rect ? Math.floor(((x - rect.left) / rect.width) * data.days) : 0;
    setGrabbed(
      data.from && addDays(data.from, Math.min(Math.max(offset, 0), data.days - 1)),
    );
  }

  function onDragEnd(e: DragEndEvent) {
    setDragging(null);
    const day = e.over?.id;
    const { task } = e.active.data.current as DragData;
    if (typeof day !== "string") return;
    if (!grabbed) {
      patch(task.id, { due_date: dayToTimestamp(day) });
      return;
    }
    const delta = daysBetween(grabbed, day);
    if (delta === 0) return;
    const next = shiftDates(task, delta);
    // Only the dates the task has, so a due-only task stays due-only.
    patch(task.id, {
      ...(next.start_date && { start_date: next.start_date }),
      ...(next.due_date && { due_date: dayToTimestamp(next.due_date) }),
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
        shown={filtered.length}
        total={tasks.length}
      >
        <Button
          variant={trayOpen ? "secondary" : "outline"}
          size="sm"
          aria-pressed={trayOpen}
          onClick={() => setTrayOpen((o) => !o)}
        >
          <Inbox className="size-4" /> No date ({undated.length})
        </Button>
        <Button variant="outline" size="sm" onClick={() => setChosen(null)}>
          Today
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label="Previous month"
          onClick={() => setChosen(addMonths(month, -1))}
        >
          <ChevronLeft className="size-4" />
        </Button>
        <h2 className="w-32 text-center text-sm font-semibold" aria-live="polite">
          {format(toLocalDay(`${month}-01`), "MMMM yyyy")}
        </h2>
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label="Next month"
          onClick={() => setChosen(addMonths(month, 1))}
        >
          <ChevronRight className="size-4" />
        </Button>
      </ViewToolbar>

      <DndContext
        id="calendar-dnd"
        sensors={sensors}
        collisionDetection={pointerWithin}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragging(null)}
      >
        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col overflow-auto">
            <div className="sticky top-0 z-10 grid min-w-[700px] shrink-0 grid-cols-7 border-b bg-background">
              {WEEKDAYS.map((d) => (
                <div key={d} className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                  {d}
                </div>
              ))}
            </div>
            {weeks.map(({ monday, segments }) => (
              <div
                key={monday}
                className="relative grid min-h-[126px] min-w-[700px] flex-1 grid-cols-7 border-b"
              >
                {WEEKDAYS.map((_, i) => {
                  const day = addDays(monday, i);
                  return (
                    <DayCell
                      key={day}
                      day={day}
                      today={today}
                      outside={monthOf(day) !== month}
                      segments={segments.filter((s) => s.col <= i && s.col + s.span > i)}
                      ctx={ctx}
                      onOpen={setOpenTaskId}
                      onAdd={writable ? setAddDay : undefined}
                    />
                  );
                })}
                {segments
                  .filter((s) => s.lane < LANES)
                  .map((s) => (
                    <Bar
                      key={s.task.id}
                      segment={s}
                      monday={monday}
                      ctx={ctx}
                      draggable={writable}
                      onOpen={setOpenTaskId}
                    />
                  ))}
              </div>
            ))}
          </div>

          {trayOpen && (
            <aside aria-label="Tasks without a date" className="flex w-60 shrink-0 flex-col border-l">
              <p className="border-b px-3 py-2 text-xs text-muted-foreground">
                {writable ? "Drag a task onto a day to schedule it." : "Tasks without a date."}
              </p>
              <div className="flex flex-1 flex-col gap-1.5 overflow-y-auto p-2">
                {undated.map((t) => (
                  <TrayTask
                    key={t.id}
                    task={t}
                    ctx={ctx}
                    draggable={writable}
                    onOpen={setOpenTaskId}
                  />
                ))}
                {undated.length === 0 && (
                  <p className="p-2 text-sm text-muted-foreground">Everything has a date.</p>
                )}
              </div>
            </aside>
          )}
        </div>
        <DragOverlay dropAnimation={null}>
          {dragging && (
            <div className="w-44 truncate rounded-md border bg-card px-2 py-1 text-xs font-medium shadow-lg">
              {dragging.title}
            </div>
          )}
        </DragOverlay>
      </DndContext>

      <NewTaskShortcut />
      {addDay && (
        <QuickAddTask
          open
          onOpenChange={(o) => !o && setAddDay(null)}
          dueDate={addDay}
          defaultStatusId={openStatusId(statuses) ?? undefined}
        />
      )}
    </div>
  );
}

function look(task: TaskWithLabels, ctx: ViewContext) {
  const status = ctx.statuses.find((s) => s.id === task.status_id);
  const done = status?.category === "done";
  return {
    color: status?.color ?? "#94a3b8",
    done,
    late: !done && task.due_date !== null && isOverdue(task.due_date, ctx.today),
  };
}

function DayCell({
  day,
  today,
  outside,
  segments,
  ctx,
  onOpen,
  onAdd,
}: {
  day: string;
  today: string;
  outside: boolean;
  segments: Segment<TaskWithLabels>[];
  ctx: ViewContext;
  onOpen: (id: string) => void;
  onAdd?: (day: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: day });
  const hidden = segments.filter((s) => s.lane >= LANES).length;
  const name = format(toLocalDay(day), "EEEE, MMMM d");
  return (
    <div
      ref={setNodeRef}
      data-day={day}
      className={cn(
        "group/day relative border-r p-1 last:border-r-0",
        outside && "bg-muted",
        isOver && "bg-accent",
      )}
    >
      <div className="flex items-center justify-between">
        <span
          aria-label={name}
          className={cn(
            "flex size-6 items-center justify-center rounded-full text-xs font-medium",
            outside && "text-muted-foreground",
            day === today && "bg-primary text-primary-foreground",
          )}
        >
          {Number(day.slice(8))}
        </span>
        {onAdd && (
          <button
            type="button"
            aria-label={`Add task due ${name}`}
            onClick={() => onAdd(day)}
            className="flex size-6 items-center justify-center rounded text-muted-foreground opacity-0 hover:bg-accent focus-visible:opacity-100 group-hover/day:opacity-100"
          >
            <Plus className="size-4" />
          </button>
        )}
      </div>
      {hidden > 0 && (
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="absolute left-1 rounded px-1 text-[11px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
              style={{ top: HEADER_PX + LANES * LANE_PX }}
            >
              +{hidden} more
            </button>
          </PopoverTrigger>
          <PopoverContent className="max-h-72 w-64 gap-1 overflow-y-auto">
            <p className="px-1 text-xs font-medium text-muted-foreground">{name}</p>
            {segments.map(({ task }) => (
              <button
                key={task.id}
                type="button"
                onClick={() => onOpen(task.id)}
                className="flex items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm hover:bg-accent"
              >
                <span
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: look(task, ctx).color }}
                />
                <span className="truncate">{task.title}</span>
              </button>
            ))}
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}

function Bar({
  segment: s,
  monday,
  ctx,
  draggable,
  onOpen,
}: {
  segment: Segment<TaskWithLabels>;
  monday: string;
  ctx: ViewContext;
  draggable: boolean;
  onOpen: (id: string) => void;
}) {
  const from = addDays(monday, s.col);
  const { setNodeRef, listeners, isDragging } = useDraggable({
    id: `${s.task.id}@${monday}`,
    data: { task: s.task, from, days: s.span } satisfies DragData,
    disabled: !draggable,
  });
  const { color, done, late } = look(s.task, ctx);
  return (
    <button
      ref={setNodeRef}
      {...listeners}
      type="button"
      data-segment
      title={s.task.title}
      onClick={() => onOpen(s.task.id)}
      className={cn(
        "absolute z-[1] flex h-[21px] items-center overflow-hidden px-1.5 text-left text-xs font-medium hover:brightness-95",
        s.startsHere ? "rounded-l-md" : "border-l-0",
        s.endsHere && "rounded-r-md",
        done && "text-muted-foreground line-through",
        late && "text-destructive",
        isDragging && "opacity-40",
      )}
      style={{
        top: HEADER_PX + s.lane * LANE_PX,
        left: `calc(${(s.col / 7) * 100}% + ${s.startsHere ? 4 : 0}px)`,
        width: `calc(${(s.span / 7) * 100}% - ${(s.startsHere ? 4 : 0) + (s.endsHere ? 5 : 0)}px)`,
        backgroundColor: `color-mix(in oklch, ${color} 20%, var(--card))`,
        boxShadow: s.startsHere ? `inset 3px 0 0 ${color}` : undefined,
      }}
    >
      <span className={cn("truncate", s.startsHere && "pl-1")}>{s.task.title}</span>
    </button>
  );
}

function TrayTask({
  task,
  ctx,
  draggable,
  onOpen,
}: {
  task: TaskWithLabels;
  ctx: ViewContext;
  draggable: boolean;
  onOpen: (id: string) => void;
}) {
  const { setNodeRef, listeners, isDragging } = useDraggable({
    id: task.id,
    data: { task, from: null, days: 1 } satisfies DragData,
    disabled: !draggable,
  });
  const { color, done } = look(task, ctx);
  return (
    <button
      ref={setNodeRef}
      {...listeners}
      type="button"
      onClick={() => onOpen(task.id)}
      className={cn(
        "flex items-center gap-2 rounded-md border bg-card px-2 py-1.5 text-left text-sm hover:border-ring",
        done && "text-muted-foreground line-through",
        isDragging && "opacity-40",
      )}
    >
      <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
      <span className="truncate">{task.title}</span>
    </button>
  );
}
