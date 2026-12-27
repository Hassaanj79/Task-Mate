import { factOf, STATUS } from "@/lib/support/account";
import type { Lifecycle, Properties } from "@/lib/crm/types";

/** What the status of someone's GetRepair account makes them; null when it doesn't say. */
export function kindFrom(account: Properties | null | undefined): Lifecycle | null {
  const status = factOf([account], STATUS)?.toLowerCase();
  if (!status) return null;
  // Before "active" and "paid", which are also in inactive and unpaid.
  if (/cancel|churn|expired|inactive|closed|deactivated|terminated/.test(status)) return "former";
  if (/trial/.test(status)) return "trialing";
  // Behind with paying is still a customer.
  if (/active|paid|paying|past.?due|suspend|paused/.test(status)) return "customer";
  return null;
}

/** Of what was sent, only what the record has nothing for yet: what someone typed is never replaced. */
export function gapsIn<T extends object>(now: Partial<Record<keyof T, unknown>> | null | undefined, sent: T): Partial<T> {
  return Object.fromEntries(Object.entries(sent).filter(([key, value]) => value && !now?.[key as keyof T])) as Partial<T>;
}

/**
 * The kind to give a record now that the account changed, or undefined to leave
 * it. One that isn't what the account made it, was chosen by someone: that stays.
 * Only a lead always becomes trialing with a trial: that's how it was before 0059.
 */
export function nextKind(now: Lifecycle | null, before: Properties | null | undefined, after: Properties | null | undefined): Lifecycle | undefined {
  const next = kindFrom(after) ?? undefined;
  // New records, and those the account says nothing about, start as a lead.
  return next !== now && (now === null || now === (kindFrom(before) ?? "lead") || (now === "lead" && next === "trialing")) ? next : undefined;
}
