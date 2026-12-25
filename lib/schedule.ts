import { addDays, dayKey } from "@/lib/dates";

// Layout maths for the calendar and timeline. Everything is in calendar days
// (YYYY-MM-DD), so daylight saving can't shift anything.

export type Dated = { id: string; start_date: string | null; due_date: string | null };
export type Span = { start: string; end: string };

/** The days a task covers. One date alone is a one-day task. */
export function taskSpan(t: Pick<Dated, "start_date" | "due_date">): Span | null {
  const a = t.start_date ?? t.due_date;
  const b = t.due_date ?? t.start_date;
  if (!a || !b) return null;
  const start = dayKey(a);
  const end = dayKey(b);
  // Imported data may have them reversed; the due date is the one that counts.
  return start <= end ? { start, end } : { start: end, end };
}

export function daysBetween(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${dayKey(to)}T00:00:00Z`) - Date.parse(`${dayKey(from)}T00:00:00Z`)) /
      86_400_000,
  );
}

/** 0 = Monday … 6 = Sunday. */
export function weekdayIndex(day: string): number {
  return (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
}

export function startOfWeek(day: string): string {
  return addDays(day, -weekdayIndex(day));
}

export function monthOf(day: string): string {
  return day.slice(0, 7);
}

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** Mondays of every week shown for a month. */
export function monthWeeks(month: string): string[] {
  const last = addDays(`${addMonths(month, 1)}-01`, -1);
  const weeks: string[] = [];
  for (let w = startOfWeek(`${month}-01`); w <= last; w = addDays(w, 7)) weeks.push(w);
  return weeks;
}

export type Segment<T> = {
  task: T;
  /** First column (0–6) and number of columns. */
  col: number;
  span: number;
  lane: number;
  startsHere: boolean;
  endsHere: boolean;
};

/** Bars for one week, stacked in lanes so none overlap. Longest first. */
export function layoutWeek<T extends Dated>(tasks: T[], monday: string): Segment<T>[] {
  const sunday = addDays(monday, 6);
  const inWeek = tasks
    .map((task) => ({ task, span: taskSpan(task) }))
    .filter(
      (x): x is { task: T; span: Span } =>
        x.span !== null && x.span.start <= sunday && x.span.end >= monday,
    )
    .sort(
      (a, b) =>
        a.span.start.localeCompare(b.span.start) || b.span.end.localeCompare(a.span.end),
    );
  const laneEnd: number[] = [];
  return inWeek.map(({ task, span }) => {
    const col = Math.max(0, daysBetween(monday, span.start));
    const endCol = Math.min(6, daysBetween(monday, span.end));
    let lane = laneEnd.findIndex((e) => e < col);
    if (lane < 0) lane = laneEnd.length;
    laneEnd[lane] = endCol;
    return {
      task,
      col,
      span: endCol - col + 1,
      lane,
      startsHere: span.start >= monday,
      endsHere: span.end <= sunday,
    };
  });
}

export type DateChange = { start_date: string | null; due_date: string | null };

/** Move a task by whole days, keeping its length and whichever dates it has. */
export function shiftDates(t: Pick<Dated, "start_date" | "due_date">, days: number): DateChange {
  return {
    start_date: t.start_date ? addDays(t.start_date, days) : null,
    due_date: t.due_date ? addDays(t.due_date, days) : null,
  };
}

/** Drag one edge of a bar. The other edge stays put and can't be crossed. */
export function resizeDates(
  t: Pick<Dated, "start_date" | "due_date">,
  edge: "start" | "end",
  days: number,
): DateChange {
  const span = taskSpan(t);
  if (!span) return { start_date: null, due_date: null };
  if (edge === "start") {
    const start = addDays(span.start, days);
    return { start_date: start < span.end ? start : span.end, due_date: span.end };
  }
  const end = addDays(span.end, days);
  return { start_date: span.start, due_date: end > span.start ? end : span.start };
}
