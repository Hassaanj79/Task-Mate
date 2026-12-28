import { z } from "zod";
import { id, pageInput } from "@/lib/api/schemas";
import { conditions } from "@/lib/crm/build-schemas";

// What can be sent to the CRM, by the app, the REST API and the MCP tools.
// The descriptions end up in the OpenAPI document and in what an AI model sees.

const noPattern = { pattern: undefined };
const day = z.iso.date().meta({ ...noPattern, description: "YYYY-MM-DD" });
const moment = z.iso
  .datetime({ offset: true })
  .meta({ ...noPattern, description: "e.g. 2026-01-31T09:00:00Z" });
const text = (max: number) => z.string().trim().max(max).nullable();
const scalar = z.union([z.string().max(10_000), z.number(), z.boolean(), z.null()]);

const owner = z
  .string()
  .min(1)
  .nullable()
  .describe('Who looks after it: member id, email address or "me". null for nobody.');
const properties = z
  .record(z.string().min(1).max(100), scalar)
  .describe("Any other fields, by name. Only the ones sent change; null removes one.");
const lifecycle = z
  .enum(["lead", "trialing", "customer", "former", "other"])
  .describe("lead, trialing (trying it out), customer, former (a past customer) or other.");
const hubspot_id = z.string().trim().min(1).max(100).nullable().describe("Record id in HubSpot.");
const created_at = moment.optional().describe("For history brought over from elsewhere.");
const description = text(10_000);
const link = id.nullable();

const companyFields = {
  name: z.string().trim().min(1).max(300),
  domain: text(255).describe("Website domain, e.g. example.com. Used to spot duplicates."),
  phone: text(60),
  address: text(500),
  city: text(120),
  state: text(120),
  zip: text(30),
  country: text(120),
  industry: text(120),
  description,
  lifecycle,
  owner,
  properties: properties.describe(
    "Any other fields, by name. Only the ones sent change; null removes one. `payments` is a number, in USD.",
  ),
  getrepair: z
    .record(z.string().min(1).max(100), scalar)
    .nullable()
    .describe("What the GetRepair app knows: plan, status, mrr, last_login… Replaces the whole set."),
  getrepair_org_id: z.string().trim().min(1).max(100).nullable(),
  hubspot_id,
};

const contactFields = {
  first_name: text(120),
  last_name: text(120),
  email: z.email().max(320).nullable().meta(noPattern).describe("Unique among contacts."),
  phone: text(60),
  job_title: text(200),
  description,
  lifecycle,
  company_id: link,
  owner,
  properties,
  hubspot_id,
};

const price = z.number().min(0).max(999_999_999).multipleOf(0.01);
const dealProduct = z.strictObject({
  product: z.string().min(1).max(200).describe("Name or id of a product, from the workspace's list."),
  quantity: z.number().int().min(1).max(99_999).default(1),
  price: price.optional().describe("In USD, each. Default: the price on the list."),
});
export type DealProductInput = z.infer<typeof dealProduct>;
export const productInput = z.strictObject({
  name: z.string().trim().min(1).max(200),
  price,
  billing: z.enum(["once", "month", "year"]),
});
export type ProductInput = z.infer<typeof productInput>;

const dealFields = {
  name: z.string().trim().min(1).max(300),
  pipeline: z.string().min(1).describe("Pipeline name or id. Default: the first one."),
  stage: z.string().min(1).describe("Stage name or id. Default: the pipeline's first. A won stage needs `stripe_url` in properties and at least one product."),
  amount: z.number().min(0).max(999_999_999_999).nullable(),
  close_date: day.nullable().describe("When it's expected to close (YYYY-MM-DD)."),
  description,
  lost_reason: text(1000).describe("Only for deals in a lost stage."),
  products: z.array(dealProduct).max(50).describe("What it sells; a deal needs at least one to be won. Replaces the whole list; the total becomes the amount, unless you send one."),
  company_id: link,
  contact_id: link,
  owner,
  properties: properties.describe(
    "Any other fields, by name. Only the ones sent change; null removes one. `stripe_url` is the Stripe link of the sale (https://…stripe.com/…), which a deal needs to be won.",
  ),
  hubspot_id,
};

const activityFields = {
  subject: text(500),
  body: text(100_000).describe("Plain text. @ and a member's full name tags them, e.g. @Ann Lee."),
  happened_at: moment.describe("When it happened or takes place. Default: now."),
  due_date: day.nullable().describe("For type task (a follow-up)."),
  done: z.boolean().describe("For type task."),
  company_id: link,
  contact_id: link,
  deal_id: link,
  owner,
  hubspot_id,
};

export const companyInput = z
  .strictObject(companyFields)
  .partial()
  .extend({ name: companyFields.name, created_at });
export const companyPatch = z.strictObject(companyFields).partial();
export const contactInput = z.strictObject(contactFields).partial().extend({ created_at });
export const contactPatch = z.strictObject(contactFields).partial();
export const dealInput = z
  .strictObject(dealFields)
  .partial()
  .extend({
    name: dealFields.name,
    created_at,
    closed_at: moment
      .optional()
      .describe("For history brought over: when it was won or lost. Default: now. Ignored for open deals."),
  });
