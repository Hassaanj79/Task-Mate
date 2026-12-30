import "server-only";
import { requireWrite, type ApiContext } from "@/lib/api/auth";
import { ApiError, fromDb, invalid, notFound } from "@/lib/api/errors";
import { listMembers, UUID } from "@/lib/api/service";
import { allFields, canRequire, storedKey, type Field } from "@/lib/crm/fields";
import { storePhone } from "@/lib/crm/account-view";
import { gapsIn, nextKind } from "@/lib/crm/standing";
import { dealProducts, productsOfDeal } from "@/lib/crm/products";
import { activityNews, recordNews } from "@/lib/crm/news";
import { dayToTimestamp } from "@/lib/dates";
import type {
  ActivityInput,
  ActivityPatch,
  CompanyInput,
  CompanyPatch,
  CustomerInput,
  ContactInput,
  ContactPatch,
  DealInput,
  DealPatch,
  FieldInput,
  FieldPatch,
  ListActivities,
  ListChanges,
  ListCompanies,
  ListContacts,
  ListDeals,
  PipelineEdit,
  PipelineInput,
} from "@/lib/crm/schemas";
import type {
  CrmActivity,
  CrmChange,
  CrmCompany,
  CrmContact,
  CrmDeal,
  CrmField,
  CrmPipeline,
  CrmStage,
  DealProduct,
  FieldEntity,
  Lifecycle,
  Properties,
  StageKind,
} from "@/lib/crm/types";

// Everything the CRM can do, for the app's pages and actions, the REST API and
// the MCP tools. Queries run under RLS as the signed-in person or the key's
// creator, limited to one workspace.

type DbError = { code?: string; message: string };

export function crmError(error: DbError): ApiError {
  const { code, message } = error;
  if (code === "23505") {
    if (message.includes("email")) return invalid("There is already a contact with this email address.");
    if (message.includes("hubspot")) return invalid("There is already a record with this hubspot_id.");
    if (message.includes("getrepair")) return invalid("Another company has this getrepair_org_id.");
    return invalid("That name is already taken.");
  }
  if (code === "42501" && message.includes("crm_fields"))
    return new ApiError(403, "forbidden", "Only admins can change fields.");
  if (code === "42501" && message.includes("crm_products"))
    return new ApiError(403, "forbidden", "Only admins can change products.");
  if (code === "23503") {
    if (message.includes("still referenced"))
      return invalid("It still has deals in it. Move them first.");
    return invalid("A linked company, contact, deal or owner doesn't exist in this workspace.");
  }
  if (code === "23514") {
    if (message.includes("crm_contacts_someone"))
      return invalid("A contact needs a name, an email address or a phone number.");
    if (message.includes("crm_activities")) return invalid("Write something first. Only follow-ups can be due or done.");
    return invalid("One of the values is too long or not allowed.");
  }
  return fromDb(error);
}

