import "server-only";
import { requireWrite, type ApiContext } from "@/lib/api/auth";
import { ApiError, notFound } from "@/lib/api/errors";
import { UUID } from "@/lib/api/service";
import { timezoneOf } from "@/lib/crm/automation";
import type { HomeInput, ReportInput, ShareInput } from "@/lib/crm/build-schemas";
import { ACTIVITY, KIND, LIFECYCLE } from "@/lib/crm/labels";
import {
  bucketName, bucketOf, nextBucket, queryFields, rangeDays, READY, READY_DASHBOARDS, unitOf,
  type By, type Grouping, type Range, type ReportDef, type TargetMetric, type Unit,
} from "@/lib/crm/query";
import { crmError, fieldRows, findPerson, listPipelines, members, ok } from "@/lib/crm/service";
import type { CrmDashboard, CrmDashboardItem, CrmHome, CrmReport, CrmTarget, HomeBlock, Performance } from "@/lib/crm/types";
import { dayKey } from "@/lib/dates";

// Custom reports, dashboards, targets and each person's performance. Numbers
// come from the database, running as whoever asks.

/** The day it is somewhere, as YYYY-MM-DD. */
export const todayIn = (timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());

export type Cell = { key: string | null; label: string; v: number | null; n: number };
export type ReportResult = {
  unit: Unit;
  /** Of everything together. */
  total: { v: number | null; n: number };
  /** The same for the period before; null when there is none. */
  before: number | null;
  /** In time order for dates, by stage for stages, or else the biggest first. */
  groups: (Cell & { parts: (number | null)[] })[];
  /** With a split: what the parts of each group are. */
  series: { key: string | null; label: string }[];
  /** Set when the groups are periods. */
  by: By | null;
  days: { from: string; to: string } | null;
};
/** Set on a dashboard, for all its reports. */
export type Override = { range?: Range; owner?: string };

/** Read once for all the reports of a page. */
const known = new WeakMap<ApiContext, ReturnType<typeof readBasics>>();
const readBasics = (ctx: ApiContext) => Promise.all([listPipelines(ctx), members(ctx), fieldRows(ctx), timezoneOf(ctx)]);
function basics(ctx: ApiContext) {
  let found = known.get(ctx);
  if (!found) known.set(ctx, (found = readBasics(ctx)));
  return found;
}

const MAX_BUCKETS = 400;
const MAX_SERIES = 6;
const OTHER = "\u0000other";

const word: Record<string, Record<string, string>> = {
  lifecycle: LIFECYCLE,
  stage_kind: KIND,
  activity: ACTIVITY,
  followup: { open: "To do", late: "Late", done: "Done" },
  yesno: { true: "Yes", false: "No" },
};

