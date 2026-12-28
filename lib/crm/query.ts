import type { Joined } from "@/lib/conditions";
import { addDays } from "../dates.ts";
import { allFields } from "./fields.ts";
import type { CrmField, FieldEntity } from "@/lib/crm/types";

// What workflows, lead routing and reports are made of: the fields they can
// use, conditions, steps and report definitions. The database does the work;
// keep the fields in step with crm_field() in migration 0061.

export type Source = "lead" | "contact" | "company" | "deal" | "activity";
export type RouteEntity = "lead" | "company" | "deal";

export const SOURCE: Record<Source, string> = {
  deal: "Deals",
  lead: "Leads",
  contact: "Contacts",
  company: "Companies",
  activity: "Activities",
};

export type Op =
  | "is" | "is_not" | "contains" | "not_contains" | "starts" | "filled" | "empty" | "more" | "less"
  | "before" | "after" | "last_days" | "next_days" | "older_days";
export type Rule = { field: string; op: Op; value?: string | string[] };
export type Conditions = Joined<Rule>;
export const NO_CONDITIONS: Conditions = { match: "all", rules: [] };

/** What a value looks like, and so which comparisons make sense. */
export type QueryKind =
  | "text" | "number" | "money" | "days" | "hours" | "date" | "choice" | "yesno"
  | "person" | "stage" | "pipeline" | "stage_kind" | "lifecycle" | "activity" | "followup";
export type QueryField = {
  key: string;
  label: string;
  kind: QueryKind;
  options?: string[];
  /** Can be filtered on, but there are too many different values to group by. */
  loose?: boolean;
  /** Worked out, not stored: it can't be watched for changes. */
  derived?: boolean;
};

const PEOPLE: QueryField[] = [
  { key: "owner_id", label: "Owner", kind: "person" },
  { key: "created_by", label: "Added by", kind: "person", derived: true },
  { key: "created_at", label: "Date added", kind: "date", derived: true },
  { key: "updated_at", label: "Last changed", kind: "date", derived: true },
];
const LAST: QueryField = { key: "last_activity", label: "Last activity", kind: "date", derived: true };

const FIELDS: Record<Exclude<Source, "lead">, QueryField[]> = {
  deal: [
    { key: "stage_id", label: "Stage", kind: "stage" },
    { key: "stage_kind", label: "Outcome", kind: "stage_kind", derived: true },
    { key: "pipeline_id", label: "Pipeline", kind: "pipeline" },
    { key: "amount", label: "Amount", kind: "money" },
    { key: "weighted", label: "Likely amount", kind: "money", derived: true },
    { key: "close_date", label: "Expected close", kind: "date" },
    { key: "closed_at", label: "Date won or lost", kind: "date", derived: true },
    { key: "stage_entered_at", label: "In this stage since", kind: "date", derived: true },
    { key: "days_in_stage", label: "Days in this stage", kind: "days", derived: true },
    { key: "days_to_close", label: "Days from added to closed", kind: "days", derived: true },
    { key: "lost_reason", label: "Lost because", kind: "text" },
    // Whoever wins the deal puts it in, not a workflow.
    { key: "p:stripe_url", label: "Stripe link", kind: "text", loose: true, derived: true },
    { key: "name", label: "Name", kind: "text", loose: true },
    { key: "description", label: "Description", kind: "text", loose: true },
    LAST,
    ...PEOPLE,
  ],
  contact: [
    { key: "lifecycle", label: "Kind", kind: "lifecycle" },
    { key: "job_title", label: "Job title", kind: "text" },
    { key: "name", label: "Name", kind: "text", loose: true },
    { key: "email", label: "Email", kind: "text", loose: true },
    { key: "phone", label: "Phone", kind: "text", loose: true },
    { key: "description", label: "Description", kind: "text", loose: true },
    { key: "response_hours", label: "Hours until first contact", kind: "hours", derived: true },
    LAST,
    ...PEOPLE,
  ],
  company: [
    { key: "lifecycle", label: "Kind", kind: "lifecycle" },
    { key: "industry", label: "Industry", kind: "text" },
    { key: "city", label: "City", kind: "text" },
    { key: "state", label: "State", kind: "text" },
    { key: "zip", label: "ZIP", kind: "text" },
    { key: "country", label: "Country", kind: "text" },
    { key: "name", label: "Name", kind: "text", loose: true },
    { key: "domain", label: "Website domain", kind: "text", loose: true },
    { key: "phone", label: "Phone", kind: "text", loose: true },
    { key: "description", label: "Description", kind: "text", loose: true },
    { key: "p:payments", label: "Payments", kind: "money" },
    LAST,
    ...PEOPLE,
  ],
  activity: [
    { key: "type", label: "Type", kind: "activity" },
    { key: "person", label: "Person", kind: "person" },
    { key: "happened_at", label: "Date", kind: "date" },
    { key: "state", label: "Follow-up state", kind: "followup" },
    { key: "due_date", label: "Due", kind: "date" },
    { key: "done_at", label: "Date finished", kind: "date" },
    { key: "subject", label: "Subject", kind: "text", loose: true },
    ...PEOPLE,
  ],
};