export function ok<T>({ data, error }: { data: T; error: DbError | null }): NonNullable<T> {
  if (error) throw crmError(error);
  return data as NonNullable<T>;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const isId = (s: string) => UUID.test(s);

// ---- People and the workspace, looked up once per request ----

type Member = Awaited<ReturnType<typeof listMembers>>["data"][number];
const memberCache = new WeakMap<ApiContext, Promise<Member[]>>();
export function members(ctx: ApiContext): Promise<Member[]> {
  let found = memberCache.get(ctx);
  if (!found) memberCache.set(ctx, (found = listMembers(ctx).then((r) => r.data)));
  return found;
}

export async function findPerson(ctx: ApiContext, value: string): Promise<string> {
  if (same(value, "me")) return ctx.userId;
  const person = (await members(ctx)).find((m) => same(m.id, value) || same(m.email, value));
  if (!person) throw invalid(`"${value}" is not a member of this workspace.`);
  return person.id;
}

const slugCache = new WeakMap<ApiContext, Promise<string>>();
function slug(ctx: ApiContext): Promise<string> {
  let found = slugCache.get(ctx);
  if (!found)
    slugCache.set(
      ctx,
      (found = (async () =>
        ok(await ctx.db.from("organizations").select("slug").eq("id", ctx.orgId).single()).slug)()),
    );
  return found;
}

/** Turns owner ids into people and adds a link to each record. */
async function shaper(ctx: ApiContext) {
  const [people, workspace] = await Promise.all([members(ctx), slug(ctx)]);
  const byId = new Map(people.map((m) => [m.id, { id: m.id, name: m.name, email: m.email }]));
  return {
    person: (personId: string | null) =>
      personId ? (byId.get(personId) ?? { id: personId, name: "Former member", email: "" }) : null,
    url: (section: string, recordId: string) => `${ctx.origin}/${workspace}/crm/${section}/${recordId}`,
  };
}
type Shaper = Awaited<ReturnType<typeof shaper>>;

// ---- Pipelines ----

export type Stage = Pick<CrmStage, "id" | "name" | "kind" | "probability">;
export type Pipeline = { id: string; name: string; stages: Stage[] };

export async function listPipelines(ctx: ApiContext): Promise<{ data: Pipeline[] }> {
  const rows = ok(
    await ctx.db
      .from("crm_pipelines")
      .select("id, name, crm_stages(id, name, kind, probability, position)")
      .eq("org_id", ctx.orgId)
      .order("position")
      .order("created_at")
      .order("position", { referencedTable: "crm_stages" }),
  ) as unknown as (Pick<CrmPipeline, "id" | "name"> & { crm_stages: CrmStage[] })[];
  return {
    data: rows.map((p) => ({
      id: p.id,
      name: p.name,
      stages: p.crm_stages.map(({ id, name, kind, probability }) => ({ id, name, kind, probability })),
    })),
  };
}

function findPipeline(pipelines: Pipeline[], value: string): Pipeline {
  const found = pipelines.find((p) => p.id === value.toLowerCase()) ?? pipelines.find((p) => same(p.name, value));
  if (!found)
    throw invalid(
      `There is no pipeline "${value}". There are: ${pipelines.map((p) => p.name).join(", ") || "none"}.`,
    );
  return found;
}

/** Matches a stage by id anywhere, or by name in the given pipelines. */
function findStages(pipelines: Pipeline[], value: string): { pipeline: Pipeline; stage: Stage }[] {
  const all = pipelines.flatMap((pipeline) => pipeline.stages.map((stage) => ({ pipeline, stage })));
  const byId = all.filter((s) => s.stage.id === value.toLowerCase());
  const found = byId.length ? byId : all.filter((s) => same(s.stage.name, value));
  if (found.length === 0)
    throw invalid(
      `There is no stage "${value}". ` +
        pipelines.map((p) => `${p.name} has: ${p.stages.map((s) => s.name).join(", ")}.`).join(" "),
    );
  return found;
}

/** Where a new or moved deal goes. */
async function placeDeal(
  ctx: ApiContext,
  input: { pipeline?: string; stage?: string },
  current?: { pipeline_id: string },
): Promise<{ pipeline_id: string; stage_id: string } | null> {
  if (input.pipeline === undefined && input.stage === undefined && current) return null;
  const { data: pipelines } = await listPipelines(ctx);
  if (pipelines.length === 0) throw invalid("There is no pipeline yet. An admin can add one in the CRM's settings.");
  const wanted = input.pipeline ?? current?.pipeline_id;
  // A stage id says which pipeline by itself.
  if (input.stage && isId(input.stage) && !input.pipeline) {
    const [{ pipeline, stage }] = findStages(pipelines, input.stage);
    return { pipeline_id: pipeline.id, stage_id: stage.id };
  }
  const pipeline = wanted ? findPipeline(pipelines, wanted) : pipelines[0];
  const stage = input.stage ? findStages([pipeline], input.stage)[0].stage : pipeline.stages[0];
  if (!stage) throw invalid(`${pipeline.name} has no stages.`);
  return { pipeline_id: pipeline.id, stage_id: stage.id };
}

export async function createPipeline(ctx: ApiContext, input: PipelineInput) {
  requireWrite(ctx);
  const newId = ok(
    await ctx.db.rpc("create_crm_pipeline", {
      p_org: ctx.orgId,
      p_name: input.name,
      p_stages: input.stages,
    }),
  );
  return (await listPipelines(ctx)).data.find((p) => p.id === newId)!;
}

export async function editPipeline(ctx: ApiContext, pipelineId: string, input: PipelineEdit) {
  requireWrite(ctx);
  const before = (await listPipelines(ctx)).data.find((p) => p.id === pipelineId);
  if (!before) throw notFound("Pipeline");
  const kept = new Set(input.stages.flatMap((s) => (s.id ? [s.id] : [])));
  if ([...kept].some((id) => !before.stages.some((s) => s.id === id))) throw notFound("Stage");
  const renamed = ok(
    await ctx.db.from("crm_pipelines").update({ name: input.name }).eq("id", pipelineId).select("id"),
  );
  if (renamed.length === 0) throw new ApiError(403, "forbidden", "Only admins can change pipelines.");
  // Deleted first, so their names are free again.
  for (const s of before.stages)
    if (!kept.has(s.id)) ok(await ctx.db.from("crm_stages").delete().eq("id", s.id).select("id"));
  for (const [i, { id, ...stage }] of input.stages.entries()) {
    const row = { ...stage, position: i + 1 };
    if (id) ok(await ctx.db.from("crm_stages").update(row).eq("id", id).select("id"));
    else
      ok(
        await ctx.db
          .from("crm_stages")
          .insert({ org_id: ctx.orgId, pipeline_id: pipelineId, ...row })
          .select("id"),
      );
  }
  return (await listPipelines(ctx)).data.find((p) => p.id === pipelineId)!;
}

export async function deletePipeline(ctx: ApiContext, pipelineId: string) {
  return removeRow(ctx, "crm_pipelines", pipelineId, "Pipeline");
}

/** Deals and money per stage, with the weighted value (amount × probability). */
// ---- Fields ----

/** The workspace's own fields and its changes to the built-in ones. Empty until migration 0032 is applied. */
export async function fieldRows(ctx: ApiContext): Promise<CrmField[]> {
  const { data, error } = await ctx.db
    .from("crm_fields")
    .select("*")
    .eq("org_id", ctx.orgId)
    .order("created_at")
    .order("id");
  if (error) {
    const e = crmError(error);
    if (e.code === "not_configured") return [];
    throw e;
  }
  return data;
}

/** Every field, for tools that need to know what a record can hold. */
export async function listFields(ctx: ApiContext) {
  const rows = await fieldRows(ctx);
  return {
    data: (["company", "contact", "deal"] as const).flatMap((entity) =>
      allFields(entity, rows).map((f) => ({
        entity,
        /** Fields with in_properties go in the record's `properties` under this name. */
        name: f.prop ?? f.key,
        in_properties: f.prop !== undefined,
        label: f.label,
        type: f.type,
        options: f.options ?? [],
        required: f.required ?? false,
        hidden: f.hidden ?? false,
        applies_to: f.applies ?? "all",
        section: f.section ?? null,
        /** Filled in by the workspace's rules: a value sent for it doesn't last. */
        automatic: !!f.rules,
      })),
    ),
  };
}

/** How many records have each property. null until migration 0032 is applied. */
export async function propertyCounts(ctx: ApiContext) {
  const { data, error } = await ctx.db.rpc("crm_property_counts", { p_org: ctx.orgId });
  if (!error) return data;
  const e = crmError(error);
  if (e.code === "not_configured") return null;
  throw e;
}

function checkField(fields: Field[], own: Field | null, input: FieldPatch, type: Field["type"]) {
  if (input.label && fields.some((f) => f !== own && same(f.label, input.label!)))
    throw invalid(`There is already a field called ${input.label}.`);
  if (type === "select" && input.options?.length === 0) throw invalid("Add at least one choice.");
}

export async function addField(ctx: ApiContext, input: FieldInput) {
  requireWrite(ctx);
  const { entity, key, ...rest } = input;
  const fields = allFields(entity, await fieldRows(ctx));
  checkField(fields, null, { ...rest, options: rest.options ?? [] }, rest.type);
  const taken = new Set(fields.map(storedKey));
  if (key !== undefined && taken.has(key)) throw invalid("That is already a field.");
  const base =
    input.label
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 60) || "field";
  let name = key ?? base;
  for (let n = 2; key === undefined && taken.has(name); n++) name = `${base}_${n}`;
  return ok(
    await ctx.db
      .from("crm_fields")
      .insert({
        ...rest,
        options: rest.type === "select" ? rest.options : [],
        org_id: ctx.orgId,
        entity,
        key: name,
        custom: true,
      })
      .select("id")
      .single(),
  );
}

