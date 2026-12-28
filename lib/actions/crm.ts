"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import type { ApiContext } from "@/lib/api/auth";
import { check, run, type Result } from "@/lib/crm/action";
import { UUID } from "@/lib/api/service";
import * as schema from "@/lib/crm/schemas";
import { tasksOf } from "@/lib/crm/record-tasks";
import * as products from "@/lib/crm/products";
import * as crm from "@/lib/crm/service";
import { crmSession } from "@/lib/crm/session";
import { tell, type CrmContext } from "@/lib/email/crm-emails";
import type { FieldEntity, ViewSection } from "@/lib/crm/types";

// What the CRM's screens can change. Same rules and code as the API.

export type RecordKind = "company" | "contact" | "deal" | "activity";

/** Adds a record (id null) or changes one. */
export async function saveRecord(
  orgSlug: string,
  kind: RecordKind,
  id: string | null,
  input: unknown,
): Promise<Result<{ id: string }>> {
  const result = await run(orgSlug, async (ctx) => {
    switch (kind) {
      case "company":
        return id
          ? crm.updateCompany(ctx, id, check(schema.companyPatch, input))
          : crm.createCompany(ctx, check(schema.companyInput, input));
      case "contact":
        return id
          ? crm.updateContact(ctx, id, check(schema.contactPatch, input))
          : crm.createContact(ctx, check(schema.contactInput, input));
      case "deal":
        return id
          ? crm.updateDeal(ctx, id, check(schema.dealPatch, input))
          : crm.createDeal(ctx, check(schema.dealInput, input));
      case "activity":
        return id
          ? crm.updateActivity(ctx, id, check(schema.activityPatch, input))
          : crm.createActivity(ctx, check(schema.activityInput, input));
    }
  });
  if (result.error !== null) return result;
  refresh();
  return { error: null, data: { id: result.data.id } };
}

const REMOVE = {
  company: crm.deleteCompany,
  contact: crm.deleteContact,
  deal: crm.deleteDeal,
  activity: crm.deleteActivity,
};

export async function deleteRecords(
  orgSlug: string,
  kind: RecordKind,
  ids: string[],
  /** Set on the record's own page, which is gone afterwards. */
  toList = false,
): Promise<Result<number>> {
  const result = await run(orgSlug, async (ctx) => {
    for (const id of ids.slice(0, 100)) await REMOVE[kind](ctx, id);
    return ids.length;
  });
  if (toList && result.error === null)
    redirect(`/${orgSlug}/crm/${{ company: "companies", contact: "contacts", deal: "deals", activity: "activities" }[kind]}`);
  refresh();
  return result;
}

/** Gives many records the same owner or lifecycle. */
export async function updateRecords(
  orgSlug: string,
  kind: "company" | "contact" | "deal",
  ids: string[],
  change: { owner?: string | null; lifecycle?: string },
): Promise<Result<number>> {
  const result = await run(orgSlug, async (session) => {
    // One email about all of them, not one each.
    const ctx: CrmContext = { ...session, outbox: [] };
    try {
      await changeEach(ctx, kind, ids.slice(0, 100), change);
    } finally {
      tell(session, ...ctx.outbox!);
    }
    return ids.length;
  });
  refresh();
  return result;
}

async function changeEach(ctx: CrmContext, kind: "company" | "contact" | "deal", ids: string[], change: object) {
  for (const id of ids) {
    if (kind === "company") await crm.updateCompany(ctx, id, check(schema.companyPatch, change));
    else if (kind === "contact") await crm.updateContact(ctx, id, check(schema.contactPatch, change));
    else await crm.updateDeal(ctx, id, check(schema.dealPatch, change));
  }
}

/** Companies, contacts or deals to link to, by the text typed. */
export async function lookUp(
  orgSlug: string,
  kind: "company" | "contact" | "deal",
  q: string,
): Promise<Result<{ id: string; name: string; note: string }[]>> {
  return run(orgSlug, (ctx) => find(ctx, kind, q, 8));
}

/** The same for all three at once. */
export async function searchAll(orgSlug: string, q: string) {
  return run(orgSlug, async (ctx) => {
    const [contact, company, deal] = await Promise.all(
      (["contact", "company", "deal"] as const).map((kind) => find(ctx, kind, q, 5)),
    );
    return { contact, company, deal };
  });
}

/** What a deal sells, for lists that don't show it. */
export async function productsInDeal(orgSlug: string, id: string) {
  return run(orgSlug, async (ctx) => (await products.productsOfDeal(ctx, id)) ?? []);
}

