import "server-only";
import { requireWrite, type ApiContext } from "@/lib/api/auth";
import { ApiError, fromDb, invalid, notFound } from "@/lib/api/errors";

// Links between the CRM's records and other parts of the app (migration 0035).
// Tasks for now; chat gets its own column in crm_links and its own functions here.

const TABLE = { company_id: "crm_companies", contact_id: "crm_contacts", deal_id: "crm_deals" } as const;
type Key = keyof typeof TABLE;
export type RecordRefs = Partial<Record<Key, string>>;
const KEYS = Object.keys(TABLE) as Key[];

export type RecordKind = "company" | "contact" | "deal";
/** A record as seen from the task it's linked to. */
export type LinkedRecord = { link_id: string; type: RecordKind; id: string; name: string };

type Named = { id: string; name: string } | null;
export type LinkRow = { id: string; company: Named; contact: Named; deal: Named };
export const LINK = `id, company:crm_companies(id, name), contact:crm_contacts(id, name), deal:crm_deals(id, name)`;

/** Companies first, then contacts and deals. */
export const shapeLinks = (rows: LinkRow[]): LinkedRecord[] =>
  (["company", "contact", "deal"] as const).flatMap((type) =>
    rows.flatMap((r) => (r[type] ? [{ link_id: r.id, type, ...r[type] }] : [])),
  );

/** What a task is linked to. null until migration 0035 is applied. */
export async function recordsOfTask(ctx: ApiContext, taskId: string): Promise<LinkedRecord[] | null> {
  const { data, error } = await ctx.db
    .from("crm_links")
    .select(LINK)
    .eq("org_id", ctx.orgId)
    .eq("task_id", taskId)
    .order("created_at");
  if (error) {
    const e = fromDb(error);
    if (e.code === "not_configured") return null;
    throw e;
  }
  return shapeLinks(data as unknown as LinkRow[]);
}

/** The records together with those they belong to: a deal's work is also its company's. */
export async function withOwners(ctx: ApiContext, refs: RecordRefs): Promise<[Key, string][]> {
  const all = new Map<string, [Key, string]>();
  for (const key of KEYS) {
    const id = refs[key];
    if (!id) continue;
    const { data, error } = await ctx.db
      .from(TABLE[key] as "crm_deals")
      .select({ company_id: "id", contact_id: "id, company_id", deal_id: "id, company_id, contact_id" }[key])
      .eq("org_id", ctx.orgId)
      .eq("id", id)
      .maybeSingle();
    if (error) throw fromDb(error);
    if (!data) throw invalid(`There is no ${key.slice(0, -3)} with the id ${id} in this workspace.`);
    all.set(id, [key, id]);
    const above = data as { company_id?: string | null; contact_id?: string | null };
    if (above.company_id) all.set(above.company_id, ["company_id", above.company_id]);
    if (above.contact_id) all.set(above.contact_id, ["contact_id", above.contact_id]);
  }
  return [...all.values()];
}

/** Links that are there already are left as they are. */
export async function addLinks(ctx: ApiContext, taskId: string, records: [Key, string][]) {
  for (const [key, id] of records) {
    const record: RecordRefs = { [key]: id };
    const { error } = await ctx.db.from("crm_links").insert({ org_id: ctx.orgId, task_id: taskId, ...record });
    if (error?.code === "42501") throw new ApiError(403, "not_allowed", "Task not found, or you can't change it.");
    if (error && error.code !== "23505") throw fromDb(error);
  }
}

export async function linkTask(ctx: ApiContext, { task_id, ...refs }: { task_id: string } & RecordRefs) {
  requireWrite(ctx);
  const records = await withOwners(ctx, refs);
  if (records.length === 0) throw invalid("Say which company, contact or deal: company_id, contact_id or deal_id.");
  await addLinks(ctx, task_id, records);
  return { task_id, crm: (await recordsOfTask(ctx, task_id)) ?? [] };
}

export async function unlink(ctx: ApiContext, linkId: string) {
  requireWrite(ctx);
  const { data, error } = await ctx.db
    .from("crm_links")
    .delete()
    .eq("org_id", ctx.orgId)
    .eq("id", linkId)
    .select("id");
  if (error?.code === "22P02") throw notFound("Link");
  if (error) throw fromDb(error);
  if (data.length === 0) throw notFound("Link");
  return { id: linkId, deleted: true };
}