/** `key` as in the list: a built-in field's own, or that of one of the workspace's. */
export async function editField(ctx: ApiContext, entity: FieldEntity, key: string, input: FieldPatch) {
  requireWrite(ctx);
  const rows = await fieldRows(ctx);
  const fields = allFields(entity, rows);
  const field = fields.find((f) => f.key === key);
  if (!field) throw notFound("Field");
  checkField(fields, field, input, field.type);
  if (input.hidden && field.locked) throw invalid(`The CRM needs ${field.label}: it can't be hidden.`);
  if (input.required && !canRequire(field)) throw invalid(`${field.label} can't be required.`);
  const { options, label, ...rest } = input;
  if (field.id && label === null) throw invalid("Give the field a name.");
  const patch = { ...rest, ...(label !== undefined && { label }), ...(field.type === "select" && options && { options }) };
  if (Object.keys(patch).length === 0) return;
  const row = rows.find((r) => r.entity === entity && r.key === storedKey(field) && r.custom === !!field.id);
  if (row) {
    const done = ok(await ctx.db.from("crm_fields").update(patch).eq("id", row.id).select("id"));
    if (done.length === 0) throw new ApiError(403, "forbidden", "Only admins can change fields.");
  } else
    ok(
      await ctx.db
        .from("crm_fields")
        .insert({ org_id: ctx.orgId, entity, key: field.key, custom: false, ...patch })
        .select("id"),
    );
}

export async function orderFields(ctx: ApiContext, entity: FieldEntity, keys: string[]) {
  requireWrite(ctx);
  const byKey = new Map(allFields(entity, await fieldRows(ctx)).map((f) => [f.key, f]));
  const chosen = keys.flatMap((k) => byKey.get(k) ?? []);
  // Fields someone else added meanwhile go last.
  const rest = [...byKey.values()].filter((f) => !chosen.includes(f));
  const { error } = await ctx.db.rpc("order_crm_fields", {
    p_org: ctx.orgId,
    p_entity: entity,
    p_keys: [...new Set([...chosen, ...rest].map(storedKey))],
  });
  if (error) throw crmError(error);
}

/** Together with its value in every record. Only the workspace's own fields. */
export async function deleteField(ctx: ApiContext, id: string) {
  requireWrite(ctx);
  if (!isId(id)) throw notFound("Field");
  if (!ok(await ctx.db.rpc("delete_crm_field", { p_id: id }))) throw notFound("Field");
}

