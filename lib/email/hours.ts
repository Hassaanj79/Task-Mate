// Which emails a person wants, and when the next one may arrive.

export type EmailKind = "assigned" | "mentions" | "comments" | "updates" | "messages";

/** A person's choices. Missing until migration 0031 is applied: everything, right away. */
export type EmailChoices = {
  email_off?: string[];
  /** any time, only in working hours ("work"), or only outside them ("off"). */
  email_when?: "any" | "work" | "off";
  /** 0 is Sunday. */
  work_days?: number[];
  /** "09:00". An end before the start is a shift past midnight. */
  work_start?: string;
  work_end?: string;
  timezone?: string | null;
};

export const wants = (c: EmailChoices, kind: EmailKind) => !c.email_off?.includes(kind);

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

function clock(timeZone: string | null | undefined) {
  const options = { weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const;
  try {
    return new Intl.DateTimeFormat("en-US", { ...options, timeZone: timeZone || "UTC" });
  } catch {
    return new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" });
  }
}

// Clocks everywhere are whole quarters apart, so five minutes hits every
// start and end that people pick, daylight saving included.
const STEP = 5 * 60_000;
const WEEK = 8 * 24 * 60 * 60_000;

/** null: send it now. */
export function sendAt(c: EmailChoices, now = new Date()): Date | null {
  const { email_when: when = "any", work_days: days, work_start, work_end } = c;
  if (when === "any" || !days || !work_start || !work_end) return null;
  const local = clock(c.timezone);
  const start = minutes(work_start);
  const end = minutes(work_end);

  const allowed = (at: number) => {
    const part = Object.fromEntries(local.formatToParts(at).map((p) => [p.type, p.value]));
    const day = DAYS.indexOf(part.weekday);
    const minute = Number(part.hour) * 60 + Number(part.minute);
    const today = days.includes(day);
    const working =
      start < end
        ? today && minute >= start && minute < end
        : (today && minute >= start) || (days.includes((day + 6) % 7) && minute < end);
    return working === (when === "work");
  };

  if (allowed(now.getTime())) return null;
  const first = Math.ceil(now.getTime() / STEP) * STEP;
  for (let at = first; at < first + WEEK; at += STEP) if (allowed(at)) return new Date(at);
  return null;
}
