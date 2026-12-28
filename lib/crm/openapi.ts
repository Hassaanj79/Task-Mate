import type { z } from "zod";
import { performanceInput, reportDef } from "@/lib/crm/build-schemas";
import * as schema from "@/lib/crm/schemas";

// The CRM's part of the OpenAPI document. Keep in step with lib/crm/routes.ts.

const object = (properties: Record<string, unknown>) => ({ type: "object", properties });
const list = (items: object) => ({ type: "array", items });
const nullable = (s: object) => ({ anyOf: [s, { type: "null" }] });
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const string = { type: "string" };
const text = nullable(string);
const number = { type: "number" };
const count = { type: "integer" };
const uuid = { type: "string", format: "uuid" };
const time = { type: "string", format: "date-time" };
const day = nullable({ type: "string", format: "date" });
const fields = { type: "object", additionalProperties: true };
const link = nullable(object({ id: uuid, name: string }));
const lifecycle = { enum: ["lead", "trialing", "customer", "former", "other"] };
const kind = { enum: ["open", "won", "lost"] };

const common = { owner: nullable(ref("Person")), hubspot_id: text, created_at: time, updated_at: time };

export const crmSchemas = {
  CrmCompany: object({
    id: uuid,
    name: string,
    ...Object.fromEntries(
      ["domain", "phone", "address", "city", "state", "zip", "country", "industry", "description"].map(
        (f) => [f, text],
      ),
    ),
    lifecycle,
    properties: fields,
    getrepair: nullable(fields),
    getrepair_org_id: text,
    ...common,
    url: string,
  }),
  CrmContact: object({
    id: uuid,
    name: string,
    ...Object.fromEntries(
      ["first_name", "last_name", "email", "phone", "job_title", "description"].map((f) => [f, text]),
    ),
    lifecycle,
    company: link,
    properties: fields,
    ...common,
    url: string,
  }),
  CrmInvoice: object({
    id: string,
    company_id: uuid,
    number: text,
    date: { type: "string", format: "date" },
    due_date: day,
    paid_date: day,
    amount: number,
    currency: string,
    status: string,
    description: text,
    url: text,
    updated_at: time,
  }),
  CrmStage: object({ id: uuid, name: string, kind, probability: count }),
  CrmPipeline: object({ id: uuid, name: string, stages: list(ref("CrmStage")) }),
  CrmProduct: object({ id: uuid, name: string, price: number, billing: { enum: ["once", "month", "year"] } }),
  CrmDeal: object({
    id: uuid,
    name: string,
    pipeline: object({ id: uuid, name: string }),
    stage: ref("CrmStage"),
    amount: nullable(number),
    close_date: day,
    description: text,
    lost_reason: text,
    products: {
      ...nullable(list(object({ product_id: uuid, name: string, billing: { enum: ["once", "month", "year"] }, quantity: count, price: number }))),
      description: "Only when you get, add or change one deal, not in the list of deals.",
    },
    company: link,
    contact: link,
    properties: fields,
    stage_entered_at: time,
    closed_at: nullable(time),
    ...common,
    url: string,
  }),
  CrmActivity: object({
    id: uuid,
    type: { enum: ["note", "call", "email", "meeting", "task"] },
    subject: text,
    body: text,
    happened_at: time,
    due_date: day,
    done: { type: "boolean" },
    done_at: nullable(time),
    company: link,
    contact: link,
    deal: link,
    author: nullable(ref("Person")),
    ...common,
  }),
  CrmChange: object({
    id: count,
    entity: { enum: ["company", "contact", "deal", "activity", "pipeline", "stage"] },
    record_id: uuid,
    label: text,
    action: { enum: ["created", "updated", "deleted"] },
    changes: { ...fields, description: 'Field name to [before, after], e.g. {"phone": [null, "555"]}.' },
    actor: nullable(ref("Person")),
    via: { enum: ["app", "api", "mcp", "system"] },
    api_key: text,
    created_at: time,
  }),
  CrmField: object({
    entity: { type: "string", enum: ["company", "contact", "deal"] },
    name: string,
    in_properties: { type: "boolean", description: "Set it through the record's `properties`, under this name." },
    label: string,
    type: string,
    options: list(string),
    required: { type: "boolean" },
    hidden: { type: "boolean" },
    applies_to: { type: "string", enum: ["all", "leads", "others"] },
    section: text,
  }),
  CrmOverview: object({
    pipelines: list(
      object({
        id: uuid,
        name: string,
        open_deals: count,
        open_amount: number,
        weighted_amount: number,
        won_deals: count,
        won_amount: number,
        lost_deals: count,
        win_rate: nullable(count),
        stages: list({ allOf: [ref("CrmStage"), object({ deals: count, amount: number })] }),
      }),
    ),
  }),
};

type Tools = {
  op: (
    operationId: string,
    summary: string,
    result: object,
    extra?: Record<string, unknown>,
    status?: string,
  ) => object;
  jsonBody: (s: z.ZodType) => object;
  queryParams: (s: z.ZodObject) => object[];
};

