import { queryFields, READY, type Chart, type ReportDef } from "@/lib/crm/query";
import type { CrmField, CrmReport, HomeBlock } from "@/lib/crm/types";

// What people can put on the CRM's home page, and the ways each can be shown.

export type Look = Exclude<Chart, "auto"> | "list";
export const LOOK: Record<Look, string> = {
  number: "Number", bar: "Bars", line: "Line", pie: "Pie", table: "Table", list: "List",
};

type Block = {
  name: string;
  width: number;
  /** The first one is how it's shown unless someone chose another. */
  looks: Look[];
  /** For the other looks: the numbers behind it, what they are, and where all of them are. */
  chart?: { def: ReportDef; note: string; path: string; /** The note under a single number. */ total?: string; title?: string };
};
const def = (key: string) => READY.find((r) => r.key === key)!.def;
const followUps: Block["chart"] = {
  def: {
    source: "activity", measure: { how: "count" }, group: { field: "due_date", by: "week" },
    conditions: {
      match: "all",
      rules: [{ field: "type", op: "is", value: "task" }, { field: "person", op: "is", value: "me" }, { field: "state", op: "is_not", value: "done" }],
    },
  },
  note: "To do, by due date",
  total: "To do",
  path: "/activities?done=false&owner=me",
};
const newLeads: Block["chart"] = {
  def: { source: "lead", measure: { how: "count" }, group: { field: "created_at", by: "day" }, period: { field: "created_at", range: "last_7" } },
  note: "Last 7 days",
  path: "/leads",
};
const byStage: Block["chart"] = { def: def("by_stage"), note: "Open deals", path: "/deals" };

export const HOME_BLOCKS = {
  followups_due: { name: "My follow-ups due", width: 1, looks: ["number", "bar", "line", "table"], chart: followUps },
  new_leads: { name: "New leads", width: 1, looks: ["number", "bar", "line", "table"], chart: newLeads },
  open_deals: { name: "Open deals", width: 1, looks: ["number", "bar", "pie", "table"], chart: { ...byStage, note: "By stage" } },
  likely_income: {
    name: "Likely income", width: 1, looks: ["number", "bar", "line", "table"],
    chart: { def: def("forecast"), note: "By expected closing month", path: "/performance" },
  },
  my_followups: { name: "My follow-ups", width: 2, looks: ["list", "number", "bar", "line", "table"], chart: followUps },
  newest_leads: { name: "Newest leads", width: 2, looks: ["list", "number", "bar", "line", "table"], chart: newLeads },
  pipelines: { name: "Deals by stage, per pipeline", width: 2, looks: ["bar", "pie", "table"], chart: { ...byStage, title: "Deals by stage" } },
  latest_changes: { name: "Latest changes", width: 2, looks: ["list"] },
} satisfies Record<string, Block>;
export type HomeBlockType = keyof typeof HOME_BLOCKS;
export const blockOf = (type: HomeBlockType): Block => HOME_BLOCKS[type];
/** The standard home page has all of them. */
export const STANDARD_HOME: HomeBlock[] = (Object.keys(HOME_BLOCKS) as HomeBlockType[]).map((type) => ({ type, width: HOME_BLOCKS[type].width }));

/** A block while someone is putting the page together: a ready-made report isn't saved yet. */
export type DraftBlock = HomeBlock | { type: "ready"; key: string; width: number; show?: Look };
export const keyOf = (b: DraftBlock) => (b.type === "report" ? b.report_id : b.type === "ready" ? `ready:${b.key}` : b.type);

/** How a report can be shown, given what it counts by. */
export function reportLooks(d: ReportDef, rows: CrmField[]): Look[] {
  if (!d.group) return ["number"];
  const dated = queryFields(d.source, rows).find((f) => f.key === d.group!.field)?.kind === "date";
  const adds = d.measure.how === "count" || d.measure.how === "sum";
  // Averages split up can't be drawn on top of each other.
  if (d.split && !adds && !dated) return ["number", "table"];
  return ["number", ...(dated && d.split ? [] : ["bar" as const]), ...(dated ? ["line" as const] : adds && !d.split ? ["pie" as const] : []), "table"];
}

export type HomeChart = { title: string; note?: string; path: string; def: ReportDef };
/** What to draw for a block, or null if it's shown the way it is by default, or gone. */
export function chartOf(b: DraftBlock, reports: Map<string, CrmReport>): HomeChart | null {
  if (b.type === "report" || b.type === "ready") {
    const report = b.type === "report" ? reports.get(b.report_id) : undefined;
    const ready = b.type === "ready" ? READY.find((r) => r.key === b.key) : undefined;
    const d = report?.definition ?? ready?.def;
    return d ? { title: (report ?? ready)!.name, path: report ? `/reports/${report.id}` : "/reports", def: as(d, b.show) } : null;
  }
  const { name, looks, chart } = blockOf(b.type);
  if (!chart || !b.show || b.show === looks[0] || !looks.includes(b.show)) return null;
  return { title: chart.title ?? name, note: b.show === "number" ? chart.total : chart.note, path: chart.path, def: as(chart.def, b.show) };
}
function as(d: ReportDef, look?: Look): ReportDef {
  const chart = look && look !== "list" ? look : d.chart;
  // One number needs no groups, and is then compared with the period before.
  return chart === "number" ? { ...d, chart, group: null, split: null } : { ...d, chart };
}
/** The same numbers serve every look but the single number. */
export const resultKey = (b: DraftBlock, chart: HomeChart) => `${keyOf(b)}${chart.def.chart === "number" ? ":number" : ""}`;

/** How wide a block is on a dashboard or the home page: out of four columns, or two on smaller screens. */
export const SPAN: Record<number, string> = {
  1: "col-span-1", 2: "col-span-2", 3: "col-span-2 xl:col-span-3", 4: "col-span-2 xl:col-span-4",
};