const OF_COMPANY: QueryField[] = (
  [["name", "name", true], ["city", "city"], ["state", "state"], ["zip", "ZIP"], ["country", "country"], ["industry", "industry"]] as const
).map(([key, label, loose]) => ({ key: `company:${key}`, label: `Company ${label}`, kind: "text", loose, derived: true }));

const OWN_KIND: Partial<Record<CrmField["type"] & string, QueryKind>> = {
  number: "number", money: "money", date: "date", select: "choice", yesno: "yesno",
};

// What the GetRepair app sends about a company. In migration 0061 these are looked up by name.
const FACTS: QueryField[] = (
  [
    ["last_login", "Last login", "date"],
    ["logins_30d", "Logins in 30 days", "number"],
    ["active_days_30d", "Active days in 30 days", "number"],
    ["tickets_30d", "Tickets in 30 days", "number"],
    ["ticket_count", "Tickets in all", "number"],
    ["sales_30d", "Sales in 30 days", "number"],
    ["sales_count", "Sales in all", "number"],
    ["iris_spend_4h", "Iris use in 4 hours", "money"],
    ["iris_spend_week", "Iris use this week", "money"],
    ["iris_percent_week", "Iris weekly limit used (%)", "number"],
    ["iris_spend_total", "Iris use in all", "money"],
    ["active_modules", "Modules in use", "text"],
    ["plan", "Plan", "text"],
    ["status", "Account status", "text"],
    ["subscription_status", "Subscription", "text"],
    ["billing_interval", "Billed", "text"],
    ["mrr", "Monthly revenue", "money"],
    ["trial_mrr", "Monthly after the trial", "money"],
    ["total_paid", "Paid so far", "money"],
    ["paid_invoice_count", "Paid invoices", "number"],
    ["last_invoice_date", "Last invoice date", "date"],
    ["last_invoice_amount", "Last invoice amount", "money"],
    ["last_invoice_status", "Last invoice status", "text"],
    ["card_on_file", "Card on file", "yesno"],
    ["signup_date", "Signed up", "date"],
    ["trial_end", "Trial end", "date"],
    ["trial_inactive", "Not using the trial", "yesno"],
    ["renewal_date", "Renewal date", "date"],
    ["cancels_at_period_end", "Cancels at the end of the period", "yesno"],
    ["canceled_on", "Cancelled on", "date"],
    ["grace_until", "Grace period until", "date"],
    ["account_active", "Account is on", "yesno"],
    ["onboarding_completed", "Setup finished", "yesno"],
    ["user_count", "Users", "number"],
    ["seat_limit", "User limit", "number"],
    ["store_count", "Stores", "number"],
    ["store_limit", "Store limit", "number"],
  ] as [string, string, QueryKind][]
).map(([key, label, kind]) => ({ key: `g:${key}`, label, kind, loose: key === "active_modules", derived: true }));

// The same about one person, kept in the contact's properties.
const PERSON_FACTS: QueryField[] = (
  [
    ["last_login", "Person's last login", "date"],
    ["logins_30d", "Person's logins in 30 days", "number"],
    ["active_days_30d", "Person's active days in 30 days", "number"],
    ["role", "Role in GetRepair", "text"],
  ] as [string, string, QueryKind][]
).map(([key, label, kind]) => ({ key: `p:getrepair_${key}`, label, kind, derived: true }));

