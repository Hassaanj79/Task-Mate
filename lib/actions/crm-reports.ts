"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { id } from "@/lib/api/schemas";
import { ApiError } from "@/lib/api/errors";
import { check, run, type Result } from "@/lib/crm/action";
import * as schema from "@/lib/crm/build-schemas";
import { RANGE, type Range } from "@/lib/crm/query";
import * as reports from "@/lib/crm/reports";
import { crmSession } from "@/lib/crm/session";
import { toCsv } from "@/lib/csv";

// Reports, dashboards and targets.

const over = z.strictObject({
  range: z.enum(Object.keys(RANGE) as [Range, ...Range[]]).optional(),
  owner: z.string().min(1).max(100).optional(),
});
const at = z.strictObject({ g: z.string().max(10_000).nullable().optional(), s: z.string().max(10_000).nullable().optional() });

export async function previewReport(orgSlug: string, definition: unknown): Promise<Result<reports.ReportResult>> {
  return run(orgSlug, (ctx) => reports.runReport(ctx, check(schema.reportDef, definition)));
}

export type ReportRow = Awaited<ReturnType<typeof reports.reportRecords>>[number];
export async function reportRecords(orgSlug: string, definition: unknown, part: unknown, override: unknown): Promise<Result<ReportRow[]>> {
  return run(orgSlug, (ctx) =>
    reports.reportRecords(ctx, check(schema.reportDef, definition), check(at, part), check(over, override)),
  );
}

/** All records of a report as a CSV file's text. Like all exports, for admins. */
export async function exportReport(orgSlug: string, definition: unknown): Promise<Result<string>> {
  const { isAdmin } = await crmSession(orgSlug);
  return run(orgSlug, async (ctx) => {
    if (!isAdmin) throw new ApiError(403, "forbidden", "Only admins can export.");
    const rows = await reports.reportRecords(ctx, check(schema.reportDef, definition), {}, {}, 5000);
    return toCsv([
      ["Name", "Owner", "Date", "Value"],
      ...rows.map((r) => [r.name, r.owner ?? "", r.at, r.v ?? ""]),
    ]);
  });
}

export async function saveReport(
  orgSlug: string,
  reportId: string | null,
  input: unknown,
  /** Put a new report on this dashboard too. */
  dashboardId?: string,
): Promise<Result<{ id: string }>> {
  const result = await run(orgSlug, async (ctx) => {
    const saved = await reports.saveReport(ctx, check(id.nullable(), reportId), check(schema.reportInput, input));
    if (dashboardId) await addTo(ctx, check(id, dashboardId), [saved.id]);
    return saved;
  });
  refresh();
  return result;
}

async function addTo(ctx: Parameters<typeof reports.getDashboard>[0], dashboardId: string, ids: string[]) {
  const [{ items }, { data: known }] = await Promise.all([reports.getDashboard(ctx, dashboardId), reports.listReports(ctx)]);
  const fresh = known.filter((r) => ids.includes(r.id) && !items.some((x) => x.report_id === r.id));
  await reports.setItems(
    ctx,
    dashboardId,
    check(schema.itemsInput, [
      ...items.map(({ report_id, width }) => ({ report_id, width })),
      ...fresh.map((r) => ({ report_id: r.id, width: r.definition.chart === "number" ? 1 : 2 })),
    ]),
  );
}

export async function addToDashboard(orgSlug: string, dashboardId: string, reportIds: string[]): Promise<Result<unknown>> {
  const result = await run(orgSlug, (ctx) => addTo(ctx, check(id, dashboardId), check(z.array(id).max(30), reportIds)));
  refresh();
  return result;
}

export async function setItems(orgSlug: string, dashboardId: string, items: unknown): Promise<Result<unknown>> {
  const result = await run(orgSlug, (ctx) => reports.setItems(ctx, check(id, dashboardId), check(schema.itemsInput, items)));
  refresh();
  return result;
}

export async function createDashboard(orgSlug: string, name: string, ready?: "team" | "mine"): Promise<Result<{ id: string }>> {
  return run(orgSlug, (ctx) =>
    reports.createDashboard(ctx, check(schema.dashboardInput, { name }).name, check(z.enum(["team", "mine"]).optional(), ready)),
  );
}

export async function renameDashboard(orgSlug: string, dashboardId: string, name: string): Promise<Result<unknown>> {
  const result = await run(orgSlug, (ctx) =>
    reports.renameDashboard(ctx, check(id, dashboardId), check(schema.dashboardInput, { name }).name),
  );
  refresh();
  return result;
}

const kind = z.enum(["report", "dashboard"]);
export async function shareItem(orgSlug: string, what: "report" | "dashboard", itemId: string, input: unknown): Promise<Result<unknown>> {
  const result = await run(orgSlug, (ctx) =>
    reports.share(ctx, check(kind, what), check(id, itemId), check(schema.shareInput, input)),
  );
  refresh();
  return result;
}

export async function deleteItem(orgSlug: string, what: "report" | "dashboard", itemId: string): Promise<Result<unknown>> {
  const result = await run(orgSlug, (ctx) => reports.removeShared(ctx, check(kind, what), check(id, itemId)));
  if (result.error === null) redirect(`/${orgSlug}/crm/${what}s`);
  return result;
}

export async function setTarget(orgSlug: string, input: unknown): Promise<Result<unknown>> {
  const result = await run(orgSlug, (ctx) => reports.setTarget(ctx, check(schema.targetInput, input)));
  refresh();
  return result;
}

/** Your own, or as an admin anyone's. userId null: for everyone; blocks null: back to how it was. */
export async function setHome(orgSlug: string, userId: string | null, blocks: unknown): Promise<Result<unknown>> {
  const { isAdmin } = await crmSession(orgSlug);
  const result = await run(orgSlug, (ctx) => {
    // Before any ready-made report is saved for it.
    if (!isAdmin && userId !== ctx.userId) throw new ApiError(403, "forbidden", "Only admins can do that.");
    return reports.setHome(ctx, check(id.nullable(), userId), check(schema.homeInput.nullable(), blocks));
  });
  refresh();
  return result;
}