/** What the side panel shows. */
export async function peek(orgSlug: string, kind: "company" | "contact" | "deal", id: string) {
  return run(orgSlug, async (ctx) => {
    const get = { company: crm.getCompany, contact: crm.getContact, deal: crm.getDeal }[kind];
    const [record, activities, tasks] = await Promise.all([
      get(ctx, id),
      crm.listActivities(ctx, { [`${kind}_id`]: id, limit: 10 }),
      tasksOf(ctx, { [`${kind}_id`]: id }),
    ]);
    return { record, activities: activities.data, tasks };
  });
}

async function find(
  ctx: ApiContext,
  kind: "company" | "contact" | "deal",
  q: string,
  limit: number,
): Promise<{ id: string; name: string; note: string }[]> {
  const input = { q: q.trim().slice(0, 200) || undefined, limit, sort: "updated" };
  if (kind === "company")
    return (await crm.listCompanies(ctx, input)).data.map((c) => ({
      id: c.id,
      name: c.name,
      note: c.domain ?? c.city ?? "",
    }));
  if (kind === "contact")
    return (await crm.listContacts(ctx, input)).data.map((c) => ({
      id: c.id,
      name: c.name,
      note: c.company?.name ?? c.email ?? "",
    }));
  return (await crm.listDeals(ctx, input)).data.map((d) => ({ id: d.id, name: d.name, note: d.stage.name }));
}

export async function savePipeline(
  orgSlug: string,
  id: string | null,
  input: unknown,
): Promise<Result<{ id: string }>> {
  const result = await run(orgSlug, (ctx) =>
    id
      ? crm.editPipeline(ctx, id, check(schema.pipelineEdit, input))
      : crm.createPipeline(ctx, check(schema.pipelineInput, input)),
  );
  // Even after an error: some of the stages may have been saved.
  refresh();
  return result.error !== null ? result : { error: null, data: { id: result.data.id } };
}

export async function deletePipeline(orgSlug: string, id: string): Promise<Result<unknown>> {
  const result = await run(orgSlug, (ctx) => crm.deletePipeline(ctx, id));
  refresh();
  return result;
}

// ---- Products. The database lets only admins change them. ----

export async function saveProduct(orgSlug: string, id: string | null, input: unknown): Promise<Result<{ id: string }>> {
  const result = await run(orgSlug, (ctx) => products.saveProduct(ctx, id, check(schema.productInput, input)));
  refresh();
  return result;
}

export async function deleteProduct(orgSlug: string, id: string): Promise<Result<unknown>> {
  const result = await run(orgSlug, (ctx) => products.deleteProduct(ctx, id));
  refresh();
  return result;
}

// ---- Fields. The database lets only admins change them. ----

export async function addField(orgSlug: string, input: unknown): Promise<Result<{ id: string }>> {
  const result = await run(orgSlug, (ctx) => crm.addField(ctx, check(schema.fieldInput, input)));
  refresh();
  return result;
}

export async function editField(
  orgSlug: string,
  entity: FieldEntity,
  key: string,
  input: unknown,
): Promise<Result<unknown>> {
  const result = await run(orgSlug, (ctx) => crm.editField(ctx, entity, key, check(schema.fieldPatch, input)));
  refresh();
  return result;
}

export async function orderFields(orgSlug: string, entity: FieldEntity, keys: string[]): Promise<Result<unknown>> {
  const result = await run(orgSlug, (ctx) => crm.orderFields(ctx, entity, keys.slice(0, 1000)));
  refresh();
  return result;
}

export async function deleteField(orgSlug: string, id: string): Promise<Result<unknown>> {
  const result = await run(orgSlug, (ctx) => crm.deleteField(ctx, id));
  refresh();
  return result;
}

export async function saveView(
  orgSlug: string,
  section: ViewSection,
  name: string,
  params: string,
  shared: boolean,
): Promise<Result> {
  const { ctx } = await crmSession(orgSlug);
  const { error } = await ctx.db
    .from("crm_views")
    .insert({ org_id: ctx.orgId, section, name: name.trim(), params, shared });
  if (error) return { error: "Give the view a name of at most 60 characters." };
  refresh();
  return { error: null, data: null };
}

export async function deleteView(orgSlug: string, id: string): Promise<Result> {
  const { ctx } = await crmSession(orgSlug);
  if (!UUID.test(id)) return { error: "View not found." };
  const { data, error } = await ctx.db.from("crm_views").delete().eq("id", id).select("id");
  if (error || data.length === 0) return { error: "You can't delete this view." };
  refresh();
  return { error: null, data: null };
}