/** Whether a field comes from the GetRepair app. */
export const isFact = (key: string) => /^(company:)?g:|^p:getrepair_/.test(key);

/** Every field of a source: the built-in ones, under this workspace's names, and its own. */
export function queryFields(source: Source, rows: CrmField[]): QueryField[] {
  const entity = source === "lead" ? "contact" : source;
  if (entity === "activity") return [...FIELDS.activity, ...OF_COMPANY];
  const known = allFields(entity as FieldEntity, rows);
  const own = (of: FieldEntity, prefix = "", before = ""): QueryField[] =>
    allFields(of, rows).filter((f) => f.id).map((f) => ({
      key: `${prefix}p:${f.prop}`,
      label: before ? `${before} ${f.label}` : f.label,
      kind: OWN_KIND[f.type as "text"] ?? "text",
      options: f.options,
      loose: ["area", "url", "email", "tel"].includes(f.type),
      derived: !!prefix,
    }));
  const mine = own(entity as FieldEntity);
  return [
    ...FIELDS[entity].map((f) => {
      const named = known.find((k) => k.renamed && (k.prop ? `p:${k.prop}` : k.key.replace(/^(owner|stage)$/, "$1_id")) === f.key);
      return named ? { ...f, label: named.label } : f;
    }),
    ...mine,
    ...(entity === "contact" ? PERSON_FACTS.filter((f) => !mine.some((m) => m.key === f.key)) : []),
    ...(entity === "company"
      ? FACTS
      : [...OF_COMPANY, ...own("company", "company:", "Company"), ...FACTS.map((f) => ({ ...f, key: `company:${f.key}` }))]),
  ];
}

const NUMBER = ["number", "money", "days", "hours"];
export const isNumber = (kind: QueryKind) => NUMBER.includes(kind);

export const OP: Record<Op, string> = {
  is: "is", is_not: "is not", contains: "contains", not_contains: "doesn't contain", starts: "starts with",
  filled: "has a value", empty: "is empty", more: "is more than", less: "is less than",
  before: "is before", after: "is after", last_days: "was in the last … days",
  next_days: "is in the next … days", older_days: "is more than … days ago",
};
export function opsFor(kind: QueryKind): Op[] {
  if (isNumber(kind)) return ["more", "less", "is", "filled", "empty"];
  if (kind === "date") return ["last_days", "next_days", "older_days", "before", "after", "filled", "empty"];
  if (kind === "text") return ["is", "is_not", "contains", "not_contains", "starts", "filled", "empty"];
  return ["is", "is_not", "filled", "empty"];
}
export const needsValue = (op: Op) => op !== "filled" && op !== "empty";

// ---- Workflows ----

export type Trigger =
  | { type: "added" }
  /** Any of these fields; none: any field. */
  | { type: "changed"; fields: string[] }
  | { type: "quiet"; days: number }
  | { type: "stage"; days: number }
  /** Days below 0 are before the date. */
  | { type: "date"; field: string; days: number };

/** "owner", "admins", "team", "" for nobody, or a member's id. */
type Who = string;
export type Step =
  | { type: "assign"; how: "turns" | "least" | "company"; people: string[]; only_empty?: boolean; in_hours?: boolean }
  | { type: "set"; field: string; value: string | number | boolean | null }
  | { type: "followup"; title: string; text?: string; who: Who; days: number }
  | { type: "task"; project_id: string; title: string; text?: string; who: Who; days?: number; priority?: string }
  | { type: "deal"; stage_id: string; title: string; amount?: string }
  | { type: "note"; text: string }
  | { type: "tell"; who: Who; text: string }
  | { type: "wait"; days: number; hours: number }
  | { type: "check"; conditions: Conditions };

export const STEP: Record<Step["type"], string> = {
  assign: "Give it an owner",
  followup: "Add a follow-up",
  task: "Create a task in a project",
  tell: "Tell someone",
  set: "Change a field",
  deal: "Create a deal",
  note: "Add a note",
  wait: "Wait",
  check: "Only go on if…",
};