export function crmPaths({ op, jsonBody, queryParams }: Tools) {
  const idParam = { parameters: [{ name: "id", in: "path", required: true, schema: uuid }] };
  const page = (name: string) =>
    object({ data: list(ref(name)), total: count, next_offset: nullable(count) });

  const resource = (
    path: string,
    [one, many]: [string, string],
    input: { list: z.ZodObject; create: z.ZodType; change: z.ZodType },
  ) => {
    const lower = one.toLowerCase();
    const a = `${/^[aeiou]/.test(lower) ? "an" : "a"} ${lower}`;
    return {
      [`/crm/${path}`]: {
        get: op(`listCrm${many}`, `Find ${many.toLowerCase()}`, page(`Crm${one}`), {
          parameters: queryParams(input.list),
        }),
        post: op(
          `createCrm${one}`,
          `Add ${a}`,
          ref(`Crm${one}`),
          { requestBody: jsonBody(input.create) },
          "201",
        ),
      },
      [`/crm/${path}/{id}`]: {
        ...idParam,
        get: op(`getCrm${one}`, `One ${lower}`, ref(`Crm${one}`)),
        patch: op(`updateCrm${one}`, `Change ${a}. Only the fields sent change`, ref(`Crm${one}`), {
          requestBody: jsonBody(input.change),
        }),
        delete: op(
          `deleteCrm${one}`,
          `Delete ${a} for good`,
          object({ id: uuid, deleted: { type: "boolean" } }),
        ),
      },
    };
  };

  return {
    ...resource("companies", ["Company", "Companies"], {
      list: schema.listCompaniesInput,
      create: schema.companyInput,
      change: schema.companyPatch,
    }),
    ...resource("contacts", ["Contact", "Contacts"], {
      list: schema.listContactsInput,
      create: schema.contactInput,
      change: schema.contactPatch,
    }),
    ...resource("deals", ["Deal", "Deals"], {
      list: schema.listDealsInput,
      create: schema.dealInput,
      change: schema.dealPatch,
    }),
    ...resource("activities", ["Activity", "Activities"], {
      list: schema.listActivitiesInput,
      create: schema.activityInput,
      change: schema.activityPatch,
    }),
    "/crm/customers": {
      post: op(
        "saveCrmCustomer",
        "Say which plan a customer has and how it stands. Finds or makes the contact and company; safe to send again",
        object({ contact: ref("CrmContact"), company: ref("CrmCompany") }),
        { requestBody: jsonBody(schema.customerInput) },
        "201",
      ),
    },
    "/crm/invoices": {
      get: op("listCrmInvoices", "Find invoices, newest first", page("CrmInvoice"), { parameters: queryParams(schema.listInvoicesInput) }),
      post: op(
        "saveCrmInvoices",
        "Send a customer's invoices. Adds them, or updates those sent before",
        object({ company: object({ id: uuid, name: string }), saved: count }),
        { requestBody: jsonBody(schema.invoicesInput) },
        "201",
      ),
    },
    "/crm/products": {
      get: op("listCrmProducts", "What the workspace sells", object({ data: list(ref("CrmProduct")) })),
    },
    "/crm/pipelines": {
      get: op("listCrmPipelines", "Pipelines with their stages", object({ data: list(ref("CrmPipeline")) })),
      post: op(
        "createCrmPipeline",
        "Add a pipeline",
        ref("CrmPipeline"),
        { requestBody: jsonBody(schema.pipelineInput) },
        "201",
      ),
    },
    "/crm/links": {
      post: op(
        "linkTaskToCrm",
        "Link a task to a company, contact or deal. A record's tasks: GET /tasks?company_id=…",
        object({ task_id: uuid, crm: list(ref("LinkedRecord")) }),
        { requestBody: jsonBody(schema.linkTaskInput) },
        "201",
      ),
    },
    "/crm/links/{id}": {
      ...idParam,
      delete: op("unlinkFromCrm", "Remove a link; the task and the record stay", object({ id: uuid, deleted: { type: "boolean" } })),
    },
    "/crm/fields": {
      get: op("listCrmFields", "Fields of companies, contacts and deals", object({ data: list(ref("CrmField")) })),
    },
    "/crm/workflows": {
      get: op("listCrmWorkflows", "Workflows and how many times they ran", object({ data: list(fields) })),
    },
    "/crm/performance": {
      get: op("getCrmPerformance", "Each person's work and results in a period, with targets", fields, {
        parameters: queryParams(performanceInput),
      }),
    },
    "/crm/reports": {
      get: op("listCrmReports", "Saved reports", object({ data: list(fields) })),
      post: op("runCrmReport", "Work out a report without saving it", fields, { requestBody: jsonBody(reportDef) }, "201"),
    },
    "/crm/reports/{id}": {
      get: op("getCrmReport", "A saved report with its numbers", fields, {
        parameters: [{ name: "id", in: "path", required: true, schema: uuid }],
      }),
    },
    "/crm/overview": {
      get: op("getCrmOverview", "Deals, money and win rate per pipeline and stage", ref("CrmOverview")),
    },
    "/crm/changes": {
      get: op("listCrmChanges", "Change log, latest first", page("CrmChange"), {
        parameters: queryParams(schema.listChangesInput),
      }),
    },
  };
}
