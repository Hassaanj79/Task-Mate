import { date } from "@/components/reports/format";
import { dayKey, todayKey } from "@/lib/dates";
import { fieldLabel, money, valueText } from "@/lib/crm/labels";
import type { Invoice } from "@/lib/crm/invoice-list";
import type { Properties } from "@/lib/crm/types";
import { bare, PLAN, STATUS, statusText } from "@/lib/support/account";

// What the GetRepair app sends about an account, sorted into what it means.
// Anything it sends that isn't known here ends up in `more`, so nothing gets lost.

export type Row = { label: string; value: string };
/** How much of something is used. Without a limit there's no bar. */
export type Meter = { label: string; used: number; limit: number | null; text: string };
export type Figure = { label: string; value: string; note: string };
export type Notice = { tone: "red" | "amber" | "blue"; text: string };
export type AccountView = {
  notices: Notice[];
  /** The big numbers of a section. */
  prices: Figure[];
  activity: Figure[];
  billing: Row[];
  usage: Row[];
  modules: { name: string; count: string | null }[];
  limits: Meter[];
  stores: { name: string; phone: string | null }[];
  iris: Meter[];
  account: Row[];
  links: { label: string; href: string }[];
  /** Sent as text with the account, instead of to /crm/invoices. */
  invoices: Invoice[];
  more: Row[];
};

const DAY = 86_400_000;
const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
const count = (n: number) => n.toLocaleString("en-US");
const many = (n: number, one: string) => `${count(n)} ${one}${n === 1 ? "" : "s"}`;
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const spaced = (text: string) => capital(text.replaceAll("_", " "));

/** "in 5 days", "today", "25 days ago" */
export function away(day: string, today: string): string {
  const n = days(today, day);
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  return n > 0 ? `in ${many(n, "day")}` : `${many(-n, "day")} ago`;
}

/** "Repair Tickets (21), Inventory (48)", most used first */
export function modulesIn(text: string): AccountView["modules"] {
  return text
    .split(/,\s*(?=[^)]*(?:\(|$))/)
    .map((part) => {
      const [, name, n] = /^(.*?)\s*\((\d[\d,]*)\)$/.exec(part.trim()) ?? [null, part.trim(), null];
      return { name, count: n && count(Number(n.replaceAll(",", ""))) };
    })
    .filter((m) => m.name)
    .sort((a, b) => Number(b.count?.replaceAll(",", "") ?? -1) - Number(a.count?.replaceAll(",", "") ?? -1));
}

/** "Main St | +1 555 0100", one per line or with ; or , after the phone number */
export function storesIn(text: string): AccountView["stores"] {
  return text
    .replace(/(\d),\s+(?=[^|]*\|)/g, "$1\n")
    .split(/[\n;]/)
    .map((part) => {
      const [name, ...phone] = part.split("|").map((s) => s.trim());
      return { name, phone: phone.join(" ") || null };
    })
    .filter((s) => s.name || s.phone);
}

/** "2026-01-31 | INV-1 | paid | 79.99 USD | Growth plan | https://…", one per line; null when any line is something else */
export function invoicesIn(text: string): Invoice[] | null {
  const list = text.split("\n").filter((line) => line.trim()).map((line, i): Invoice | null => {
    const [day, number, status, total, ...rest] = line.split("|").map((s) => s.trim());
    const [, amount, currency] = /^(-?[\d,]+(?:\.\d+)?) ([A-Z]{3})$/.exec(total ?? "") ?? [];
    if (!/^\d{4}-\d\d-\d\d$/.test(day) || !status || !amount) return null;
    const url = /^https:\/\/\S+$/.test(rest.at(-1) ?? "") ? rest.pop()! : null;
    return {
      id: `${i}-${number}`, external_id: number, number: number || null, status, amount: Number(amount.replaceAll(",", "")), currency,
      issued_on: day, due_on: null, paid_on: null, description: rest.filter(Boolean).join(" | ") || null, url,
    };
  });
  return list.every((i) => i !== null) ? list.sort((a, b) => b.issued_on.localeCompare(a.issued_on)) : null;
}

/** What the GetRepair app says about one person, from their getrepair_… fields; the others are left alone. */
export function personRows(properties: Properties, today = todayKey()): Row[] {
  const on = (v: string) => `${date(dayKey(v), { month: "short", day: "numeric", year: "numeric" })}, ${away(dayKey(v), today)}`;
  const KNOWN: Record<string, [label: string, show?: (value: string) => string]> = {
    role: ["Role", (v) => spaced(v.toLowerCase())],
    active: ["Can sign in"],
    stores: ["Works at"],
    last_login: ["Last login", (v) => (/^\d{4}-\d\d-\d\d/.test(v) ? on(v) : v)],
    logins_30d: ["Logins", (v) => `${v} in 30 days`],
    active_days_30d: ["Active days", (v) => `${v} in 30 days`],
    login_history: ["Login history"],
    user_id: ["GetRepair user ID"],
  };
  const order = Object.keys(KNOWN);
  const at = (key: string) => (order.includes(key) ? order.indexOf(key) : order.length);
  return Object.entries(properties)
    .filter(([key, value]) => key.startsWith("getrepair_") && value !== null && value !== "")
    .map(([key, value]) => [bare(key), valueText(value)] as const)
    .sort(([a], [b]) => at(a) - at(b))
    .map(([key, value]) => (key in KNOWN ? { label: KNOWN[key][0], value: KNOWN[key][1]?.(value) ?? value } : { label: fieldLabel(key), value }));
}