export async function runReport(ctx: ApiContext, def: ReportDef, over: Override = {}): Promise<ReportResult> {
  const [[{ data: pipelines }, people, rows, zone], owner] = await Promise.all([
    basics(ctx), over.owner ? findPerson(ctx, over.owner) : null,
  ]);
  const fields = queryFields(def.source, rows);
  const today = todayIn(zone);
  // A report without a period is about now, whatever period the dashboard shows.
  const range = (def.period?.range && over.range) || def.period?.range;
  const days = range ? rangeDays(range, today) : null;
  const ask = async (d: object, when = days) => {
    const { data, error } = await ctx.db.rpc("crm_report", {
      p_org: ctx.orgId,
      p_def: { ...def, ...d, ...(owner && { owner }), period: when && { field: def.period!.field, from: when.from, to: when.to } },
      p_tz: zone,
    });
    if (error) throw crmError(error);
    return data.map((r) => ({ ...r, v: r.v === null ? null : Number(r.v), n: Number(r.n) }));
  };
  const alone = { group: null, split: null };
  const [all, whole, before] = await Promise.all([
    def.group ? ask({}) : [],
    ask(alone),
    days && !def.group ? ask(alone, { ...days, ...days.before }) : null,
  ]);

  const stages = pipelines.flatMap((p) => p.stages.map((s) => ({ ...s, pipeline: p.name })));
  const names = new Map<string, string>([
    ...people.map((p) => [p.id, p.name] as const),
    ...pipelines.map((p) => [p.id, p.name] as const),
    ...stages.map((s) => [
      s.id,
      stages.filter((x) => x.name === s.name).length > 1 ? `${s.name} (${s.pipeline})` : s.name,
    ] as const),
  ]);
  const label = (g: Grouping, key: string | null) => {
    if (key === null) return g.field === "owner_id" ? "No owner" : "Not set";
    if (key === OTHER) return "Other";
    const kind = fields.find((f) => f.key === g.field)?.kind;
    if (g.by || kind === "date") return bucketName(key, g.by ?? "month");
    if (kind === "person") return names.get(key) ?? "Former member";
    return names.get(key) ?? word[kind ?? ""]?.[key] ?? key;
  };
  const byOf = (g?: Grouping | null) => (g && fields.find((f) => f.key === g.field)?.kind === "date" ? (g.by ?? "month") : null);
  const order = new Map([...stages.map((s) => s.id), "open", "late", "won", "done", "lost"].map((k, i) => [k, i]));
  const adds = def.measure.how === "count" || def.measure.how === "sum";
  const sort = (list: Cell[], by: By | null) =>
    list.sort((a, b) => {
      if (by) return (a.key ?? "9").localeCompare(b.key ?? "9");
      const [x, y] = [order.get(a.key ?? ""), order.get(b.key ?? "")];
      if (x !== undefined || y !== undefined) return (x ?? 1e9) - (y ?? 1e9);
      return (b.v ?? -1) - (a.v ?? -1) || a.label.localeCompare(b.label);
    });
  const collect = (part: "g" | "s", g: Grouping): Cell[] => {
    const cells = new Map<string | null, Cell>();
    for (const r of all) {
      const c = cells.get(r[part]) ?? { key: r[part], label: label(g, r[part]), v: 0, n: 0 };
      c.v = (c.v ?? 0) + (r.v ?? 0);
      c.n += r.n;
      cells.set(r[part], c);
    }
    return [...cells.values()];
  };

  let groups: ReportResult["groups"] = [];
  let series: Cell[] = [];
  const by = byOf(def.group);
  if (def.group) {
    // Sums of averages mean nothing, so those are asked for again without the split.
    const plain = def.split && !adds ? await ask({ split: null }) : null;
    let cells = plain
      ? plain.map((r) => ({ key: r.g, label: label(def.group!, r.g), v: r.v, n: r.n }))
      : collect("g", def.group).map((c) => (def.split ? c : { ...c, v: all.find((r) => r.g === c.key)?.v ?? null }));
    if (by) cells = fill(cells, by, days, adds);
    cells = sort(cells, by);
    if (def.split) {
      const all_series = sort(collect("s", def.split), byOf(def.split));
      if (all_series.length > MAX_SERIES) {
        const kept = [...all_series].sort((a, b) => b.n - a.n).slice(0, MAX_SERIES);
        series = all_series.filter((s) => kept.includes(s));
        if (adds) series.push({ key: OTHER, label: "Other", v: 0, n: 0 });
      } else series = all_series;
    }
    const shown = new Set(series.map((s) => s.key));
    groups = cells.map((c) => ({
      ...c,
      parts: series.map((s) => {
        const found = all.filter((r) => r.g === c.key && (s.key === OTHER ? !shown.has(r.s) : r.s === s.key));
        return found.length === 0 ? (adds ? 0 : null) : found.reduce((n, r) => n + (r.v ?? 0), 0);
      }),
    }));
  }
  return {
    unit: unitOf(def, fields),
    total: whole[0] ? { v: whole[0].v, n: whole[0].n } : { v: 0, n: 0 },
    before: before ? (before[0]?.v ?? null) : null,
    groups,
    series: series.map(({ key, label }) => ({ key, label })),
    by,
    days: days && { from: days.from, to: days.to },
  };
}