export async function getOverview(ctx: ApiContext, filter: { owner?: string; q?: string } = {}) {
  const owner = filter.owner && !same(filter.owner, "none") ? await findPerson(ctx, filter.owner) : null;
  const [{ data: pipelines }, totals] = await Promise.all([
    listPipelines(ctx),
    ctx.db
      .rpc("crm_stage_totals", { p_org: ctx.orgId, p_owner: owner, p_search: filter.q ?? null })
      .then(ok),
  ]);
  const byStage = new Map(totals.map((t) => [t.stage_id, t]));
  return {
    pipelines: pipelines.map((p) => {
      const stages = p.stages.map((s) => {
        const t = byStage.get(s.id);
        return { ...s, deals: t?.deals ?? 0, amount: Number(t?.amount ?? 0) };
      });
      const sum = (kind: StageKind, of: "deals" | "amount") =>
        stages.reduce((n, s) => n + (s.kind === kind ? s[of] : 0), 0);
      const won = sum("won", "deals");
      const closed = won + sum("lost", "deals");
      return {
        id: p.id,
        name: p.name,
        open_deals: sum("open", "deals"),
        open_amount: sum("open", "amount"),
        weighted_amount: Math.round(
          stages.reduce((n, s) => n + (s.kind === "open" ? (s.amount * s.probability) / 100 : 0), 0),
        ),
        won_deals: won,
        won_amount: sum("won", "amount"),
        lost_deals: sum("lost", "deals"),
        /** Won out of all finished deals, in percent. */
        win_rate: closed ? Math.round((won / closed) * 100) : null,
        stages,
      };
    }),
  };
}

// ---- Reading ----

const COMPANY = `id, name, domain, phone, address, city, state, zip, country, industry, description,
  lifecycle, owner_id, properties, getrepair, getrepair_org_id, hubspot_id, created_at, updated_at`;
const CONTACT = `id, name, first_name, last_name, email, phone, job_title, description, lifecycle,
  owner_id, properties, hubspot_id, created_at, updated_at, company:crm_companies(id, name)`;
const DEAL = `id, name, amount, close_date, description, lost_reason, owner_id, properties, hubspot_id,
  stage_entered_at, closed_at, created_at, updated_at,
  stage:crm_stages!inner(id, name, kind, probability, pipeline:crm_pipelines(id, name)),
  company:crm_companies(id, name), contact:crm_contacts(id, name)`;
const ACTIVITY = `id, type, subject, body, happened_at, due_date, done_at, owner_id, created_by, hubspot_id,
  created_at, updated_at, company:crm_companies(id, name), contact:crm_contacts(id, name),
  deal:crm_deals(id, name)`;

type Ref = { id: string; name: string };
type CompanyRow = Omit<CrmCompany, "org_id" | "search" | "created_by">;
type ContactRow = Omit<CrmContact, "org_id" | "search" | "created_by" | "company_id"> & { company: Ref | null };
type DealRow = Omit<
  CrmDeal,
  "org_id" | "search" | "created_by" | "company_id" | "contact_id" | "pipeline_id" | "stage_id" | "products"
> & {
  stage: Stage & { pipeline: Ref };
  company: Ref | null;
  contact: Ref | null;
};
type ActivityRow = Omit<CrmActivity, "org_id" | "company_id" | "contact_id" | "deal_id"> & {
  company: Ref | null;
  contact: Ref | null;
  deal: Ref | null;
};

const shapeCompany = (s: Shaper, { owner_id, ...c }: CompanyRow) => ({
  ...c,
  owner: s.person(owner_id),
  url: s.url("companies", c.id),
});
const shapeContact = (s: Shaper, { owner_id, ...c }: ContactRow) => ({
  ...c,
  owner: s.person(owner_id),
  url: s.url("contacts", c.id),
});
const shapeDeal = (s: Shaper, { owner_id, stage: { pipeline, ...stage }, ...d }: DealRow) => ({
  ...d,
  amount: d.amount === null ? null : Number(d.amount),
  pipeline,
  stage,
  owner: s.person(owner_id),
  url: s.url("deals", d.id),
});
const shapeActivity = (s: Shaper, { owner_id, created_by, done_at, ...a }: ActivityRow) => ({
  ...a,
  done: done_at !== null,
  done_at,
  owner: s.person(owner_id),
  author: s.person(created_by),
});

export type Company = ReturnType<typeof shapeCompany>;
export type Contact = ReturnType<typeof shapeContact>;
export type Deal = ReturnType<typeof shapeDeal> & {
  /** Only when it's asked for by itself; null before migration 0064. */
  products?: DealProduct[] | null;
};
export type Activity = ReturnType<typeof shapeActivity>;

type Paged = { limit?: number; offset?: number };
const range = ({ limit = 50, offset = 0 }: Paged) => [offset, offset + limit - 1] as const;

function page<T>(input: Paged, rows: T[], total: number | null) {
  const next = (input.offset ?? 0) + rows.length;
  return { data: rows, total: total ?? 0, next_offset: total !== null && next < total ? next : null };
}

/** Text for ILIKE, with its wildcards taken literally. */
const contains = (q: string) => `%${q.toLowerCase().replace(/[\\%_]/g, "\\$&")}%`;

const SORTS: Record<string, [column: string, ascending: boolean]> = {
  newest: ["created_at", false],
  oldest: ["created_at", true],
  updated: ["updated_at", false],
  name: ["name", true],
  amount: ["amount", false],
  close_date: ["close_date", true],
  stage: ["stage_entered_at", false],
};

type Common = {
  owner?: string;
  q?: string;
  sort?: string;
  hubspot_id?: string;
  updated_since?: string;
  created_from?: string;
} & Paged;

