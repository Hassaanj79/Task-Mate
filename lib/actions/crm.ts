"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import type { z } from "zod";
import type { ApiContext } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/errors";
import { UUID } from "@/lib/api/service";
import * as schema from "@/lib/crm/schemas";
import * as crm from "@/lib/crm/service";
import { crmSession } from "@/lib/crm/session";
import type { ViewSection } from "@/lib/crm/types";

// What the CRM's screens can change. Same rules and code as the API.

type Failed = { error: string };
type Result<T = null> = Failed | { error: null; data: T };
export type RecordKind = "company" | "contact" | "deal" | "activity";

async function run<T>(orgSlug: string, work: (ctx: ApiContext) => Promise<T>): Promise<Result<T>> {
  const { ctx } = await crmSession(orgSlug);
  try {
    const data = await work(ctx);
    return { error: null, data };
  } catch (e) {
    if (!(e instanceof ApiError)) {
      console.error("crm:", e);
      return { error: "Something went wrong. Try again." };
    }
    return { error: e.code === "forbidden" ? "Only admins can do that." : e.message };
  }
}

function check<S extends z.ZodType>(s: S, value: unknown): z.output<S> {
  const result = s.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const field = String(issue.path[0] ?? "").replace(/_/g, " ");
  throw new ApiError(400, "invalid_request", field ? `Check the ${field}: ${issue.message}` : issue.message);
}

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
  const result = await run(orgSlug, async (ctx) => {
    for (const id of ids.slice(0, 100)) {
      if (kind === "company") await crm.updateCompany(ctx, id, check(schema.companyPatch, change));
      else if (kind === "contact") await crm.updateContact(ctx, id, check(schema.contactPatch, change));
      else await crm.updateDeal(ctx, id, check(schema.dealPatch, change));
    }
    return ids.length;
  });
  refresh();
  return result;
}

/** Companies, contacts or deals to link to, by the text typed. */
export async function lookUp(
  orgSlug: string,
  kind: "company" | "contact" | "deal",
  q: string,
): Promise<Result<{ id: string; name: string; note: string }[]>> {
  return run(orgSlug, async (ctx) => {
    const input = { q: q.trim().slice(0, 200) || undefined, limit: 8, sort: "updated" };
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
  });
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
