import { toLocalDay } from "@/lib/dates";
import { formatDuration } from "@/lib/duration";
import type { Bucket } from "@/lib/reports";

export const date = (day: string, options: Intl.DateTimeFormatOptions) =>
  toLocalDay(day).toLocaleDateString("en-US", options);
export const shortDay = (day: string) => date(day, { month: "short", day: "numeric" });
export const bucketTitle = (b: Bucket) =>
  b.from === b.to
    ? date(b.from, { weekday: "short", month: "short", day: "numeric" })
    : `${shortDay(b.from)} – ${shortDay(b.to)}`;
/** Nothing tracked reads better as a dash. */
export const time = (seconds: number) => (seconds > 0 ? formatDuration(seconds) : "–");
export const count = (n: number) => n.toLocaleString("en-US");
/** Planned time: 479.9 → "8h". */
export const planned = (minutes: number) => formatDuration(Math.round(minutes) * 60);