/** Fields a workflow can set. */
export function settable(entity: FieldEntity, rows: CrmField[]): QueryField[] {
  const plain = {
    deal: ["stage_id", "amount", "close_date", "lost_reason", "description"],
    contact: ["lifecycle", "job_title", "description"],
    company: ["lifecycle", "industry", "city", "state", "zip", "country", "description", "p:payments"],
  }[entity];
  // Rules would put back what a workflow makes of their field.
  const ruled = allFields(entity, rows).filter((f) => f.rules).map((f) => `p:${f.prop}`);
  return queryFields(entity, rows).filter((f) => plain.includes(f.key) || (f.key.startsWith("p:") && !f.derived && !ruled.includes(f.key)));
}

/** Words that can be used in texts, as {{name}}. */
export const PLACEHOLDERS: Record<FieldEntity, string[]> = {
  contact: ["name", "first_name", "email", "phone", "company", "owner"],
  company: ["name", "domain", "phone", "city", "state", "owner"],
  deal: ["name", "amount", "stage", "company", "contact", "owner"],
};

// ---- Reports ----

export const RANGE = {
  today: "Today",
  last_7: "Last 7 days",
  last_30: "Last 30 days",
  last_90: "Last 90 days",
  last_365: "Last 365 days",
  this_week: "This week",
  this_month: "This month",
  last_month: "Last month",
  this_quarter: "This quarter",
  last_quarter: "Last quarter",
  this_year: "This year",
  last_year: "Last year",
} as const;
export type Range = keyof typeof RANGE;
export type By = "day" | "week" | "month" | "quarter" | "year";
export const BY: Record<By, string> = { day: "Day", week: "Week", month: "Month", quarter: "Quarter", year: "Year" };
export type Measure = { how: "count" | "sum" | "avg" | "median" | "min" | "max" | "win_rate"; field?: string };
export const HOW: Record<Measure["how"], string> = {
  count: "Number of", sum: "Total", avg: "Average", median: "Median", min: "Lowest", max: "Highest", win_rate: "Win rate",
};
export type Grouping = { field: string; by?: By };
export type Chart = "auto" | "bar" | "line" | "pie" | "table" | "number";
export type ReportDef = {
  source: Source;
  measure: Measure;
  group?: Grouping | null;
  split?: Grouping | null;
  conditions?: Conditions;
  /** No range: all of them. */
  period?: { field: string; range?: Range | null } | null;
  chart?: Chart;
};

const dayOf = (y: number, m: number, d = 1) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);

/** The first and last day of a period, and of the one before it. */
export function rangeDays(range: Range, today: string): { from: string; to: string; before: { from: string; to: string }; months: number } {
  const [y, m0] = [Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1];
  const make = (from: string, to: string, prev: string, months = 0) => ({ from, to, before: { from: prev, to: addDays(from, -1) }, months });
  const rolling = (n: number) => make(addDays(today, 1 - n), today, addDays(today, 1 - 2 * n));
  const q = Math.floor(m0 / 3) * 3;
  switch (range) {
    case "today": return rolling(1);
    case "last_7": return rolling(7);
    case "last_30": return rolling(30);
    case "last_90": return rolling(90);
    case "last_365": return rolling(365);
    case "this_week": {
      const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
      return make(monday, addDays(monday, 6), addDays(monday, -7));
    }
    case "this_month": return make(dayOf(y, m0), dayOf(y, m0 + 1, 0), dayOf(y, m0 - 1), 1);
    case "last_month": return make(dayOf(y, m0 - 1), dayOf(y, m0, 0), dayOf(y, m0 - 2), 1);
    case "this_quarter": return make(dayOf(y, q), dayOf(y, q + 3, 0), dayOf(y, q - 3), 3);
    case "last_quarter": return make(dayOf(y, q - 3), dayOf(y, q, 0), dayOf(y, q - 6), 3);
    case "this_year": return make(dayOf(y, 0), dayOf(y, 12, 0), dayOf(y - 1, 0), 12);
    case "last_year": return make(dayOf(y - 1, 0), dayOf(y, 0, 0), dayOf(y - 2, 0), 12);
  }
}