export const dealPatch = z.strictObject(dealFields).partial();
export const activityInput = z
  .strictObject(activityFields)
  .partial()
  .extend({
    type: z
      .enum(["note", "call", "email", "meeting", "task"])
      .describe("What it is. task is a follow-up to do. email only logs one; nothing is sent."),
    created_at,
  });
export const activityPatch = z.strictObject(activityFields).partial();

/** One customer of the GetRepair app, sent whenever something about them changes. */
export const customerInput = z.strictObject({
  account_id: z.string().trim().min(1).max(100).describe("Id of their account in the GetRepair app. Finds the company, or adds it."),
  email: contactFields.email.unwrap().describe("The person's email address. Finds the contact, or adds one."),
  name: z.string().trim().min(1).max(240).optional().describe("The person's full name. Fills an empty name, never replaces one."),
  phone: contactFields.phone.optional().describe("The person's phone number. Fills an empty one, never replaces one."),
  company: companyFields.name.optional().describe("Name of the business. Only used when the company is added."),
  company_phone: companyFields.phone.optional().describe("The business's phone number. This and the address fill empty fields in the company's details, and never replace what's there."),
  address: companyFields.address.optional().describe("Street and number."),
  city: companyFields.city.optional(),
  state: companyFields.state.optional(),
  zip: companyFields.zip.optional(),
  country: companyFields.country.optional(),
  industry: companyFields.industry.optional(),
  plan: z.string().trim().max(200).nullable().optional().describe("The plan they're on, e.g. Pro. null when they have none."),
  status: z.string().trim().max(200).nullable().optional().describe("How the account stands, e.g. active, trialing, past_due or cancelled. null when unknown."),
  details: z.record(z.string().min(1).max(100), scalar).optional().describe("Anything else to show, e.g. {\"mrr\": 99, \"trial_end\": \"2026-01-31\"}. Only what's sent changes; null removes."),
});
export type CustomerInput = z.infer<typeof customerInput>;

const invoice = z.strictObject({
  id: z.string().trim().min(1).max(200).describe("Your id of the invoice, as text. Sent again, the same invoice is updated."),
  date: day.describe("When it was made (YYYY-MM-DD)."),
  amount: z.number().min(-999_999_999).max(999_999_999).describe("The total, e.g. 79.99, not in cents."),
  status: z.string().trim().min(1).max(60).describe("e.g. paid, open, failed, void or refunded."),
  currency: z.string().trim().toUpperCase().length(3).regex(/^[A-Z]{3}$/).meta(noPattern).default("USD").describe("Three letters, e.g. USD."),
  number: z.string().trim().max(100).nullable().optional().describe("The number people see, e.g. INV-0042."),
  due_date: day.nullable().optional().describe("When it has to be paid (YYYY-MM-DD). An open one shows as overdue after it."),
  paid_date: day.nullable().optional().describe("When it was paid (YYYY-MM-DD)."),
  description: z.string().trim().max(1000).nullable().optional().describe("What it's for, e.g. Growth plan, January."),
  url: z.string().trim().max(2000).regex(/^https:\/\/\S+$/, "Must start with https://").meta(noPattern).nullable().optional().describe("Where to open it, starting with https://."),
});
export const invoicesInput = z.strictObject({
  account_id: customerInput.shape.account_id.describe("Id of their account in the GetRepair app, as sent with the customer."),
  invoices: z.array(invoice).min(1).max(100)
    .refine((all) => new Set(all.map((i) => i.id)).size === all.length, "The same invoice id is in it twice")
    .describe("Send each invoice whole: what's left out is emptied."),
});
export type InvoicesInput = z.infer<typeof invoicesInput>;
export const listInvoicesInput = z.strictObject({
  company_id: id.optional().describe("Of one company in the CRM."),
  account_id: z.string().trim().min(1).max(100).optional().describe("Of one account in the GetRepair app."),
  ...pageInput.shape,
});
export type ListInvoices = z.infer<typeof listInvoicesInput>;

export const linkTaskInput = z
  .strictObject({
    task_id: id,
    company_id: id.optional(),
    contact_id: id.optional().describe("Also links the contact's company."),
    deal_id: id.optional().describe("Also links the deal's company and contact."),
  });

const stage = z.strictObject({
  name: z.string().trim().min(1).max(80),
  kind: z.enum(["open", "won", "lost"]).default("open"),
  probability: z.number().int().min(0).max(100).default(0).describe("Chance of winning, in percent."),
});
export const pipelineInput = z.strictObject({
  name: z.string().trim().min(1).max(80),
  stages: z.array(stage).min(1).max(30),
});
/** Stages without an id are new; the ones left out are deleted. */
export const pipelineEdit = pipelineInput.extend({
  stages: z.array(stage.extend({ id: id.optional() })).min(1).max(30),
});

const label = z.string().trim().min(1).max(80);
const choices = z
  .array(z.string().trim().min(1).max(100))
  .max(200)
  .transform((all) => [...new Set(all)]);
