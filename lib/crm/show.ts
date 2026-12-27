import { money } from "@/lib/crm/labels";
import type { Unit } from "@/lib/crm/query";

/** A number of a report, as people read it. */
const plain = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
export const short = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
export function show(v: number | null, unit: Unit): string {
  if (v === null) return "–";
  if (unit === "money") return money(Math.abs(v) >= 1000 ? Math.round(v) : v);
  if (unit === "percent") return `${plain.format(v)}%`;
  if (unit === "days") return `${plain.format(v)} ${v === 1 ? "day" : "days"}`;
  if (unit === "hours") return v >= 48 ? `${plain.format(v / 24)} days` : v < 1 && v > 0 ? `${Math.round(v * 60)} min` : `${plain.format(v)} h`;
  return plain.format(v);
}
