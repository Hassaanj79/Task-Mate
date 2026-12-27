export function timezones(): string[] {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const fn = (Intl as any).supportedValuesOf;
    if (typeof fn === "function") return fn("timeZone");
  } catch {
    // ignore
  }
  return ["UTC", "America/New_York", "Europe/London", "Asia/Karachi", "Asia/Tokyo"];
}