/** Periods without records, so a gap looks like one. */
function fill(cells: Cell[], by: By, days: { from: string; to: string } | null, adds: boolean): Cell[] {
  const have = new Map(cells.map((c) => [c.key, c]));
  const known = cells.flatMap((c) => c.key ?? []).sort();
  const first = days ? bucketOf(days.from, by) : known[0];
  const last = days ? bucketOf(days.to, by) : known[known.length - 1];
  if (!first || !last) return cells;
  const from = known[0] && known[0] < first ? known[0] : first;
  const out: Cell[] = [];
  for (let k = from; k <= last; k = nextBucket(k, by)) {
    if (out.length >= MAX_BUCKETS) return cells;
    out.push(have.get(k) ?? { key: k, label: bucketName(k, by), v: adds ? 0 : null, n: 0 });
  }
  const rest = cells.filter((c) => c.key === null || c.key > last);
  return [...out, ...rest];
}

/** The records behind a number. */
export async function reportRecords(
  ctx: ApiContext, def: ReportDef, at: { g?: string | null; s?: string | null }, over: Override = {}, limit = 200,
) {
  const [zone, people, owner] = await Promise.all([timezoneOf(ctx), members(ctx), over.owner ? findPerson(ctx, over.owner) : null]);
  const range = (def.period?.range && over.range) || def.period?.range;
  const days = range ? rangeDays(range, todayIn(zone)) : null;
  const { data, error } = await ctx.db.rpc("crm_report_records", {
    p_org: ctx.orgId,
    p_def: { ...def, ...(owner && { owner }), period: days && { field: def.period!.field, from: days.from, to: days.to } },
    p_at: at, p_tz: zone, p_limit: limit,
  });
  if (error) throw crmError(error);
  const names = new Map(people.map((p) => [p.id, p.name]));
  return data.map(({ owner_id, ...r }) => ({
    ...r,
    v: r.v === null ? null : Number(r.v),
    name: r.name || "No text",
    owner: owner_id ? (names.get(owner_id) ?? "Former member") : null,
    at: dayKey(r.at),
  }));
}

// ---- Saved reports and dashboards ----

export async function listReports(ctx: ApiContext): Promise<{ data: CrmReport[] }> {
  return { data: ok(await ctx.db.from("crm_reports").select("*").eq("org_id", ctx.orgId).order("name")) };
}
export async function listDashboards(ctx: ApiContext): Promise<{ data: CrmDashboard[] }> {
  return { data: ok(await ctx.db.from("crm_dashboards").select("*").eq("org_id", ctx.orgId).order("created_at")) };
}

async function get<T>(ctx: ApiContext, table: "crm_reports" | "crm_dashboards", id: string, what: string): Promise<T> {
  if (!UUID.test(id)) throw notFound(what);
  const { data, error } = await ctx.db.from(table as "crm_reports").select("*").eq("org_id", ctx.orgId).eq("id", id).maybeSingle();
  if (error) throw crmError(error);
  if (!data) throw notFound(what);
  return data as T;
}
export const getReport = (ctx: ApiContext, id: string) => get<CrmReport>(ctx, "crm_reports", id, "Report");

export async function getDashboard(ctx: ApiContext, id: string) {
  const [dashboard, items] = await Promise.all([
    get<CrmDashboard>(ctx, "crm_dashboards", id, "Dashboard"),
    UUID.test(id)
      ? ctx.db.from("crm_dashboard_items").select("*, report:crm_reports(*)").eq("dashboard_id", id).order("position").then(ok)
      : [],
  ]);
  return { ...dashboard, items: items as unknown as (CrmDashboardItem & { report: CrmReport })[] };
}

/** What this person may do with something shared. The database has the same rules. */
export function rightsOn(item: Pick<CrmReport, "created_by" | "shared" | "people" | "can_edit">, me: string, isAdmin: boolean, canEdit: boolean) {
  const mine = item.created_by === me;
  // Who may only view the CRM changes nothing in it, not even what was theirs.
  if (!canEdit) return { mine, manage: false, edit: false };
  const manage = mine || (isAdmin && item.shared !== "me");
  const given = item.shared === "team" || (item.shared === "people" && item.people.includes(me));
  return { mine, manage, edit: manage || (given && item.can_edit) };
}