/** The first day of the next day, week, month… */
export function nextBucket(day: string, by: By): string {
  const [y, m] = [Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1];
  if (by === "day") return addDays(day, 1);
  if (by === "week") return addDays(day, 7);
  return dayOf(y, m + { month: 1, quarter: 3, year: 12 }[by]);
}
/** The day, week, month… a day is in, by its first day. Weeks start on Monday. */
export function bucketOf(day: string, by: By): string {
  const [y, m] = [Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1];
  if (by === "day") return day;
  if (by === "week") return addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
  return by === "month" ? dayOf(y, m) : by === "quarter" ? dayOf(y, Math.floor(m / 3) * 3) : dayOf(y, 0);
}
export function bucketName(day: string, by: By): string {
  const f = (o: Intl.DateTimeFormatOptions) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...o });
  if (by === "year") return day.slice(0, 4);
  if (by === "quarter") return `Q${Math.floor((Number(day.slice(5, 7)) - 1) / 3) + 1} ${day.slice(0, 4)}`;
  if (by === "month") return f({ month: "short", year: "numeric" });
  return by === "week" ? `Week of ${f({ month: "short", day: "numeric", year: "numeric" })}` : f({ month: "short", day: "numeric", year: "numeric" });
}

/** The field a period filters on by default. */
export const DATE_OF: Record<Source, string> = {
  deal: "created_at", lead: "created_at", contact: "created_at", company: "created_at", activity: "happened_at",
};

export type Unit = "number" | "money" | "percent" | "days" | "hours";
export function unitOf(def: ReportDef, fields: QueryField[]): Unit {
  if (def.measure.how === "count") return "number";
  if (def.measure.how === "win_rate") return "percent";
  const kind = fields.find((f) => f.key === def.measure.field)?.kind;
  return kind === "money" || kind === "days" || kind === "hours" ? kind : "number";
}

export function describe(def: ReportDef, fields: QueryField[]): string {
  const name = (key?: string) => fields.find((f) => f.key === key)?.label ?? "a deleted field";
  const { how, field } = def.measure;
  const what =
    how === "count" ? `Number of ${SOURCE[def.source].toLowerCase()}`
    : how === "win_rate" ? "Win rate"
    : `${HOW[how]} of ${name(field).toLowerCase()}`;
  const group = (g: Grouping) => (g.by ? BY[g.by] : name(g.field)).toLowerCase();
  return [
    what,
    def.group && ` by ${group(def.group)}`,
    def.split && ` and ${group(def.split)}`,
    def.period?.range && `, ${RANGE[def.period.range].toLowerCase()}`,
  ].filter(Boolean).join("");
}

const open: Conditions = { match: "all", rules: [{ field: "stage_kind", op: "is", value: "open" }] };
const won: Conditions = { match: "all", rules: [{ field: "stage_kind", op: "is", value: "won" }] };
const count = { how: "count" } as const;
const added = (range: Range) => ({ field: "created_at", range });