const fieldRules = z.strictObject({
  only: conditions,
  set: z.array(z.strictObject({ value: z.string().min(1, "choose a value for each rule").max(100), conditions })).min(1, "add at least one rule").max(20),
  otherwise: z.string().max(100).nullable(),
});
const fieldChoices = {
  label,
  options: choices.optional(),
  required: z.boolean().optional(),
  hidden: z.boolean().optional(),
  applies_to: z.enum(["all", "leads", "others"]).optional(),
  /** The card it's in on the record's page; null for the details. */
  section: z.string().trim().min(1).max(60).nullable().optional(),
  /** What fills it in by itself; null: people do. */
  rules: fieldRules.nullable().optional(),
};
const entity = z.enum(["company", "contact", "deal"]);
export const fieldInput = z.strictObject({
  entity,
  ...fieldChoices,
  type: z.enum(["text", "area", "number", "money", "date", "select", "yesno", "url", "email", "tel"]),
  /** An existing property to make a field of. Default: made from the label. */
  key: z.string().min(1).max(100).optional(),
});
/** `label` null gives a built-in field its own name back. */
export const fieldPatch = z.strictObject({ ...fieldChoices, label: label.nullable() }).partial();
export type FieldInput = z.infer<typeof fieldInput>;
export type FieldPatch = z.infer<typeof fieldPatch>;

const flag = z.boolean().or(z.stringbool());
const paging = {
  updated_since: moment.optional().describe("Changed at or after this time, e.g. 2026-01-31T09:00:00Z."),
  created_from: day.optional().describe("Added on or after this day (YYYY-MM-DD)."),
  ...pageInput.shape,
};
const q = z.string().trim().min(1).max(200).optional();
const ownerFilter = z.string().min(1).optional().describe('Member id, email address, "me" or "none".');
const sort = (...extra: string[]) =>
  z
    .enum(["newest", "oldest", "updated", "name", ...extra])
    .optional()
    .describe("newest is the default.");

export const listCompaniesInput = z.strictObject({
  q: q.describe("Text in the name, domain, phone or city."),
  owner: ownerFilter,
  lifecycle: lifecycle.optional(),
  domain: z.string().min(1).optional().describe("Exactly this domain."),
  state: z.string().min(1).optional(),
  uses_getrepair: flag.optional().describe("Whether it has a GetRepair account."),
  getrepair_org_id: z.string().min(1).optional(),
  hubspot_id: z.string().min(1).optional(),
  sort: sort(),
  ...paging,
});
export const listContactsInput = z.strictObject({
  q: q.describe("Text in the name, email or phone."),
  owner: ownerFilter,
  lifecycle: lifecycle.optional(),
  company_id: id.optional(),
  email: z.string().min(1).optional().describe("Exactly this address."),
  hubspot_id: z.string().min(1).optional(),
  sort: sort(),
  ...paging,
});
export const listDealsInput = z.strictObject({
  q: q.describe("Text in the name."),
  owner: ownerFilter,
  pipeline: z.string().min(1).optional().describe("Pipeline name or id."),
  stage: z.string().min(1).optional().describe("Stage name or id."),
  status: z.enum(["open", "won", "lost"]).optional(),
  company_id: id.optional(),
  contact_id: id.optional(),
  hubspot_id: z.string().min(1).optional(),
  sort: sort("amount", "close_date", "stage"),
  ...paging,
});
export const listActivitiesInput = z.strictObject({
  type: activityInput.shape.type.optional(),
  owner: ownerFilter,
  done: flag.optional().describe("For follow-ups: finished or not."),
  due_to: day.optional().describe("Follow-ups due on or before this day (YYYY-MM-DD)."),
  company_id: id.optional(),
  contact_id: id.optional(),
  deal_id: id.optional(),
  hubspot_id: z.string().min(1).optional(),
  sort: z.enum(["newest", "due"]).optional().describe("newest (default) or due (soonest first)."),
  ...paging,
});
export const listChangesInput = z.strictObject({
  record_id: id.optional().describe("Only changes to this company, contact, deal or activity."),
  entity: z.enum(["company", "contact", "deal", "activity", "pipeline", "stage", "field", "route", "workflow", "home", "product"]).optional(),
  person: ownerFilter.describe("Who made the change: member id, email address or \"me\"."),
  ...pageInput.shape,
});

export type CompanyPatch = z.infer<typeof companyPatch>;
export type ContactPatch = z.infer<typeof contactPatch>;
export type DealPatch = z.infer<typeof dealPatch>;
export type ActivityPatch = z.infer<typeof activityPatch>;
export type CompanyInput = z.infer<typeof companyInput>;
export type ContactInput = z.infer<typeof contactInput>;
export type DealInput = z.infer<typeof dealInput>;
export type ActivityInput = z.infer<typeof activityInput>;
export type PipelineInput = z.infer<typeof pipelineInput>;
export type PipelineEdit = z.infer<typeof pipelineEdit>;
export type ListCompanies = z.infer<typeof listCompaniesInput>;
export type ListContacts = z.infer<typeof listContactsInput>;
export type ListDeals = z.infer<typeof listDealsInput>;
export type ListActivities = z.infer<typeof listActivitiesInput>;
export type ListChanges = z.infer<typeof listChangesInput>;
