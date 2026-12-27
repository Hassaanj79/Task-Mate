import "server-only";
import { requireWrite, type ApiContext } from "@/lib/api/auth";
import { ApiError, notFound } from "@/lib/api/errors";
import type { RouteInput, WorkflowInput } from "@/lib/crm/build-schemas";
import type { Conditions, RouteEntity, Source } from "@/lib/crm/query";
import { crmError, ok } from "@/lib/crm/service";
import type { CrmAvailability, CrmRoute, CrmRun, CrmWorkflow } from "@/lib/crm/types";

// Lead routing and workflows. The database runs them (migration 0033); this
// only sets them up and shows what they did.

const adminsOnly = () => new ApiError(403, "forbidden", "Only admins can do that.");

/** null until migration 0033 is applied. */
export async function ifReady<T>(work: Promise<T>): Promise<T | null> {
  try {
    return await work;
  } catch (e) {
    if (e instanceof ApiError && e.code === "not_configured") return null;
    throw e;
  }
}

export async function timezoneOf(ctx: ApiContext): Promise<string> {
  const { data } = await ctx.db.from("profiles").select("timezone").eq("id", ctx.userId).maybeSingle();
  try {
    if (data?.timezone) new Intl.DateTimeFormat("en-US", { timeZone: data.timezone });
    return data?.timezone || "UTC";
  } catch {
    return "UTC";
  }
}

/** How many records meet the conditions now. Also finds out whether they make sense. */
export async function countMatching(ctx: ApiContext, source: Source, conditions: Conditions): Promise<number> {
  const { data, error } = await ctx.db.rpc("crm_count", {
    p_org: ctx.orgId, p_source: source, p_conditions: conditions, p_tz: await timezoneOf(ctx),
  });
  if (error) throw crmError(error);
  return Number(data);
}

// ---- Routing ----

export async function listRoutes(ctx: ApiContext): Promise<CrmRoute[]> {
  return ok(await ctx.db.from("crm_routes").select("*").eq("org_id", ctx.orgId).order("position").order("created_at"));
}

export async function listAvailability(ctx: ApiContext): Promise<CrmAvailability[]> {
  return ok(await ctx.db.from("crm_availability").select("*").eq("org_id", ctx.orgId));
}

export async function saveRoute(ctx: ApiContext, id: string | null, input: RouteInput) {
  requireWrite(ctx);
  await countMatching(ctx, input.entity, input.conditions);
  if (id) {
    if (ok(await ctx.db.from("crm_routes").update(input).eq("org_id", ctx.orgId).eq("id", id).select("id")).length === 0)
      throw adminsOnly();
    return;
  }
  const last = ok(
    await ctx.db.from("crm_routes").select("position").eq("org_id", ctx.orgId).order("position", { ascending: false }).limit(1),
  )[0];
  ok(await ctx.db.from("crm_routes").insert({ org_id: ctx.orgId, ...input, position: (last?.position ?? 0) + 1 }).select("id"));
}

export async function orderRoutes(ctx: ApiContext, ids: string[]) {
  requireWrite(ctx);
  for (const [i, id] of ids.entries())
    if (ok(await ctx.db.from("crm_routes").update({ position: i + 1 }).eq("org_id", ctx.orgId).eq("id", id).select("id")).length === 0)
      throw adminsOnly();
}

export async function routeWaiting(ctx: ApiContext, entity: RouteEntity): Promise<number> {
  requireWrite(ctx);
  const { data, error } = await ctx.db.rpc("crm_route_waiting", { p_org: ctx.orgId, p_entity: entity });
  if (error) throw crmError(error);
  return data;
}

export async function setAvailability(ctx: ApiContext, userId: string, input: { away: boolean; max_open: number | null }) {
  requireWrite(ctx);
  ok(
    await ctx.db.from("crm_availability")
      .upsert({ org_id: ctx.orgId, user_id: userId, ...input }, { onConflict: "org_id,user_id" }).select("user_id"),
  );
}

export async function setAway(ctx: ApiContext, away: boolean) {
  const { error } = await ctx.db.rpc("set_crm_away", { p_org: ctx.orgId, p_away: away });
  if (error) throw crmError(error);
}

// ---- Workflows ----

export type WorkflowRow = CrmWorkflow & { runs: number; waiting: number; failed: number; last_at: string | null };

export async function listWorkflows(ctx: ApiContext): Promise<{ data: WorkflowRow[] }> {
  const [rows, totals] = await Promise.all([
    ctx.db.from("crm_workflows").select("*").eq("org_id", ctx.orgId).order("created_at").then(ok),
    ctx.db.rpc("crm_workflow_totals", { p_org: ctx.orgId }).then(ok),
  ]);
  const byId = new Map(totals.map((t) => [t.workflow_id, t]));
  return {
    data: rows.map((w) => {
      const t = byId.get(w.id);
      return { ...w, runs: t?.runs ?? 0, waiting: t?.waiting ?? 0, failed: t?.failed ?? 0, last_at: t?.last_at ?? null };
    }),
  };
}

export async function saveWorkflow(ctx: ApiContext, id: string | null, input: WorkflowInput, appUrl: string): Promise<{ id: string }> {
  requireWrite(ctx);
  await Promise.all(
    [input.conditions, ...input.steps.flatMap((s) => (s.type === "check" ? [s.conditions] : []))].map((c) =>
      countMatching(ctx, input.entity, c),
    ),
  );
  const { entity, ...rest } = input;
  const row = { ...rest, app_url: /^https?:\/\/[^\s/]+$/.test(appUrl) ? appUrl : null };
  if (!id)
    return ok(await ctx.db.from("crm_workflows").insert({ org_id: ctx.orgId, entity, ...row }).select("id").single());
  const done = ok(await ctx.db.from("crm_workflows").update(row).eq("org_id", ctx.orgId).eq("id", id).select("id"));
  if (done.length === 0) throw adminsOnly();
  return done[0];
}

export async function switchWorkflow(ctx: ApiContext, id: string, enabled: boolean) {
  requireWrite(ctx);
  if (ok(await ctx.db.from("crm_workflows").update({ enabled }).eq("org_id", ctx.orgId).eq("id", id).select("id")).length === 0)
    throw adminsOnly();
}

/** For what meets its conditions already. Returns how many records, at most 200 at a time when it runs. */
export async function runNow(ctx: ApiContext, id: string, onlyCount: boolean): Promise<number> {
  if (!onlyCount) requireWrite(ctx);
  const { data, error } = await ctx.db.rpc("run_crm_workflow", { p_id: id, p_only_count: onlyCount });
  if (error) throw crmError(error);
  return Number(data);
}

export async function removeAutomation(ctx: ApiContext, table: "crm_routes" | "crm_workflows", id: string) {
  requireWrite(ctx);
  if (ok(await ctx.db.from(table as "crm_routes").delete().eq("org_id", ctx.orgId).eq("id", id).select("id")).length === 0)
    throw adminsOnly();
}

export async function listRuns(ctx: ApiContext, workflowId: string): Promise<CrmRun[]> {
  if (!/^[0-9a-f-]{36}$/i.test(workflowId)) throw notFound("Workflow");
  return ok(
    await ctx.db.from("crm_runs").select("*").eq("org_id", ctx.orgId).eq("workflow_id", workflowId)
      .order("id", { ascending: false }).limit(50),
  );
}