/** The phone number of the first store, for a company without one. */
export function storePhone(facts: Properties | null | undefined): string | undefined {
  const phone = typeof facts?.stores === "string" ? storesIn(facts.stores).find((s) => s.phone)?.phone : null;
  return phone && phone.length <= 60 ? phone : undefined;
}

export function accountView(facts: Properties | null | undefined, today = todayKey()): AccountView {
  const left = new Map<string, unknown>();
  for (const [key, value] of Object.entries(facts ?? {}))
    if (value !== null && value !== undefined && value !== "" && !(Array.isArray(value) && !value.length)) left.set(bare(key), value);

  // Each takes a fact that is what it should be; any other stays for `more`.
  const take = <T,>(key: string, read: (value: unknown) => T | null): T | null => {
    const value = left.has(key) ? read(left.get(key)) : null;
    if (value !== null) left.delete(key);
    return value;
  };
  const text = (key: string) => take(key, (v) => valueText(v));
  const number = (key: string) =>
    take(key, (v) => ((typeof v === "number" || (typeof v === "string" && v.trim())) && Number.isFinite(Number(v)) ? Number(v) : null));
  const day = (key: string) =>
    take(key, (v) => (typeof v === "string" && /^\d{4}-\d\d-\d\d/.test(v) && !Number.isNaN(Date.parse(dayKey(v))) ? dayKey(v) : null));
  const yes = (key: string) =>
    take(key, (v) => (/^(yes|true|1)$/i.test(String(v)) ? true : /^(no|false|0)$/i.test(String(v)) ? false : null));
  const link = (key: string) => take(key, (v) => (typeof v === "string" && /^https:\/\/\S+$/.test(v) ? v : null));

  const on = (d: string) => date(d, { month: "short", day: "numeric", ...(d.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }) });
  const rows = (...list: [string, string | null | false | undefined][]): Row[] =>
    list.flatMap(([label, value]) => (value ? [{ label, value }] : []));

  // The plan and status shown at the top of the account, found as factOf does.
  const top = (names: string[]) => {
    const key = names.find((k) => ["string", "number"].includes(typeof left.get(k)) && String(left.get(k)).trim());
    const value = key ? String(left.get(key)) : "";
    if (key) left.delete(key);
    return value.toLowerCase();
  };
  top(PLAN);
  const status = top(STATUS);
  const trial = /trial/.test(status);
  const gone = /cancel|churn|expired|closed/.test(status);

  const trialEnd = day("trial_end");
  const trialSoon = yes("trial_ending_soon");
  const trialIdle = yes("trial_inactive");
  const renewal = day("renewal_date");
  const canceled = day("canceled_on");
  const cancels = yes("cancels_at_period_end");
  const grace = day("grace_until");
  const active = yes("account_active");
  // The team judges that itself, in fields of its own.
  left.delete("at_risk");
  const card = yes("card_on_file");
  const onboarded = yes("onboarding_completed");
  const offer = text("open_offer");
  const login = day("last_login");
  const sinceLogin = number("days_since_login");
  const invoice = { on: day("last_invoice_date"), amount: number("last_invoice_amount"), status: text("last_invoice_status") };

  const notices: Notice[] = [];
  const say = (tone: Notice["tone"], text: string) => notices.push({ tone, text });
  if (active === false && !gone) say("red", "This account is switched off");
  if (invoice.status && /open|unpaid|past.?due|uncollectible|failed/i.test(invoice.status))
    say("red", `Last invoice${invoice.amount !== null ? ` of ${money(invoice.amount)}` : ""} isn't paid`);
  if (canceled) say("red", `${canceled > today ? "Cancels" : "Cancelled"} on ${on(canceled)}`);
  else if (cancels) say("red", renewal ? `Cancels on ${on(renewal)}, ${away(renewal, today)}` : "Cancels at the end of this period");
  if (grace && grace >= today) say("red", `Grace period until ${on(grace)}, ${away(grace, today)}`);
  if (trial && trialEnd) {
    const n = days(today, trialEnd);
    say(n <= 7 || trialSoon ? "amber" : "blue", `Trial ${n < 0 ? "ended" : "ends"} ${on(trialEnd)}, ${away(trialEnd, today)}`);
  } else if (trial && trialSoon) say("amber", "The trial ends soon");
  if (trialIdle) say("amber", "Not using the trial");
  if (card === false && !gone) say("amber", "No card on file");
  if (onboarded === false && !gone) say("amber", "Setup isn't finished");
  if (offer) say("blue", `Open offer: ${offer}`);

  const prices: Figure[] = [];
  const activity: Figure[] = [];
  const mrr = number("mrr");
  const later = number("trial_mrr");
  if (trial && later !== null) prices.push({ label: "After the trial", value: money(later), note: "a month" });
  else if (mrr !== null) prices.push({ label: "Monthly revenue", value: money(mrr), note: "a month" });
  if (login) activity.push({ label: "Last login", value: capital(away(login, today)), note: on(login) });
  else if (sinceLogin !== null) activity.push({ label: "Last login", value: `${many(sinceLogin, "day")} ago`, note: "when last updated" });
  const totals: [string, string | null][] = [];
  for (const [recent, all, label] of [["tickets_30d", "ticket_count", "Tickets"], ["sales_30d", "sales_count", "Sales"]]) {
    const n = number(recent);
    const total = number(all);
    if (n !== null) activity.push({ label, value: count(n), note: total === null ? "in 30 days" : `in 30 days, ${count(total)} in all` });
    else if (total !== null) totals.push([label, `${count(total)} in all`]);
  }

  const paid = number("total_paid");
  const invoices = number("paid_invoice_count");
  if (paid !== null) prices.push({ label: "Paid so far", value: money(paid), note: invoices === null ? "in all" : many(invoices, "invoice") });
  const billing = rows(
    ["Monthly now", trial && later !== null && mrr !== null && money(mrr)],
    ["After the trial", !trial && later ? `${money(later)} a month` : null],
    ["Subscription", take("subscription_status", (v) => (/^none$/i.test(String(v)) ? "None" : statusText(valueText(v))))],
    ["Billed", take("billing_interval", (v) => spaced(valueText(v)))],
    [trial && renewal === trialEnd ? "First payment" : "Renews", renewal && !cancels && !canceled && !gone && `${on(renewal)}, ${away(renewal, today)}`],
    ["Card", card === null ? null : card ? "On file" : "None"],
    ["Last invoice", [invoice.on && on(invoice.on), invoice.amount !== null && money(invoice.amount), invoice.status && spaced(invoice.status).toLowerCase()].filter(Boolean).join(" · ")],
    ["Paid invoices", paid === null && invoices !== null && count(invoices)],
    ["Discount", text("discount")],
    ["Add-ons", text("addons")],
  );

  const logins = number("logins_30d");
  const activeDays = number("active_days_30d");
  const usage = rows(
    ...totals,
    ["Logins", logins !== null && `${count(logins)} in 30 days`],
    ["Active days", activeDays !== null && `${count(activeDays)} in 30 days`],
  );

  const meter = (label: string, usedKey: string, limitKey: string, show: (n: number) => string): Meter[] => {
    const used = number(usedKey);
    if (used === null) return [];
    const limit = number(limitKey);
    return [{ label, used, limit, text: limit === null ? show(used) : `${show(used)} of ${show(limit)}` }];
  };

  const signup = day("signup_date");
  const admin = link("admin_link");
  const stripe = take("stripe_customer_id", (v) => (typeof v === "string" && /^cus_\w+$/.test(v) ? v : null));

  return {
    invoices: take("invoices", (v) => (typeof v === "string" ? invoicesIn(v) : null)) ?? [],
    notices,
    prices,
    activity,
    billing,
    usage,
    modules: take("active_modules", (v) => modulesIn(valueText(v))) ?? [],
    limits: [...meter("Users", "user_count", "seat_limit", count), ...meter("Stores", "store_count", "store_limit", count)],
    stores: take("stores", (v) => storesIn(Array.isArray(v) ? v.join("\n") : valueText(v))) ?? [],
    iris: [
      ...meter("Last 4 hours", "iris_spend_4h", "iris_limit_4h", money),
      ...meter("This week", "iris_spend_week", "iris_limit_week", money),
      ...meter("In all", "iris_spend_total", "", money),
    ],
    account: rows(
      ["Signed up", signup && `${on(signup)}, ${away(signup, today)}`],
      ["Trial ended", !trial && trialEnd && trialEnd < today && on(trialEnd)],
      ["Trial ends", trialEnd && (trial || trialEnd >= today) && on(trialEnd)],
      ["Access", active === null ? null : active ? "On" : "Switched off"],
      ["Setup", onboarded === null ? null : onboarded ? "Finished" : "Not finished"],
    ),
    links: [
      ...(admin ? [{ label: "Admin panel", href: admin }] : []),
      ...(stripe ? [{ label: "Stripe", href: `https://dashboard.stripe.com/customers/${stripe}` }] : []),
    ],
    more: [...left].map(([key, value]) => ({ label: fieldLabel(key), value: valueText(value) })),
  };
}

/** The account's own facts, to go with a company's details. */
export function accountRows(facts: Properties | null | undefined): Row[] {
  const { account, more } = accountView(facts);
  return [...account, ...more];
}
