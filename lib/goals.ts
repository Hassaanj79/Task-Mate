import type { Goal, GoalTarget } from "./database.types.ts";

export type TaskCounts = { done: number; total: number };

/** From 0 to 1. Works for numbers that should go down too. */
export function targetProgress(t: GoalTarget, counts?: TaskCounts): number {
  if (t.kind === "tasks") return counts?.total ? counts.done / counts.total : 0;
  const share = (t.current_value - t.start_value) / (t.target_value - t.start_value);
  return Math.min(1, Math.max(0, share));
}

/** The average of its targets. null without any. */
export function goalProgress(
  targets: GoalTarget[],
  counts: ReadonlyMap<string, TaskCounts>,
): number | null {
  if (targets.length === 0) return null;
  return targets.reduce((n, t) => n + targetProgress(t, counts.get(t.id)), 0) / targets.length;
}

/** Whole percents, where only a finished goal says 100. */
export const percent = (progress: number) =>
  progress >= 1 ? 100 : Math.min(99, Math.round(progress * 100));

export type GoalState = "empty" | "upcoming" | "reached" | "missed" | "behind" | "on_track";

export const GOAL_STATE_LABEL: Record<GoalState, string> = {
  empty: "No targets",
  upcoming: "Not started",
  reached: "Reached",
  missed: "Overdue",
  behind: "Behind",
  on_track: "On track",
};

const dayNumber = (day: string) => Date.parse(day) / 86_400_000;

/** How far a steady pace would be by the end of today. null without a due date. */
export function expectedProgress(
  g: Pick<Goal, "start_date" | "due_date">,
  today: string,
): number | null {
  if (!g.due_date) return null;
  const length = dayNumber(g.due_date) - dayNumber(g.start_date) + 1;
  const passed = dayNumber(today) - dayNumber(g.start_date) + 1;
  return Math.min(1, Math.max(0, passed / length));
}

/** Behind means at least 10 points short of a steady pace. */
export function goalState(
  g: Pick<Goal, "start_date" | "due_date">,
  progress: number | null,
  today: string,
): GoalState {
  if (progress === null) return "empty";
  if (progress >= 1) return "reached";
  if (g.due_date && g.due_date < today) return "missed";
  if (g.start_date > today) return "upcoming";
  const expected = expectedProgress(g, today);
  return expected !== null && progress <= expected - 0.1 ? "behind" : "on_track";
}

/** 1234.5 with unit "$" → "$1,234.5"; with "orders" → "1,234.5 orders". */
export function withUnit(value: number, unit: string | null): string {
  const n = Math.abs(value).toLocaleString("en-US", { maximumFractionDigits: 6 });
  const sign = value < 0 ? "-" : "";
  if (!unit) return sign + n;
  if (/^[$€£¥₨₹]$|^Rs\.?$/.test(unit)) return sign + unit + n;
  return unit === "%" ? `${sign}${n}%` : `${sign}${n} ${unit}`;
}
