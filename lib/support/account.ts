import type { Properties } from "@/lib/crm/types";
import type { SupportContact } from "@/lib/support/api";
import type { Visitor } from "@/lib/support/types";

// Which plan someone has and how it stands, from whatever set of facts says so.
// The conditions of workflows look in the same places (support_facts in migration 0053).

export const PLAN = ["plan", "plan_name", "subscription_plan", "subscription"];
export const STATUS = ["status", "subscription_status", "account_status", "plan_status"];
export const bare = (key: string) => key.toLowerCase().replace(/^getrepair_/, "");

export function factOf(sets: (Properties | Record<string, unknown> | null | undefined)[], names: string[]): string | null {
  for (const set of sets)
    for (const name of names)
      for (const [key, value] of Object.entries(set ?? {}))
        if (bare(key) === name && (typeof value === "string" || typeof value === "number") && String(value).trim()) return String(value).trim();
  return null;
}
export const isPlanFact = (key: string) => PLAN.includes(bare(key)) || STATUS.includes(bare(key));

/** Where to look, in the same order as workflows. Last what the website says, if its server signed for it. */
export const accountSets = (v: Visitor, contact: SupportContact | null) =>
  [contact?.company?.getrepair, contact?.company?.properties, contact?.properties, v.external_id ? v.data : null];

/** "past_due" → "Past due", "trialing" → "Trialing" */
export function statusText(status: string): string {
  const words = status.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The colour a status is shown in. */
export function statusTone(status: string): "good" | "warn" | "info" | "neutral" {
  const s = status.toLowerCase();
  if (/cancel|churn|expired|past.?due|unpaid|suspend|inactive|closed/.test(s)) return "warn";
  if (/trial/.test(s)) return "info";
  if (/active|paid|paying/.test(s)) return "good";
  return "neutral";
}
