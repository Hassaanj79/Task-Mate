import { z } from "zod";
import { id } from "@/lib/api/schemas";
import { HOME_BLOCKS, LOOK, type HomeBlockType } from "@/lib/crm/home-blocks";
import { BY, HOW, OP, RANGE, READY, SOURCE, TARGET_METRICS, type Op } from "@/lib/crm/query";

// What can be sent for lead routing, workflows, reports, dashboards and targets.

const keys = <K extends string>(record: Record<K, unknown>) => Object.keys(record) as [K, ...K[]];
const name = z.string().trim().min(1, "give it a name").max(80);
const field = z.string().min(1, "choose a field").max(130);
const people = z.array(id).max(200);
const text = z.string().trim().max(5000);
const title = z.string().trim().min(1, "write a title").max(300);
const days = z.number().int().min(0).max(3650);

const rule = z.strictObject({
  field: field.describe("Built-in names, p:<name> for a field in properties, company:<name> for the company's."),
  op: z.enum(keys(OP) as [Op, ...Op[]]),
  value: z.union([z.string().max(500), z.array(z.string().max(500)).max(100)]).optional(),
  or: z.literal(true).optional().describe('With match "mixed": OR stands before this one, else AND. AND binds first.'),
});
export const conditions = z.strictObject({
  match: z.enum(["all", "any", "mixed"]).default("all"),
  rules: z.array(rule).max(30).default([]),
});

export const routeInput = z
  .strictObject({
    entity: z.enum(["lead", "company", "deal"]),
    name,
    enabled: z.boolean().default(true),
    conditions,
    how: z.enum(["turns", "least", "company"]),
    people,
    in_hours: z.boolean().default(false),
  })
  .refine((r) => r.how === "company" || r.people.length > 0, { path: ["people"], message: "choose at least one person" });

const trigger = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("added") }),
  z.strictObject({ type: z.literal("changed"), fields: z.array(field).max(50) }),
  z.strictObject({ type: z.literal("quiet"), days: days.min(1) }),
  z.strictObject({ type: z.literal("stage"), days: days.min(1) }),
  z.strictObject({ type: z.literal("date"), field, days: z.number().int().min(-3650).max(3650) }),
]);
const who = z.union([z.enum(["owner", "admins", "team", ""]), id]);
const step = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("assign"),
    how: z.enum(["turns", "least", "company"]),
    people,
    only_empty: z.boolean().optional(),
    in_hours: z.boolean().optional(),
  }),
  z.strictObject({ type: z.literal("set"), field, value: z.union([z.string().max(10_000), z.number(), z.boolean(), z.null()]) }),
  z.strictObject({ type: z.literal("followup"), title, text: text.optional(), who, days }),
  z.strictObject({
    type: z.literal("task"),
    project_id: z.uuid("choose a project"),
    title,
    text: text.optional(),
    who,
    days: days.optional(),
    priority: z.enum(["none", "low", "medium", "high", "urgent"]).optional(),
  }),
  z.strictObject({
    type: z.literal("deal"),
    stage_id: z.uuid("choose a stage"),
    title: z.string().trim().max(300),
    amount: z.string().regex(/^(\d{1,12}(\.\d{1,2})?)?$/, "give the amount as a number").optional(),
  }),
  z.strictObject({ type: z.literal("note"), text: text.min(1, "write something") }),
  z.strictObject({ type: z.literal("tell"), who, text: text.min(1, "write something") }),
  z
    .strictObject({ type: z.literal("wait"), days, hours: z.number().int().min(0).max(23) })
    .refine((w) => w.days + w.hours > 0, "wait at least an hour"),
  z.strictObject({ type: z.literal("check"), conditions }),
]);
export const workflowInput = z.strictObject({
  name,
  entity: z.enum(["contact", "company", "deal"]),
  trigger,
  conditions,
  steps: z.array(step).min(1, "add at least one step").max(30),
  enabled: z.boolean(),
  once: z.boolean(),
  recheck: z.boolean(),
});

const grouping = z.strictObject({ field, by: z.enum(keys(BY)).optional().describe("For dates.") });
export const reportDef = z
  .strictObject({
    source: z.enum(keys(SOURCE)),
    measure: z.strictObject({ how: z.enum(keys(HOW)), field: field.optional() }),
    group: grouping.nullish(),
    split: grouping.nullish(),
    conditions: conditions.optional(),
    period: z.strictObject({ field, range: z.enum(keys(RANGE)).nullish() }).nullish(),
    chart: z.enum(["auto", "bar", "line", "pie", "table", "number"]).optional(),
  })
  .refine((d) => d.measure.how === "count" || d.measure.how === "win_rate" || d.measure.field, {
    path: ["measure"],
    message: "choose what to add up",
  });
const sharing = {
  shared: z.enum(["me", "people", "team"]),
  people,
  can_edit: z.boolean(),
};
export const reportInput = z.strictObject({ name, definition: reportDef });
export const shareInput = z
  .strictObject(sharing)
  .refine((s) => s.shared !== "people" || s.people.length > 0, { path: ["people"], message: "choose at least one person" });
export const dashboardInput = z.strictObject({ name });
export const itemsInput = z.array(z.strictObject({ report_id: id, width: z.number().int().min(1).max(4) })).max(30);
const width = z.number().int().min(1).max(4);
// Left out: the way it comes.
const show = z.enum(keys(LOOK)).optional();
export const homeInput = z
  .array(
    z.union([
      z.strictObject({ type: z.enum(Object.keys(HOME_BLOCKS) as [HomeBlockType, ...HomeBlockType[]]), width, show }),
      z.strictObject({ type: z.literal("report"), report_id: id, width, show }),
      // A ready-made report, saved when the page is.
      z.strictObject({ type: z.literal("ready"), key: z.enum(READY.map((r) => r.key) as [string, ...string[]]), width, show }),
    ]),
  )
  .max(30, "that is too much for one page");
export const performanceInput = z.strictObject({
  range: z.enum(keys(RANGE)).default("this_month"),
});
export const targetInput = z.strictObject({
  user_id: id.nullable(),
  metric: z.enum(TARGET_METRICS as [(typeof TARGET_METRICS)[number], ...(typeof TARGET_METRICS)[number][]]),
  amount: z.number().min(0).max(999_999_999),
});

export type RouteInput = z.infer<typeof routeInput>;
export type WorkflowInput = z.infer<typeof workflowInput>;
export type ReportInput = z.infer<typeof reportInput>;
export type ShareInput = z.infer<typeof shareInput>;
export type HomeInput = z.infer<typeof homeInput>;
