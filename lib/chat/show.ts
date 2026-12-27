import { format, isThisYear, isToday, isYesterday } from "date-fns";

export function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export const timeOf = (iso: string) => format(new Date(iso), "h:mm a");
export const fullTime = (iso: string) => format(new Date(iso), "EEEE, MMMM d, yyyy 'at' h:mm a");

export function dayOf(iso: string) {
  const d = new Date(iso);
  if (isToday(d)) return "Today";
  if (isYesterday(d)) return "Yesterday";
  return format(d, isThisYear(d) ? "EEEE, MMMM d" : "MMMM d, yyyy");
}
/** For lists of messages from different days. */
export const whenOf = (iso: string) => (isToday(new Date(iso)) ? timeOf(iso) : `${dayOf(iso)}, ${timeOf(iso)}`);