export async function saveReport(ctx: ApiContext, id: string | null, input: ReportInput): Promise<{ id: string }> {
  requireWrite(ctx);
  await runReport(ctx, input.definition); // says what's wrong with it, if anything
  if (!id) return ok(await ctx.db.from("crm_reports").insert({ org_id: ctx.orgId, ...input }).select("id").single());
  const done = ok(await ctx.db.from("crm_reports").update(input).eq("org_id", ctx.orgId).eq("id", id).select("id"));
  if (done.length === 0) throw new ApiError(403, "forbidden", "You can't change this report.");
  return done[0];
}

export async function createDashboard(ctx: ApiContext, name: string, ready?: keyof typeof READY_DASHBOARDS): Promise<{ id: string }> {
  requireWrite(ctx);
  const { id } = ok(await ctx.db.from("crm_dashboards").insert({ org_id: ctx.orgId, name }).select("id").single());
  const items = ready ? READY_DASHBOARDS[ready].items : [];
  if (items.length > 0) {
    const made = ok(
      await ctx.db.from("crm_reports")
        .insert(items.map((r) => ({ org_id: ctx.orgId, name: r.name, definition: r.def }))).select("id, name"),
    );
    const byName = new Map(made.map((r) => [r.name, r.id]));
    ok(
      await ctx.db.from("crm_dashboard_items")
        .insert(items.map((r, i) => ({ dashboard_id: id, report_id: byName.get(r.name)!, position: i, width: r.width }))).select("report_id"),
    );
  }
  return { id };
}

export async function renameDashboard(ctx: ApiContext, id: string, name: string) {
  requireWrite(ctx);
  if (ok(await ctx.db.from("crm_dashboards").update({ name }).eq("org_id", ctx.orgId).eq("id", id).select("id")).length === 0)
    throw new ApiError(403, "forbidden", "You can't change this dashboard.");
}

/** Puts exactly these reports on a dashboard, in this order. */
export async function setItems(ctx: ApiContext, id: string, items: { report_id: string; width: number }[]) {
  requireWrite(ctx);
  const before = (await getDashboard(ctx, id)).items;
  const refused = new ApiError(403, "forbidden", "You can't change this dashboard.");
  const kept = new Set(items.map((i) => i.report_id));
  const gone = before.filter((b) => !kept.has(b.report_id)).map((b) => b.report_id);
  if (gone.length > 0) {
    const done = ok(
      await ctx.db.from("crm_dashboard_items").delete().eq("dashboard_id", id).in("report_id", gone).select("report_id"),
    );
    if (done.length < gone.length) throw refused;
  }
  await Promise.all(
    items.map(async ({ report_id, width }, position) => {
      const old = before.find((b) => b.report_id === report_id);
      if (!old) {
        ok(await ctx.db.from("crm_dashboard_items").insert({ dashboard_id: id, report_id, position, width }).select("report_id"));
        return;
      }
      if (old.position === position && old.width === width) return;
      const done = ok(
        await ctx.db.from("crm_dashboard_items").update({ position, width }).eq("dashboard_id", id).eq("report_id", report_id).select("report_id"),
      );
      if (done.length === 0) throw refused;
    }),
  );
}

export async function share(ctx: ApiContext, kind: "report" | "dashboard", id: string, input: ShareInput) {
  requireWrite(ctx);
  const { data, error } = await ctx.db.rpc("share_crm_item", {
    p_kind: kind, p_id: id, p_shared: input.shared, p_people: input.shared === "people" ? input.people : [], p_can_edit: input.can_edit,
  });
  if (error) throw crmError(error);
  if (!data) throw new ApiError(403, "forbidden", `Only whoever made this ${kind} can share it.`);
}

export async function removeShared(ctx: ApiContext, kind: "report" | "dashboard", id: string) {
  requireWrite(ctx);
  const table = kind === "report" ? "crm_reports" : "crm_dashboards";
  if (ok(await ctx.db.from(table as "crm_reports").delete().eq("org_id", ctx.orgId).eq("id", id).select("id")).length === 0)
    throw new ApiError(403, "forbidden", `You can't delete this ${kind}.`);
}

// ---- The home page ----

