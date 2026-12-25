import type { StatusCategory, TaskStatus } from "@/lib/database.types";

export const STATUS_CATEGORIES: { value: StatusCategory; label: string }[] = [
  { value: "todo", label: "To do" },
  { value: "active", label: "Active" },
  { value: "done", label: "Done" },
];

// Keep in step with the backfill in 0020_phase1_foundation.sql.
const DONE =
  /\b(done|completed?|closed|resolved|shipped|finished|launched|published|released|deployed|delivered|cancell?ed)\b/i;
const NOT_DONE = /\b(not|to be|ready|never)\b/i;
const TODO = /^\s*(backlog|to[ -]?do|new|ideas?|open|planned|planning|not started)\s*$/i;

/** Starting category for a column, from its name. Users can change it. */
export function guessCategory(name: string): StatusCategory {
  if (DONE.test(name) && !NOT_DONE.test(name)) return "done";
  if (TODO.test(name)) return "todo";
  return "active";
}

type StatusLike = Pick<TaskStatus, "id" | "category" | "position">;

export function doneStatusIds(statuses: StatusLike[]): Set<string> {
  return new Set(statuses.filter((s) => s.category === "done").map((s) => s.id));
}

const byPosition = (a: StatusLike, b: StatusLike) => a.position - b.position;

/** Where checking a task off sends it: the first done column. */
export function completeStatusId(statuses: StatusLike[]): string | null {
  return [...statuses].sort(byPosition).find((s) => s.category === "done")?.id ?? null;
}

/** Where new and reopened tasks go: first to-do column, else first open one. */
export function openStatusId(statuses: StatusLike[]): string | null {
  const s = [...statuses].sort(byPosition);
  return (
    s.find((x) => x.category === "todo") ?? s.find((x) => x.category !== "done")
  )?.id ?? null;
}
