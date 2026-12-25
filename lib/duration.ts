/** 5400 → "1h 30m". Under a minute counts as nothing worth showing. */
export function formatDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h && m) return `${h}h ${m}m`;
  return h ? `${h}h` : `${m}m`;
}

/** 3725 → "1:02:05", for a running timer. */
export function formatClock(seconds: number): string {
  const p = (n: number) => String(n).padStart(2, "0");
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`;
}

/** Minutes from "1h 30m", "1.5h", "90m", "1:30" or "90". null if unreadable. */
export function parseDuration(text: string): number | null {
  const t = text.trim().toLowerCase();
  let minutes: number;
  let m: RegExpMatchArray | null;
  if ((m = t.match(/^(\d+):([0-5]\d)$/))) minutes = Number(m[1]) * 60 + Number(m[2]);
  else if ((m = t.match(/^(\d+)$/))) minutes = Number(m[1]);
  else if (
    t &&
    (m = t.match(
      /^(?:(\d+(?:\.\d+)?)\s*d(?:ays?)?)?\s*(?:(\d+(?:\.\d+)?)\s*h(?:(?:ou)?rs?)?)?\s*(?:(\d+)\s*m(?:in(?:ute)?s?)?)?$/,
    ))
  )
    // A day of work is 8 hours.
    minutes = Number(m[1] ?? 0) * 480 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
  else return null;
  minutes = Math.round(minutes);
  return minutes >= 1 && minutes <= 600_000 ? minutes : null;
}
