import { format } from "date-fns";
import { toLocalDay } from "@/lib/dates";
import type { RepeatUnit, TaskRecurrence } from "@/lib/database.types";

export type RepeatRule = Pick<
  TaskRecurrence,
  "unit" | "every" | "weekdays" | "from_completion" | "until"
>;

export const REPEAT_UNITS: RepeatUnit[] = ["day", "week", "month", "year"];
export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** "Every 2 weeks on Mon, Wed, until Mar 1, 2027" */
export function repeatText(r: RepeatRule): string {
  const days = [...r.weekdays].sort((a, b) => a - b);
  let text = r.every === 1 ? `Every ${r.unit}` : `Every ${r.every} ${r.unit}s`;
  if (r.unit === "week" && days.length > 0) {
    if (r.every === 1 && days.join() === "1,2,3,4,5") text = "Every weekday";
    else text += ` on ${days.map((d) => WEEKDAYS[d - 1]).join(", ")}`;
  }
  if (r.from_completion) text += " after it's done";
  if (r.until) text += `, until ${format(toLocalDay(r.until), "MMM d, yyyy")}`;
  return text;
}
