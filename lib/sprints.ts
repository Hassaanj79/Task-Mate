import { addDays, toLocalDay } from "@/lib/dates";
import type { Sprint } from "@/lib/database.types";

export type SprintState = "current" | "upcoming" | "finished";

/** Past its end date but not finished yet still counts as current. */
export function sprintState(s: Sprint, today: string): SprintState {
  if (s.completed_at) return "finished";
  return s.start_date <= today ? "current" : "upcoming";
}

export const STATE_LABEL: Record<SprintState, string> = {
  current: "Current",
  upcoming: "Upcoming",
  finished: "Finished",
};

const short = (day: string) =>
  toLocalDay(day).toLocaleDateString("en-US", { month: "short", day: "numeric" });
export const sprintDates = (s: Pick<Sprint, "start_date" | "end_date">) =>
  `${short(s.start_date)} – ${short(s.end_date)}`;

const length = (s: Sprint) =>
  Math.round((Date.parse(s.end_date) - Date.parse(s.start_date)) / 86_400_000);

/** Follows on from the latest sprint: next number, next day, same length. */
export function nextSprint(sprints: Sprint[], today: string) {
  const last = [...sprints].sort((a, b) => b.end_date.localeCompare(a.end_date))[0];
  const after = last && addDays(last.end_date, 1);
  const start_date = after && after > today ? after : today;
  const number = last?.name.match(/^(.*?)(\d+)\s*$/);
  let n = number ? Number(number[2]) + 1 : sprints.length + 1;
  const base = number ? number[1] : "Sprint ";
  const taken = new Set(sprints.map((s) => s.name.trim().toLowerCase()));
  while (taken.has(`${base}${n}`.trim().toLowerCase())) n++;
  return {
    name: `${base}${n}`,
    goal: "",
    start_date,
    end_date: addDays(start_date, last ? length(last) : 13),
  };
}
