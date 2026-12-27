import { openApiDocument } from "@/lib/api/openapi";

// The OpenAPI document as people read it, for the page at /developers. It's
// made from the document, so what the page says is what the API checks.

type Schema = {
  type?: string;
  format?: string;
  description?: string;
  enum?: unknown[];
  anyOf?: Schema[];
  allOf?: Schema[];
  items?: Schema;
  properties?: Record<string, Schema>;
  additionalProperties?: boolean | Schema;
  required?: string[];
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  maxItems?: number;
  default?: unknown;
  $ref?: string;
};
type Operation = {
  operationId: string;
  summary: string;
  parameters?: { name: string; required?: boolean; description?: string; schema: Schema }[];
  requestBody?: { content: { "application/json": { schema: Schema } } };
  responses: Record<string, { content: { "application/json": { schema: Schema } } }>;
};

export type Field = { name: string; type: string; required: boolean; text: string };
export type Endpoint = { id: string; method: string; path: string; summary: string; params: Field[]; body: Field[]; status: string; answer: string };
export type Group = { id: string; title: string; endpoints: Endpoint[] };

const GROUPS: [title: string, test: RegExp][] = [
  ["Your key and workspace", /^\/(me|members|labels)$/],
  ["Projects", /^\/projects/],
  ["Tasks", /^\/(tasks|templates)/],
  ["Goals, sprints and time", /^\/(goals|goal-targets|sprints|report$)/],
  ["CRM: customers", /^\/crm\/customers/],
  ["CRM: invoices", /^\/crm\/invoices/],
  ["CRM: companies", /^\/crm\/companies/],
  ["CRM: contacts", /^\/crm\/contacts/],
  ["CRM: deals and pipelines", /^\/crm\/(deals|pipelines)/],
  ["CRM: activities and links", /^\/crm\/(activities|links)/],
  ["CRM: reports and settings", /^\/crm\//],
  ["Other", /./],
];
const ORDER = ["get", "post", "patch", "delete"];
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const canBeNull = (s: Schema) => !!s.anyOf?.some((x) => x.type === "null");
/** Without the "or null" around it. */
const core = (s: Schema): Schema => {
  const rest = s.anyOf?.filter((x) => x.type !== "null");
  return rest?.length === 1 ? rest[0] : s;
};

function typeOf(schema: Schema): string {
  const s = core(schema);
  if (s.enum) return "one of";
  if (s.anyOf) return [...new Set(s.anyOf.filter((x) => x.type !== "null").map(typeOf))].join(" or ");
  if (s.type === "array") return `list of ${s.items ? typeOf(s.items) : "values"}`;
  if (s.type === "string") return { uuid: "id", email: "email address", date: "date", "date-time": "date and time" }[s.format ?? ""] ?? "text";
  if (s.type === "integer") return "whole number";
  if (s.type === "boolean") return "true or false";
  return s.type ?? "object";
}

function field(name: string, schema: Schema, required: boolean, description?: string): Field {
  const s = core(schema);
  const said = description ?? schema.description ?? s.description ?? "";
  const facts = [
    said && (/[.!?…]$/.test(said) ? said : `${said}.`),
    s.enum && !s.enum.every((x) => said.includes(String(x))) && `${s.enum.map(String).join(", ")}.`,
    s.maxLength && !s.enum && `Up to ${s.maxLength.toLocaleString("en-US")} characters.`,
    s.minimum !== undefined && s.maximum !== undefined && s.maximum < 1e9 && `From ${s.minimum} to ${s.maximum}.`,
    s.maxItems && `Up to ${s.maxItems}.`,
    schema.default !== undefined && `${JSON.stringify(schema.default)} if left out.`,
    canBeNull(schema) && !/null/.test(said) && "Can be null.",
  ];
  return { name, type: typeOf(schema), required, text: facts.filter(Boolean).join(" ") };
}

export function fieldsOf(schema: Schema): Field[] {
  const needed = new Set(schema.required);
  return Object.entries(schema.properties ?? {})
    .map(([name, s]) => ({ ...field(name, s, needed.has(name)), schema: s }))
    .sort((a, b) => Number(b.required) - Number(a.required))
    // What's in a list comes right below it.
    .flatMap(({ schema: s, ...f }) => [f, ...(s.items?.properties ? fieldsOf(s.items).map((x) => ({ ...x, name: `${f.name}[].${x.name}` })) : [])]);
}

const SAMPLE_ID = "3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b";
const NAMED: Record<string, unknown> = {
  email: "ann@example.com", first_name: "Ann", last_name: "Lee", phone: "+1 555 0100", domain: "example.com", slug: "workspace", total: 1,
  properties: {}, getrepair: { plan: "Pro", status: "active" }, url: "https://…", next_offset: null, color: "#3b82f6",
};
/** What an answer looks like, with made-up values. */
function sample(schema: Schema, known: Record<string, Schema>, name = "", depth = 0): unknown {
  if (name in NAMED) return NAMED[name];
  if (schema.$ref) return depth > 5 ? {} : sample(known[schema.$ref.split("/").at(-1)!] ?? {}, known, name, depth + 1);
  if (schema.allOf) return Object.assign({}, ...schema.allOf.map((s) => sample(s, known, name, depth)));
  if (schema.anyOf) return sample(core(schema).anyOf ? schema.anyOf[0] : core(schema), known, name, depth);
  if (schema.enum) return schema.enum[0];
  if (schema.type === "array") return depth > 5 ? [] : [sample(schema.items ?? {}, known, "", depth + 1)];
  if (schema.properties) return Object.fromEntries(Object.entries(schema.properties).map(([k, s]) => [k, sample(s, known, k, depth + 1)]));
  if (schema.type === "string") return { uuid: SAMPLE_ID, date: "2026-01-31", "date-time": "2026-01-31T09:00:00Z" }[schema.format ?? ""] ?? (name === "name" ? "Example" : "…");
  if (schema.type === "integer" || schema.type === "number") return 1;
  if (schema.type === "boolean") return true;
  return {};
}

export function apiReference(origin: string): Group[] {
  const doc = openApiDocument(origin);
  const known = doc.components.schemas as Record<string, Schema>;
  const groups = GROUPS.map(([title]): Group => ({ id: slug(title), title, endpoints: [] }));
  for (const [path, item] of Object.entries(doc.paths as unknown as Record<string, Record<string, Operation>>)) {
    const group = groups[GROUPS.findIndex(([, test]) => test.test(path))];
    for (const method of ORDER) {
      const op = item[method];
      if (!op) continue;
      const [status, ok] = Object.entries(op.responses)[0];
      const body = op.requestBody?.content["application/json"].schema;
      group.endpoints.push({
        id: slug(op.operationId.replace(/([A-Z])/g, " $1")),
        method: method.toUpperCase(),
        path,
        summary: op.summary,
        params: (op.parameters ?? []).map((p) => field(p.name, p.schema, !!p.required, p.description)),
        body: body ? fieldsOf(body) : [],
        status,
        answer: JSON.stringify(sample(ok.content["application/json"].schema, known), null, 2),
      });
    }
  }
  return groups.filter((g) => g.endpoints.length > 0);
}