/** own: people can make their own, which takes migration 0036. */
export async function listHomes(ctx: ApiContext): Promise<{ homes: Pick<CrmHome, "user_id" | "blocks">[]; own: boolean }> {
  const { data, error } = await ctx.db.from("crm_homes").select("user_id, blocks, given").eq("org_id", ctx.orgId);
  if (!error) return { homes: data, own: true };
  if (error.code !== "42703") throw crmError(error);
  return { homes: ok(await ctx.db.from("crm_homes").select("user_id, blocks").eq("org_id", ctx.orgId)), own: false };
}
/** For one person, or with null for everyone who hasn't got their own. No blocks: back to how it was. */
export async function setHome(ctx: ApiContext, userId: string | null, input: HomeInput | null) {
  requireWrite(ctx);
  const blocks =
    input &&
    (await Promise.all(
      input.map(async (b): Promise<HomeBlock> => {
        if (b.type !== "ready") return b;
        const { name, def } = READY.find((r) => r.key === b.key)!;
        return { type: "report", report_id: (await saveReport(ctx, null, { name, definition: def })).id, width: b.width, ...(b.show && { show: b.show }) };
      }),
    ));
  const { error } = await ctx.db.rpc("set_crm_home", { p_org: ctx.orgId, p_user: userId, p_blocks: blocks });
  if (error) throw crmError(error);
}

// ---- Performance ----

export type PersonPerformance = Performance & { name: string; targets: Partial<Record<TargetMetric, number>> };

/** Everyone's work and results in a period, the one before it, and the targets for it. */
export async function getPerformance(ctx: ApiContext, { range = "this_month" }: { range?: Range } = {}) {
  const [zone, people, targets] = await Promise.all([
    timezoneOf(ctx), members(ctx),
    ctx.db.from("crm_targets").select("*").eq("org_id", ctx.orgId).then(ok) as Promise<CrmTarget[]>,
  ]);
  const days = rangeDays(range, todayIn(zone));
  const ask = async ({ from, to }: { from: string; to: string }) =>
    ok(await ctx.db.rpc("crm_performance", { p_org: ctx.orgId, p_from: from, p_to: to, p_tz: zone })).map(
      (r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, k === "user_id" || v === null ? v : Number(v)])) as unknown as Performance,
    );
  const [now, before] = await Promise.all([ask(days), ask(days.before)]);
  const names = new Map(people.map((p) => [p.id, p.name]));
  // Targets are per month: a quarter has three.
  const targetsOf = (user: string | null) =>
    days.months === 0 ? {} : Object.fromEntries(targets.filter((t) => t.user_id === user).map((t) => [t.metric, Number(t.amount) * days.months]));
  const none: Omit<Performance, "user_id"> = {
    new_leads: 0, answered: 0, response_hours: null, calls: 0, emails: 0, meetings: 0, notes: 0, followups_done: 0, followups_late: 0,
    deals_added: 0, won: 0, lost: 0, won_amount: 0, cycle_days: null, open_deals: 0, open_amount: 0,
  };
  const idle = people.filter((p) => p.access.crm === "edit" && !now.some((r) => r.user_id === p.id)).map((p) => ({ user_id: p.id, ...none }));
  return {
    range, from: days.from, to: days.to, months: days.months,
    people: [...now, ...idle]
      .map((r): PersonPerformance => ({
        ...r,
        name: r.user_id ? (names.get(r.user_id) ?? "Former member") : "Nobody",
        targets: r.user_id ? targetsOf(r.user_id) : {},
      }))
      .sort((a, b) => b.won_amount - a.won_amount || b.won - a.won || b.new_leads - a.new_leads || a.name.localeCompare(b.name)),
    before,
    team_targets: targetsOf(null) as Partial<Record<TargetMetric, number>>,
    targets,
  };
}

/** 0 takes the target away. */
export async function setTarget(ctx: ApiContext, input: { user_id: string | null; metric: TargetMetric; amount: number }) {
  requireWrite(ctx);
  let old = ctx.db.from("crm_targets").delete().eq("org_id", ctx.orgId).eq("metric", input.metric);
  old = input.user_id ? old.eq("user_id", input.user_id) : old.is("user_id", null);
  ok(await old.select("id"));
  if (input.amount > 0) ok(await ctx.db.from("crm_targets").insert({ org_id: ctx.orgId, ...input }).select("id"));
}
