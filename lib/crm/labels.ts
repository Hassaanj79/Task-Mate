import { productsText } from "@/lib/crm/deal-products";
import type { ActivityType, CrmChange, DealProduct, Lifecycle, StageKind } from "@/lib/crm/types";

// Words and formats shared by the CRM's screens.

export const LIFECYCLE: Record<Lifecycle, string> = {
  lead: "Lead",
  trialing: "Trialing",
  customer: "Customer",
  former: "Former customer",
  other: "Other",
};

export const ACTIVITY: Record<ActivityType, string> = {
  note: "Note",
  call: "Call",
  email: "Email",
  meeting: "Meeting",
  task: "Follow-up",
};

export const KIND: Record<StageKind, string> = { open: "Open", won: "Won", lost: "Lost" };

const whole = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});
const cents = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const money = (n: number) => (Number.isInteger(n) ? whole : cents).format(n);

export const phoneLink = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;

/** "getrepair_trial_end" → "Trial end", "job_title" → "Job title" */
export function fieldLabel(name: string): string {
  if (name === "lifecycle") return "Kind";
  const words = name.replace(/^getrepair_(?!org_id)/, "").replace(/_id$/, "").replace(/_/g, " ").trim();
  if (words === "mrr") return "Monthly revenue";
  return words ? words[0].toUpperCase() + words.slice(1) : name;
}

export function valueText(value: unknown): string {
  if (value === null || value === undefined || value === "") return "empty";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.join(", ") || "empty";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

const TIMESTAMP = /^\d{4}-\d\d-\d\dT\d\d:\d\d/;

/** A changed value as people know it from the screens. */
export function changedText(field: string, value: unknown): string {
  if (field === "products" && Array.isArray(value)) return productsText(value as DealProduct[]);
  if (typeof value === "string") {
    if (field === "lifecycle" && value in LIFECYCLE) return LIFECYCLE[value as Lifecycle];
    if (field === "type" && value in ACTIVITY) return ACTIVITY[value as ActivityType];
    if (TIMESTAMP.test(value))
      return `${new Date(value).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC`;
  }
  return valueText(value);
}

export const VIA: Record<CrmChange["via"], string> = {
  app: "",
  api: "through the API",
  mcp: "through an AI assistant (MCP)",
  system: "by the system",
  workflow: "Workflow",
  routing: "Lead routing",
};

export const ENTITY: Record<CrmChange["entity"], string> = {
  company: "company",
  contact: "contact",
  deal: "deal",
  activity: "activity",
  pipeline: "pipeline",
  stage: "stage",
  field: "field",
  route: "routing rule",
  workflow: "workflow",
  home: "home page",
  product: "product",
};

/** Rows per page in the lists. */
export const PAGE_SIZE = 50;

/** The records a new activity is about. */
export type About = { company_id?: string; contact_id?: string; deal_id?: string };

/** Something logged on a deal also shows on its contact and company. */
export function aboutRecord(
  kind: "company" | "contact" | "deal",
  record: { id: string; company?: { id: string } | null; contact?: { id: string } | null },
): About {
  return {
    ...(kind !== "company" && record.company && { company_id: record.company.id }),
    ...(kind === "deal" && record.contact && { contact_id: record.contact.id }),
    [`${kind}_id`]: record.id,
  };
}