/** The filters every kind of record has. */
async function select(
  ctx: ApiContext,
  table: "crm_companies" | "crm_contacts" | "crm_deals",
  columns: string,
  input: Common,
  filters: Record<string, string | undefined>,
  /** Columns that must have a value (true) or be empty (false). */
  filled: Record<string, boolean | undefined> = {},
) {
  const owner = input.owner && !same(input.owner, "none") ? await findPerson(ctx, input.owner) : null;
  // One table type stands in for all three: the columns used here are common.
  let query = ctx.db
    .from(table as "crm_deals")
    .select(columns, { count: "exact" })
    .eq("org_id", ctx.orgId);
  if (owner) query = query.eq("owner_id", owner);
  else if (input.owner) query = query.is("owner_id", null);
  if (input.q) query = query.ilike("search", contains(input.q));
  if (input.hubspot_id) query = query.eq("hubspot_id", input.hubspot_id);
  if (input.updated_since) query = query.gte("updated_at", input.updated_since);
  if (input.created_from) query = query.gte("created_at", dayToTimestamp(input.created_from));
  for (const [column, value] of Object.entries(filters))
    if (value !== undefined) query = query.eq(column as "id", value);
  for (const [column, wanted] of Object.entries(filled))
    if (wanted !== undefined)
      query = wanted ? query.not(column, "is", null) : query.is(column as "id", null);
  const [column, ascending] = SORTS[input.sort ?? "newest"];
  return paged(
    await query
      .order(column, { ascending, nullsFirst: false })
      .order("id")
      .range(...range(input)),
  );
}

/** Asking past the end gives an empty page, not an error. */
function paged<R extends { data: unknown; error: DbError | null; count: number | null; status: number }>(
  result: R,
) {
  if (result.status === 416) return { rows: [], total: null };
  return { rows: ok(result) as unknown[], total: result.count };
}

export async function listCompanies(ctx: ApiContext, input: ListCompanies) {
  const [s, { rows, total }] = await Promise.all([
    shaper(ctx),
    select(
      ctx,
      "crm_companies",
      COMPANY,
      input,
      {
        lifecycle: input.lifecycle,
        domain: input.domain && (cleanDomain(input.domain) ?? undefined),
        state: input.state,
        getrepair_org_id: input.getrepair_org_id,
      },
      { getrepair_org_id: input.uses_getrepair },
    ),
  ]);
  return page(input, (rows as CompanyRow[]).map((c) => shapeCompany(s, c)), total);
}

export async function listContacts(ctx: ApiContext, input: ListContacts) {
  const [s, { rows, total }] = await Promise.all([
    shaper(ctx),
    select(ctx, "crm_contacts", CONTACT, input, {
      lifecycle: input.lifecycle,
      company_id: input.company_id,
      email: input.email?.trim().toLowerCase(),
    }),
  ]);
  return page(input, (rows as ContactRow[]).map((c) => shapeContact(s, c)), total);
}

export async function listDeals(ctx: ApiContext, input: ListDeals) {
  let pipelineId: string | undefined;
  let stageColumns = DEAL;
  const filters: Record<string, string | undefined> = {
    company_id: input.company_id,
    contact_id: input.contact_id,
    "stage.kind": input.status,
  };
  if (input.pipeline || input.stage) {
    const { data: all } = await listPipelines(ctx);
    const within = input.pipeline ? [findPipeline(all, input.pipeline)] : all;
    pipelineId = input.pipeline && within[0].id;
    if (input.stage) {
      const found = findStages(within, input.stage);
      // Several pipelines can have a stage of the same name.
      if (found.length === 1) filters.stage_id = found[0].stage.id;
      else {
        stageColumns += ", by_name:crm_stages!inner(name)";
        filters["by_name.name"] = found[0].stage.name;
      }
    }
  }
  const [s, { rows, total }] = await Promise.all([
    shaper(ctx),
    select(ctx, "crm_deals", stageColumns, input, { ...filters, pipeline_id: pipelineId }),
  ]);
  const deals = (rows as (DealRow & { by_name?: unknown })[]).map((d) => {
    delete d.by_name; // only there to filter
    return shapeDeal(s, d);
  });
  return page(input, deals, total);
}

export async function listActivities(ctx: ApiContext, input: ListActivities) {
  const owner = input.owner && !same(input.owner, "none") ? await findPerson(ctx, input.owner) : null;
  let query = ctx.db
    .from("crm_activities")
    .select(ACTIVITY, { count: "exact" })
    .eq("org_id", ctx.orgId);
  // "done" and "due" only mean something for follow-ups.
  if (input.done !== undefined || input.due_to) query = query.eq("type", "task");
  if (input.type) query = query.eq("type", input.type);
  if (owner) query = query.eq("owner_id", owner);
  else if (input.owner) query = query.is("owner_id", null);
  if (input.done !== undefined)
    query = input.done ? query.not("done_at", "is", null) : query.is("done_at", null);
  if (input.due_to) query = query.lte("due_date", input.due_to);
  if (input.updated_since) query = query.gte("updated_at", input.updated_since);
  if (input.created_from) query = query.gte("created_at", dayToTimestamp(input.created_from));
  for (const column of ["company_id", "contact_id", "deal_id", "hubspot_id"] as const) {
    const value = input[column];
    if (value) query = query.eq(column, value);
  }
  query =
    input.sort === "due"
      ? query.order("due_date", { ascending: true, nullsFirst: false })
      : query.order("happened_at", { ascending: false });
  const [s, { rows, total }] = await Promise.all([
    shaper(ctx),
    query.order("id").range(...range(input)).then(paged),
  ]);
  return page(input, (rows as ActivityRow[]).map((a) => shapeActivity(s, a)), total);
}

