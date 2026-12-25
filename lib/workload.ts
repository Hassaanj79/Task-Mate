import { addDays } from "./dates.ts";
import type { TaskPriority } from "./database.types.ts";

// Who has how much to do, and when. Each task's remaining work is spread
// evenly over the working days between its start and due dates.

/** A row of planning_tasks() (migration 0027). */
export type PlanTask = {
  id: string;
  title: string;
  project_id: string;
  parent_id: string | null;
  status: string | null;
  status_color: string | null;
  category: "todo" | "active" | "done";
  priority: TaskPriority;
  start_date: string | null;
  due_date: string | null;
  sprint_id: string | null;
  created_at: string;
  completed_at: string | null;
  estimate_minutes: number | null;
  tracked_seconds: number;
  assignees: string[];
};

export type Capacity = { minutes_per_day: number; weekdays: number[] };
export const DEFAULT_CAPACITY: Capacity = { minutes_per_day: 480, weekdays: [1, 2, 3, 4, 5] };

/** ISO weekday, 1 = Monday. */
export const isoDay = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay() || 7;

export const capacityOn = (c: Capacity, day: string) =>
  c.weekdays.includes(isoDay(day)) ? c.minutes_per_day : 0;

export function capacityBetween(c: Capacity, from: string, to: string): number {
  let sum = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) sum += capacityOn(c, d);
  return sum;
}

/** Estimated work not yet tracked. null without an estimate. */
export function remainingMinutes(
  t: Pick<PlanTask, "estimate_minutes" | "tracked_seconds" | "completed_at">,
): number | null {
  if (t.estimate_minutes === null) return null;
  if (t.completed_at) return 0;
  return Math.max(0, t.estimate_minutes - t.tracked_seconds / 60);
}

type SprintDates = { id: string; start_date: string; end_date: string };

/** When the work happens. Without its own dates, a task takes its sprint's. */
export function plannedDays(
  t: Pick<PlanTask, "start_date" | "due_date">,
  sprint: SprintDates | undefined,
  today: string,
): { from: string; to: string } | null {
  const to = t.due_date ?? sprint?.end_date ?? t.start_date;
  if (!to) return null;
  if (to <= today) return { from: today, to: today }; // late: it needs doing now
  const start = t.start_date ?? sprint?.start_date ?? today;
  const from = start < today ? today : start;
  return { from: from > to ? to : from, to };
}

export type Share = { task: PlanTask; minutes: number };
export type Problem = "nobody" | "estimate" | "dates" | "used";

export type Plan = {
  /** user id → day → that day's work */
  days: Map<string, Map<string, Share[]>>;
  /** Tasks that can't be planned, by what they lack. */
  problems: Record<Problem, PlanTask[]>;
};

export function planWork(
  tasks: PlanTask[],
  sprints: SprintDates[],
  capacityOf: (userId: string) => Capacity,
  today: string,
): Plan {
  const sprintById = new Map(sprints.map((s) => [s.id, s]));
  const parents = new Set(tasks.map((t) => t.parent_id));
  const days: Plan["days"] = new Map();
  const problems: Plan["problems"] = { nobody: [], estimate: [], dates: [], used: [] };

  for (const task of tasks) {
    if (task.completed_at) continue;
    const left = remainingMinutes(task);
    // A task split into subtasks is planned through those.
    if (left === null && parents.has(task.id)) continue;
    const span = plannedDays(task, sprintById.get(task.sprint_id ?? ""), today);
    const problem: Problem | null =
      task.assignees.length === 0 ? "nobody"
      : left === null ? "estimate"
      : left === 0 ? "used"
      : span === null ? "dates"
      : null;
    if (problem || !span || !left) {
      if (problem) problems[problem].push(task);
      continue;
    }
    for (const user of task.assignees) {
      const capacity = capacityOf(user);
      const list: string[] = [];
      for (let d = span.from; d <= span.to; d = addDays(d, 1))
        if (capacityOn(capacity, d) > 0) list.push(d);
      if (list.length === 0) list.push(span.to);
      const minutes = left / task.assignees.length / list.length;
      const mine = days.get(user) ?? new Map<string, Share[]>();
      days.set(user, mine);
      for (const d of list) {
        const there = mine.get(d);
        if (there) there.push({ task, minutes });
        else mine.set(d, [{ task, minutes }]);
      }
    }
  }
  return { days, problems };
}

/** One person's work in a stretch of days, one entry per task, biggest first. */
export function sharesBetween(
  days: Map<string, Share[]> | undefined,
  from: string,
  to: string,
): Share[] {
  const byTask = new Map<string, Share>();
  for (let d = from; d <= to; d = addDays(d, 1))
    for (const s of days?.get(d) ?? []) {
      const had = byTask.get(s.task.id);
      byTask.set(s.task.id, { task: s.task, minutes: (had?.minutes ?? 0) + s.minutes });
    }
  return [...byTask.values()].sort((a, b) => b.minutes - a.minutes);
}

/**
 * Work left at the end of each day of a sprint, and the straight line to zero.
 * Counts estimated minutes, or tasks when nothing is estimated. Days still to
 * come are left out of `left`.
 */
export function burndown(
  tasks: PlanTask[],
  { start_date, end_date }: Omit<SprintDates, "id">,
  today: string,
  dayOf: (timestamp: string) => string,
  carried = { tasks: 0, minutes: 0 },
) {
  const estimated = tasks.some((t) => t.estimate_minutes) || carried.minutes > 0;
  const size = (t: PlanTask) =>
    estimated ? (t.estimate_minutes ?? 0) : t.parent_id === null ? 1 : 0;
  const total =
    tasks.reduce((n, t) => n + size(t), 0) + (estimated ? carried.minutes : carried.tasks);
  const days: string[] = [];
  for (let d = start_date; d <= end_date; d = addDays(d, 1)) days.push(d);
  const finished = tasks.flatMap((t) =>
    t.completed_at ? [{ day: dayOf(t.completed_at), size: size(t) }] : [],
  );
  return {
    unit: estimated ? ("minutes" as const) : ("tasks" as const),
    total,
    days,
    left: days.map((d) =>
      d > today
        ? null
        : total - finished.reduce((n, f) => n + (f.day <= d ? f.size : 0), 0),
    ),
    ideal: days.map((_, i) => total * (1 - (i + 1) / days.length)),
  };
}
