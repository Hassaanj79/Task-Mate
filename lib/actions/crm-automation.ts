"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { id } from "@/lib/api/schemas";
import { check, run, type Result } from "@/lib/crm/action";
import * as auto from "@/lib/crm/automation";
import * as schema from "@/lib/crm/build-schemas";
import type { Source } from "@/lib/crm/query";
import type { CrmRun } from "@/lib/crm/types";
import { deliverSoon } from "@/lib/email/crm-deliver";
import { siteUrl } from "@/lib/site-url";

// Lead routing and workflows. The database lets only admins change them.

const source = z.enum(["lead", "contact", "company", "deal", "activity"]);

/** How many records meet these conditions now. */
export async function countMatching(orgSlug: string, of: Source, conditions: unknown): Promise<Result<number>> {
  return run(orgSlug, (ctx) => auto.countMatching(ctx, check(source, of), check(schema.conditions, conditions)));
}

export async function saveRoute(orgSlug: string, routeId: string | null, input: unknown): Promise<Result<unknown>> {
  const result = await run(orgSlug, (ctx) =>
    auto.saveRoute(ctx, check(id.nullable(), routeId), check(schema.routeInput, input)),
  );
  refresh();
  return result;
}

export async function orderRoutes(orgSlug: string, ids: string[]): Promise<Result<unknown>> {
  const result = await run(orgSlug, (ctx) => auto.orderRoutes(ctx, check(z.array(id).max(200), ids)));
  refresh();
  return result;
}

export async function routeWaiting(orgSlug: string, entity: string): Promise<Result<number>> {
  const result = await run(orgSlug, async (ctx) => {
    const done = await auto.routeWaiting(ctx, check(z.enum(["lead", "company", "deal"]), entity));
    deliverSoon(ctx);
    return done;
  });
  refresh();
  return result;
}

export async function setAvailability(orgSlug: string, userId: string, input: unknown): Promise<Result<unknown>> {
  const result = await run(orgSlug, (ctx) =>
    auto.setAvailability(
      ctx,
      check(id, userId),
      check(z.strictObject({ away: z.boolean(), max_open: z.number().int().min(0).max(100_000).nullable() }), input),
    ),
  );
  refresh();
  return result;
}

export async function setAway(orgSlug: string, away: boolean): Promise<Result<unknown>> {
  const result = await run(orgSlug, (ctx) => auto.setAway(ctx, away === true));
  refresh();
  return result;
}

export async function saveWorkflow(orgSlug: string, workflowId: string | null, input: unknown): Promise<Result<{ id: string }>> {
  const result = await run(orgSlug, async (ctx) =>
    auto.saveWorkflow(ctx, check(id.nullable(), workflowId), check(schema.workflowInput, input), await siteUrl()),
  );
  refresh();
  return result;
}

export async function switchWorkflow(orgSlug: string, workflowId: string, enabled: boolean): Promise<Result<unknown>> {
  const result = await run(orgSlug, (ctx) => auto.switchWorkflow(ctx, check(id, workflowId), enabled === true));
  refresh();
  return result;
}

/** Runs a workflow for the records that meet its conditions now, or only counts them. */
export async function runWorkflowNow(orgSlug: string, workflowId: string, onlyCount: boolean): Promise<Result<number>> {
  const result = await run(orgSlug, async (ctx) => {
    const n = await auto.runNow(ctx, check(id, workflowId), onlyCount !== false);
    if (onlyCount === false) deliverSoon(ctx);
    return n;
  });
  if (onlyCount === false) refresh();
  return result;
}

export async function deleteAutomation(orgSlug: string, kind: "route" | "workflow", itemId: string): Promise<Result<unknown>> {
  const result = await run(orgSlug, (ctx) =>
    auto.removeAutomation(ctx, kind === "route" ? "crm_routes" : "crm_workflows", check(id, itemId)),
  );
  refresh();
  return result;
}

export async function loadRuns(orgSlug: string, workflowId: string): Promise<Result<CrmRun[]>> {
  return run(orgSlug, (ctx) => auto.listRuns(ctx, workflowId));
}