async function one<T>(
  ctx: ApiContext,
  table: "crm_companies" | "crm_contacts" | "crm_deals" | "crm_activities",
  columns: string,
  recordId: string,
  what: string,
): Promise<T> {
  if (!isId(recordId)) throw notFound(what);
  const { data, error } = await ctx.db
    .from(table as "crm_deals")
    .select(columns)
    .eq("org_id", ctx.orgId)
    .eq("id", recordId)
    .maybeSingle();
  if (error) throw crmError(error);
  if (!data) throw notFound(what);
  return data as unknown as T;
}

export const getCompany = async (ctx: ApiContext, id: string) =>
  shapeCompany(await shaper(ctx), await one<CompanyRow>(ctx, "crm_companies", COMPANY, id, "Company"));
export const getContact = async (ctx: ApiContext, id: string) =>
  shapeContact(await shaper(ctx), await one<ContactRow>(ctx, "crm_contacts", CONTACT, id, "Contact"));
export async function getDeal(ctx: ApiContext, id: string): Promise<Deal> {
  const [s, row, products] = await Promise.all([
    shaper(ctx),
    one<DealRow>(ctx, "crm_deals", DEAL, id, "Deal"),
    productsOfDeal(ctx, id),
  ]);
  return { ...shapeDeal(s, row), products };
}
export const getActivity = async (ctx: ApiContext, id: string) =>
  shapeActivity(await shaper(ctx), await one<ActivityRow>(ctx, "crm_activities", ACTIVITY, id, "Activity"));

export async function listChanges(ctx: ApiContext, input: ListChanges) {
  let query = ctx.db
    .from("crm_changes")
    .select("id, entity, record_id, label, action, changes, actor_id, via, api_key, created_at", {
      count: "exact",
    })
    .eq("org_id", ctx.orgId);
  if (input.record_id) query = query.eq("record_id", input.record_id);
  if (input.entity) query = query.eq("entity", input.entity);
  if (input.person)
    query = same(input.person, "none")
      ? query.is("actor_id", null)
      : query.eq("actor_id", await findPerson(ctx, input.person));
  const [s, { rows, total }] = await Promise.all([
    shaper(ctx),
    query
      .order("id", { ascending: false })
      .range(...range(input))
      .then(paged),
  ]);
  return page(
    input,
    (rows as Omit<CrmChange, "org_id">[]).map(({ actor_id, ...c }) => ({ ...c, actor: s.person(actor_id) })),
    total,
  );
}
export type Change = Awaited<ReturnType<typeof listChanges>>["data"][number];

// ---- Writing. The database logs every change by itself. ----

/** "https://www.Example.com/shop" → "example.com" */
export function cleanDomain(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  return (
    value
      ?.trim()
      .toLowerCase()
      .replace(/^[a-z]+:\/\//, "")
      .replace(/^www\./, "")
      .replace(/[/?#].*$/, "") || null
  );
}

/** Empty text means "nothing there". */
function blankToNull<T extends object>(row: T): T {
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v === "" ? null : v])) as T;
}

/** Undefined leaves the owner alone, null empties it. */
const ownerId = async (ctx: ApiContext, value: string | null | undefined) =>
  value ? findPerson(ctx, value) : value;

function mergeProperties(before: Properties, sent: Properties | undefined): Properties | undefined {
  if (!sent) return undefined;
  return Object.fromEntries(Object.entries({ ...before, ...sent }).filter(([, v]) => v !== null));
}

async function changed(
  ctx: ApiContext,
  table: "crm_companies" | "crm_contacts" | "crm_deals" | "crm_activities",
  recordId: string,
  what: string,
  patch: object,
) {
  if (Object.values(patch).every((v) => v === undefined)) return;
  const rows = ok(
    await ctx.db
      .from(table as "crm_deals")
      .update(patch)
      .eq("org_id", ctx.orgId)
      .eq("id", recordId)
      .select("id"),
  );
  if (rows.length === 0) throw notFound(what);
}

async function removeRow(
  ctx: ApiContext,
  table: "crm_companies" | "crm_contacts" | "crm_deals" | "crm_activities" | "crm_pipelines",
  recordId: string,
  what: string,
) {
  requireWrite(ctx);
  if (!isId(recordId)) throw notFound(what);
  const rows = ok(
    await ctx.db
      .from(table as "crm_deals")
      .delete()
      .eq("org_id", ctx.orgId)
      .eq("id", recordId)
      .select("id"),
  );
  if (rows.length > 0) return { id: recordId, deleted: true };
  // Nothing deleted: either it's not there, or this person may not.
  const { data } = await ctx.db
    .from(table as "crm_deals")
    .select("id")
    .eq("org_id", ctx.orgId)
    .eq("id", recordId)
    .maybeSingle();
  throw data ? new ApiError(403, "forbidden", "Only admins can delete.") : notFound(what);
}

