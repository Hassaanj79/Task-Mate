/** Minutes ahead of UTC at that moment. */
function ahead(timeZone: string | undefined, now: number) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" })
      .formatToParts(now).map((x) => [x.type, Number(x.value)]),
  );
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(now / 60_000) * 60_000) / 60_000);
}
const span = (minutes: number) => [Math.floor(minutes / 60) && `${Math.floor(minutes / 60)} h`, minutes % 60 && `${minutes % 60} min`].filter(Boolean).join(" ");

/** A visitor's clock, next to that of whoever looks. Null for a zone nobody knows. */
export function zoneOf(tz: string | undefined, now: number, mine?: string) {
  if (!tz) return null;
  try {
    const theirs = ahead(tz, now);
    const by = theirs - ahead(mine, now);
    const clock = new Date(now).toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" });
    const h = Math.abs(theirs);
    const offset = `GMT${theirs === 0 ? "" : `${theirs < 0 ? "-" : "+"}${Math.floor(h / 60)}${h % 60 ? `:${String(h % 60).padStart(2, "0")}` : ""}`}`;
    return {
      clock,
      apart: by === 0 ? "same as you" : `${span(Math.abs(by))} ${by > 0 ? "ahead" : "behind"}`,
      name: `${tz.split("/").at(-1)!.replaceAll("_", " ")} (${offset})`,
    };
  } catch {
    return null;
  }
}
