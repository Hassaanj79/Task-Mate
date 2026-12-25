import { addDays } from "@/lib/dates";

/** What workspace_report() (migration 0026) returns. */
export type Report = {
  totals: {
    open: number;
    overdue: number;
    created: number;
    completed: number;
    previous_created: number;
    previous_completed: number;
    seconds: number;
    previous_seconds: number;
  };
  days: { day: string; created: number; completed: number; seconds: number }[];
  /** user_id null: tasks nobody is assigned to. */
  people: ({ user_id: string | null } & ReportCounts)[];
  projects: ({ project_id: string } & ReportCounts)[];
  timesheet: { user_id: string; day: string; seconds: number }[];
  /** The 50 with the most time in the period. */
  tasks: {
    task_id: string;
    title: string;
    project_id: string;
    seconds: number;
    estimate_minutes: number | null;
    total_seconds: number;
  }[];
};
export type ReportCounts = { open: number; overdue: number; completed: number; seconds: number };

export const PERIODS = [
  { id: "7d", label: "Last 7 days" },
  { id: "30d", label: "Last 30 days" },
  { id: "90d", label: "Last 90 days" },
  { id: "month", label: "This month" },
  { id: "last-month", label: "Last month" },
  { id: "custom", label: "Custom dates" },
] as const;
export type PeriodId = (typeof PERIODS)[number]["id"];

export const MAX_DAYS = 366;
export const DEFAULT_PERIOD: PeriodId = "30d";

export type Range = { from: string; to: string };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (s: string | null): s is string =>
  !!s && DAY.test(s) && !Number.isNaN(Date.parse(s)) && addDays(s, 0) === s;

export const daysBetween = ({ from, to }: Range) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

/** The chosen period from the URL, falling back to the default. */
export function parsePeriod(params: URLSearchParams, today: string): { period: PeriodId } & Range {
  const from = params.get("from");
  const to = params.get("to");
  if (isDay(from) && isDay(to) && from <= to && daysBetween({ from, to }) <= MAX_DAYS)
    return { period: "custom", from, to };
  const asked = params.get("period");
  const period =
    PERIODS.find((p) => p.id === asked && p.id !== "custom")?.id ?? DEFAULT_PERIOD;
  return { period, ...presetRange(period, today) };
}

function presetRange(period: PeriodId, today: string): Range {
  const first = `${today.slice(0, 8)}01`;
  switch (period) {
    case "month":
      return { from: first, to: today };
    case "last-month": {
      const to = addDays(first, -1);
      return { from: `${to.slice(0, 8)}01`, to };
    }
    default:
      return { from: addDays(today, 1 - parseInt(period)), to: today };
  }
}

export type Bucket = { from: string; to: string };

/** One bar or column per day, or per week (from Monday) for longer periods. */
export function buckets({ from, to }: Range, maxDaily = 31): Bucket[] {
  const out: Bucket[] = [];
  if (daysBetween({ from, to }) <= maxDaily) {
    for (let d = from; d <= to; d = addDays(d, 1)) out.push({ from: d, to: d });
    return out;
  }
  for (let d = from; d <= to; ) {
    const weekday = (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;
    const sunday = addDays(d, 6 - weekday);
    const end = sunday < to ? sunday : to;
    out.push({ from: d, to: end });
    d = addDays(end, 1);
  }
  return out;
}

/** Adds up `rows` into the buckets their day falls in. */
export function sumInto<T extends { day: string }>(
  list: Bucket[],
  rows: T[],
  value: (row: T) => number,
): number[] {
  const sums = list.map(() => 0);
  for (const row of rows) {
    const i = list.findIndex((b) => row.day >= b.from && row.day <= b.to);
    if (i >= 0) sums[i] += value(row);
  }
  return sums;
}

/** Round axis steps: 0, 5, 10 … `min` is the smallest step that makes sense. */
export function axisTicks(max: number, min = 1, count = 4): number[] {
  const rough = Math.max(max, min) / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(min, [1, 2, 5, 10].find((m) => m * power >= rough)! * power);
  const ticks = [0];
  while (ticks[ticks.length - 1] < max || ticks.length < 2) ticks.push(ticks.length * step);
  return ticks;
}