/** Ready-made reports. */
export const READY: { key: string; name: string; width: number; def: ReportDef }[] = [
  { key: "won_amount", name: "Won this month", width: 1, def: { source: "deal", measure: { how: "sum", field: "amount" }, conditions: won, period: { field: "closed_at", range: "this_month" }, chart: "number" } },
  { key: "win_rate", name: "Win rate", width: 1, def: { source: "deal", measure: { how: "win_rate" }, period: { field: "closed_at", range: "last_90" }, chart: "number" } },
  { key: "pipeline", name: "Open pipeline", width: 1, def: { source: "deal", measure: { how: "sum", field: "amount" }, conditions: open, chart: "number" } },
  { key: "new_leads", name: "New leads", width: 1, def: { source: "lead", measure: count, period: added("last_30"), chart: "number" } },
  { key: "by_stage", name: "Open deals by stage", width: 2, def: { source: "deal", measure: count, group: { field: "stage_id" }, conditions: open } },
  { key: "won_by_month", name: "Won by month", width: 2, def: { source: "deal", measure: { how: "sum", field: "amount" }, group: { field: "closed_at", by: "month" }, conditions: won, period: { field: "closed_at", range: "last_365" } } },
  { key: "leads_by_week", name: "New leads by week", width: 2, def: { source: "lead", measure: count, group: { field: "created_at", by: "week" }, period: added("last_90") } },
  { key: "activity", name: "Activities by person", width: 2, def: { source: "activity", measure: count, group: { field: "person" }, split: { field: "type" }, period: { field: "happened_at", range: "last_30" } } },
  { key: "win_by_person", name: "Win rate by person", width: 2, def: { source: "deal", measure: { how: "win_rate" }, group: { field: "owner_id" }, period: { field: "closed_at", range: "last_90" } } },
  { key: "lost_why", name: "Why deals are lost", width: 2, def: { source: "deal", measure: count, group: { field: "lost_reason" }, conditions: { match: "all", rules: [{ field: "stage_kind", op: "is", value: "lost" }] }, period: { field: "closed_at", range: "last_365" } } },
  { key: "forecast", name: "Forecast by closing month", width: 2, def: { source: "deal", measure: { how: "sum", field: "weighted" }, group: { field: "close_date", by: "month" }, conditions: { match: "all", rules: [...open.rules, { field: "close_date", op: "filled" }] } } },
  { key: "stuck", name: "Average days in stage", width: 2, def: { source: "deal", measure: { how: "avg", field: "days_in_stage" }, group: { field: "stage_id" }, conditions: open } },
  { key: "response", name: "Hours until first contact", width: 2, def: { source: "lead", measure: { how: "median", field: "response_hours" }, group: { field: "owner_id" }, period: added("last_30") } },
  { key: "cycle", name: "Days to win a deal", width: 2, def: { source: "deal", measure: { how: "avg", field: "days_to_close" }, group: { field: "closed_at", by: "month" }, conditions: won, period: { field: "closed_at", range: "last_365" } } },
  { key: "customers_state", name: "Customers by state", width: 2, def: { source: "company", measure: count, group: { field: "state" }, conditions: { match: "all", rules: [{ field: "lifecycle", op: "is", value: "customer" }] } } },
  { key: "followups", name: "Late follow-ups by person", width: 2, def: { source: "activity", measure: count, group: { field: "person" }, conditions: { match: "all", rules: [{ field: "state", op: "is", value: "late" }] } } },
];

const me = (def: ReportDef): ReportDef => ({
  ...def,
  conditions: { match: "all", rules: [...(def.conditions?.rules ?? []), { field: def.source === "activity" ? "person" : "owner_id", op: "is", value: "me" }] },
});
const pick = (...keys: string[]) => keys.map((k) => READY.find((r) => r.key === k)!);
/** Ready-made dashboards. "me" in a report is whoever looks at it. */
export const READY_DASHBOARDS = {
  team: { name: "Team dashboard", items: pick("won_amount", "win_rate", "pipeline", "new_leads", "by_stage", "won_by_month", "activity", "win_by_person", "leads_by_week", "lost_why") },
  mine: {
    name: "My dashboard",
    items: [
      ...pick("won_amount", "win_rate", "pipeline", "new_leads", "by_stage", "won_by_month"),
      { key: "my_activity", name: "My activities by week", width: 2, def: { source: "activity", measure: count, group: { field: "happened_at", by: "week" }, period: { field: "happened_at", range: "last_90" } } as ReportDef },
      { key: "my_followups", name: "My follow-ups", width: 2, def: { source: "activity", measure: count, group: { field: "state" }, conditions: { match: "all", rules: [{ field: "type", op: "is", value: "task" }] } } as ReportDef },
    ].map((r) => ({ ...r, name: r.name.startsWith("My") ? r.name : `My ${r.name[0].toLowerCase()}${r.name.slice(1)}`, def: me(r.def) })),
  },
};

// ---- Performance ----

export const TARGET = {
  won_amount: "Amount won",
  won: "Deals won",
  new_leads: "New leads",
  calls: "Calls",
  emails: "Emails",
  meetings: "Meetings",
} as const;
export type TargetMetric = keyof typeof TARGET;
export const TARGET_METRICS = Object.keys(TARGET) as TargetMetric[];
