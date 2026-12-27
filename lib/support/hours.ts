import type { Hours, ReplyTime } from "./types.ts";

// When a website's team is there, by its own clock.

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

function clock(timeZone: string) {
  const options = { weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const;
  try {
    return new Intl.DateTimeFormat("en-US", { ...options, timeZone });
  } catch {
    return new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" });
  }
}

function openAt(hours: Hours, local: Intl.DateTimeFormat, at: number) {
  const part = Object.fromEntries(local.formatToParts(at).map((p) => [p.type, p.value]));
  const day = DAYS.indexOf(part.weekday);
  const minute = Number(part.hour) * 60 + Number(part.minute);
  const on = (d: number) => hours.days[String(d)]?.map(minutes);
  const today = on(day);
  const before = on((day + 6) % 7);
  return (
    (!!today && minute >= today[0] && (minute < today[1] || today[1] <= today[0])) ||
    // A shift that began yesterday and goes past midnight.
    (!!before && before[1] <= before[0] && minute < before[1])
  );
}

export const isOpen = (hours: Hours | null, now = Date.now()) => !hours || openAt(hours, clock(hours.tz), now);

const STEP = 5 * 60_000;
/** When they're back; null when open now, or never. */
export function opensAt(hours: Hours | null, now = Date.now()): Date | null {
  if (!hours || Object.keys(hours.days).length === 0) return null;
  const local = clock(hours.tz);
  if (openAt(hours, local, now)) return null;
  const first = Math.ceil(now / STEP) * STEP;
  for (let at = first; at < first + 8 * 24 * 60 * 60_000; at += STEP) if (openAt(hours, local, at)) return new Date(at);
  return null;
}

/** "tomorrow at 9:00 AM", on the reader's own clock. */
export function backAt(at: Date, now = new Date()): string {
  const time = at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(at) - day(now)) / 86_400_000);
  return days === 0 ? `at ${time}` : days === 1 ? `tomorrow at ${time}` : `on ${at.toLocaleDateString([], { weekday: "long" })} at ${time}`;
}

export const REPLY_TIME: Record<ReplyTime, string> = {
  "": "",
  minutes: "We usually reply in a few minutes",
  hours: "We usually reply in a few hours",
  day: "We usually reply within a day",
};