async function refuseTakenDomain(ctx: ApiContext, domain: string | null | undefined, except?: string) {
  if (!domain) return;
  const taken = ok(
    await ctx.db
      .from("crm_companies")
      .select("id, name")
      .eq("org_id", ctx.orgId)
      .eq("domain", domain)
      .limit(2),
  ).find((c) => c.id !== except);
  if (taken) throw invalid(`${taken.name} already has the domain ${domain} (id ${taken.id}).`);
}

/** Brought over from elsewhere: nobody needs to hear about it. */
const isHistory = (input: { hubspot_id?: string | null; created_at?: string }) =>
  Boolean(input.hubspot_id || input.created_at);

export async function createCompany(ctx: ApiContext, input: CompanyInput) {
  requireWrite(ctx);
  const { owner, properties, ...fields } = input;
  const owner_id = await ownerId(ctx, owner);
  const domain = cleanDomain(input.domain);
  await refuseTakenDomain(ctx, domain);
  const row = {
    ...blankToNull(fields),
    ...(!fields.phone && { phone: storePhone(fields.getrepair) }),
    domain,
    properties: mergeProperties({}, properties),
    owner_id,
  };
  const { id } = ok(
    await ctx.db.from("crm_companies").insert({ org_id: ctx.orgId, ...row }).select("id").single(),
  );
  const now = await getCompany(ctx, id);
  if (!isHistory(input)) recordNews(ctx, "company", null, now, owner_id);
  return now;
}

export async function updateCompany(ctx: ApiContext, id: string, input: CompanyPatch) {
  requireWrite(ctx);
  const before = await getCompany(ctx, id);
  const { owner, properties, ...fields } = input;
  const owner_id = await ownerId(ctx, owner);
  const domain = cleanDomain(input.domain);
  if (domain !== before.domain) await refuseTakenDomain(ctx, domain, before.id);
  await changed(ctx, "crm_companies", id, "Company", {
    ...blankToNull(fields),
    // What GetRepair knows fills a gap in the details, but never replaces anything.
    ...(fields.phone === undefined && !before.phone && { phone: storePhone(fields.getrepair) }),
    domain,
    properties: mergeProperties(before.properties, properties),
    owner_id,
  });
  const now = await getCompany(ctx, id);
  if (!isHistory(input)) recordNews(ctx, "company", before, now, owner_id);
  return now;
}
export const deleteCompany = (ctx: ApiContext, id: string) => removeRow(ctx, "crm_companies", id, "Company");

export async function createContact(ctx: ApiContext, input: ContactInput) {
  requireWrite(ctx);
  const { owner, properties, ...fields } = input;
  const owner_id = await ownerId(ctx, owner);
  const { id } = ok(
    await ctx.db
      .from("crm_contacts")
      .insert({
        org_id: ctx.orgId,
        ...blankToNull(fields),
        email: input.email?.toLowerCase(),
        properties: mergeProperties({}, properties),
        owner_id,
      })
      .select("id")
      .single(),
  );
  const now = await getContact(ctx, id);
  if (!isHistory(input)) recordNews(ctx, "contact", null, now, owner_id);
  return now;
}

export async function updateContact(ctx: ApiContext, id: string, input: ContactPatch) {
  requireWrite(ctx);
  const before = await getContact(ctx, id);
  const { owner, properties, ...fields } = input;
  const owner_id = await ownerId(ctx, owner);
  await changed(ctx, "crm_contacts", id, "Contact", {
    ...blankToNull(fields),
    ...(input.email && { email: input.email.toLowerCase() }),
    properties: mergeProperties(before.properties, properties),
    owner_id,
  });
  const now = await getContact(ctx, id);
  if (!isHistory(input)) recordNews(ctx, "contact", before, now, owner_id);
  return now;
}
export const deleteContact = (ctx: ApiContext, id: string) => removeRow(ctx, "crm_contacts", id, "Contact");

/** What the GetRepair app says about one of its customers, in one call. Can be sent again and again. */
export async function saveCustomer(ctx: ApiContext, input: CustomerInput) {
  requireWrite(ctx);
  const email = input.email.toLowerCase();
  const [{ data: companies }, { data: contacts }] = await Promise.all([
    listCompanies(ctx, { getrepair_org_id: input.account_id, limit: 1 }),
    listContacts(ctx, { email, limit: 1 }),
  ]);
  const known = contacts[0];
  const said = { ...input.details, ...(input.plan !== undefined && { plan: input.plan }), ...(input.status !== undefined && { status: input.status }) };
  const merge = (before: Properties | null) => mergeProperties(before ?? {}, said);

  let company = companies[0];
  if (!company && known?.company) {
    // In the CRM since before they had an account.
    const theirs = await getCompany(ctx, known.company.id);
    if (!theirs.getrepair_org_id) company = theirs;
  }
  const before = company?.getrepair ?? null;
  const account = merge(before);
  // Whoever is new to the company hasn't been given a kind by its account yet.
  const theirs = known?.company && known.company.id === company?.id ? before : null;
  const kind = (now: Lifecycle | null, was: Properties | null) => {
    const lifecycle = nextKind(now, was, account);
    return lifecycle && { lifecycle };
  };
  const { address, city, state, zip, country, industry } = input;
  const gaps = gapsIn(company, { phone: input.company_phone, address, city, state, zip, country, industry });
  company = company
    ? await updateCompany(ctx, company.id, { ...gaps, getrepair_org_id: input.account_id, getrepair: account, ...kind(company.lifecycle, before) })
    : await createCompany(ctx, { name: input.company ?? input.name ?? email, ...gaps, getrepair_org_id: input.account_id, getrepair: account, ...kind(null, null) });

  const [first, ...last] = input.name?.split(/\s+/) ?? [];
  const named = { ...(first && { first_name: first.slice(0, 120) }), ...(last.length && { last_name: last.join(" ").slice(0, 120) }) };
  const contact = known
    ? await updateContact(ctx, known.id, {
        ...(!known.first_name && !known.last_name && named),
        ...(input.phone && !known.phone && { phone: input.phone }),
        ...kind(known.lifecycle, theirs),
        company_id: company.id,
      })
    : await createContact(ctx, { email, ...named, phone: input.phone, company_id: company.id, ...kind(null, null) });
  return { contact, company };
}

