// Start/due dates are calendar days, not instants. They're stored as midnight
// UTC (due_date) or a plain date (start_date), so only the YYYY-MM-DD part is
// meaningful. `new Date(value)` would shift the day west of Greenwich.

/** The YYYY-MM-DD part of a stored date. */
export function dayKey(value: string): string {
  return value.slice(0, 10);
}

/** A stored date as local midnight of the same calendar day. */
export function toLocalDay(value: string): Date {
  const [y, m, d] = dayKey(value).split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** Today as YYYY-MM-DD in the runtime's own timezone. */
export function todayKey(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** YYYY-MM-DD (from a date input) to the stored due_date format. */
export function dayToTimestamp(day: string): string {
  return `${dayKey(day)}T00:00:00.000Z`;
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${dayKey(day)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Overdue from the day after the due date. */
export function isOverdue(value: string, today = todayKey()): boolean {
  return dayKey(value) < today;
}