export async function createDeal(ctx: ApiContext, input: DealInput) {
  requireWrite(ctx);
  const { owner, properties, pipeline, stage, products, ...fields } = input;
  const owner_id = await ownerId(ctx, owner);
  const sells = products?.length ? await dealProducts(ctx, products) : null;
  const { id } = ok(
    await ctx.db
      .from("crm_deals")
      .insert({
        org_id: ctx.orgId,
        ...blankToNull(fields),
        ...(sells && { products: sells.products, amount: fields.amount ?? sells.total }),
        ...(await placeDeal(ctx, { pipeline, stage })),
        properties: mergeProperties({}, properties),
        owner_id,
      })
      .select("id")
      .single(),
  );
  const now = await getDeal(ctx, id);
  if (!isHistory(input)) recordNews(ctx, "deal", null, now, owner_id);
  return now;
}

export async function updateDeal(ctx: ApiContext, id: string, input: DealPatch) {
  requireWrite(ctx);
  const before = await getDeal(ctx, id);
  const { owner, properties, pipeline, stage, products, ...fields } = input;
  const owner_id = await ownerId(ctx, owner);
  const sells = products && (await dealProducts(ctx, products, before.products ?? []));
  const place = await placeDeal(ctx, { pipeline, stage }, { pipeline_id: before.pipeline.id });
  await changed(ctx, "crm_deals", id, "Deal", {
    ...blankToNull(fields),
    // Taking the last one out leaves the amount as it is.
    ...(sells && { products: sells.products, amount: fields.amount ?? sells.total ?? undefined }),
    ...place,
    properties: mergeProperties(before.properties, properties),
    owner_id,
  });
  const now = await getDeal(ctx, id);
  if (!isHistory(input)) recordNews(ctx, "deal", before, now, owner_id);
  return now;
}
export const deleteDeal = (ctx: ApiContext, id: string) => removeRow(ctx, "crm_deals", id, "Deal");

/** Everyone who has the CRM, and so can be tagged. */
const team = async (ctx: ApiContext) => (await members(ctx)).filter((m) => m.access.crm !== "none");

/** Who looks after the records an activity is about. */
async function ownersOf(ctx: ApiContext, a: Activity): Promise<string[]> {
  const found = await Promise.all(
    ([["crm_deals", a.deal], ["crm_contacts", a.contact], ["crm_companies", a.company]] as const).map(
      async ([table, record]) => {
        if (!record) return null;
        const { data } = await ctx.db
          .from(table as "crm_deals")
          .select("owner_id")
          .eq("org_id", ctx.orgId)
          .eq("id", record.id)
          .maybeSingle();
        return data?.owner_id ?? null;
      },
    ),
  );
  return found.filter((id): id is string => id !== null);
}

export async function createActivity(ctx: ApiContext, input: ActivityInput) {
  requireWrite(ctx);
  const { owner, done, ...fields } = input;
  const { id } = ok(
    await ctx.db
      .from("crm_activities")
      .insert({
        org_id: ctx.orgId,
        ...blankToNull(fields),
        done_at: done ? new Date().toISOString() : undefined,
        // A follow-up is somebody's job: by default whoever adds it.
        owner_id: await ownerId(ctx, owner === undefined && input.type === "task" ? "me" : owner),
      })
      .select("id")
      .single(),
  );
  const now = await getActivity(ctx, id);
  if (!isHistory(input)) activityNews(ctx, null, now, await team(ctx), await ownersOf(ctx, now));
  return now;
}

export async function updateActivity(ctx: ApiContext, id: string, input: ActivityPatch) {
  requireWrite(ctx);
  const before = await getActivity(ctx, id);
  const { owner, done, ...fields } = input;
  await changed(ctx, "crm_activities", id, "Activity", {
    ...blankToNull(fields),
    ...(done !== undefined && done !== before.done && { done_at: done ? new Date().toISOString() : null }),
    owner_id: await ownerId(ctx, owner),
  });
  const now = await getActivity(ctx, id);
  if (!isHistory(input)) activityNews(ctx, before, now, await team(ctx), []);
  return now;
}
export const deleteActivity = (ctx: ApiContext, id: string) =>
  removeRow(ctx, "crm_activities", id, "Activity");
