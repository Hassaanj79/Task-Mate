import { z } from "zod";

// Inputs shared by the REST API and the MCP tools. The descriptions end up in
// the OpenAPI document and in what an AI model sees.

const PRIORITY = ["none", "low", "medium", "high", "urgent"] as const;
const TYPE = ["task", "bug", "feature", "story", "improvement"] as const;

// "format" already says it all; the long generated patterns only take up room
// in an AI model's context.
const noPattern = { pattern: undefined };

export const id = z.uuid().meta(noPattern);

const day = z.iso.date().meta({ ...noPattern, description: "YYYY-MM-DD" });
export const person = z.string().min(1).describe('Member id, email address, or "me" (the key\'s creator)');

const taskFields = {
  title: z.string().trim().min(1).max(500),
  description: z.string().max(50_000).nullable().describe("Plain text. null clears it."),
  status: z
    .string()
    .min(1)
    .describe("Column name or id. todo, active or done also work: they pick the first such column."),
  priority: z.enum(PRIORITY),
  type: z.enum(TYPE),
  assignees: z.array(person).max(50).describe("Everyone on the task. Replaces the current list."),
  labels: z
    .array(z.string().min(1))
    .max(50)
    .describe("Names or ids of existing labels. Replaces the current list."),
  start_date: day.nullable(),
  due_date: day.nullable(),
  sprint: z
    .string()
    .min(1)
    .nullable()
    .describe('Sprint name or id, or "current". null takes it out. Not for subtasks: they follow their task.'),
  estimate_minutes: z.number().int().min(1).max(600_000).nullable().describe("Expected work."),
  checklist: z
    .array(z.strictObject({ title: z.string().trim().min(1).max(500), done: z.boolean().optional() }))
    .max(200)
    .describe("Replaces the whole checklist."),
  waiting_on: z
    .array(id)
    .max(50)
    .describe("Ids of tasks that must be finished first. Replaces the current list."),
  custom_fields: z
    .record(
      z.string(),
      z.union([z.string(), z.number(), z.boolean(), z.array(z.string()), z.null()]),
    )
    .describe(
      "Values by field name or id; see the project's custom_fields. Options go by name, dates as YYYY-MM-DD. " +
        "Only the fields sent change; null clears one.",
    ),
  repeat: z
    .strictObject({
      unit: z.enum(["day", "week", "month", "year"]),
      every: z.number().int().min(1).max(365).default(1),
      weekdays: z
        .array(z.number().int().min(1).max(7))
        .max(7)
        .default([])
        .describe("For weeks: 1 = Monday … 7 = Sunday. Empty keeps the same weekday."),
      from_completion: z
        .boolean()
        .default(false)
        .describe("Count from the day it's finished instead of the due date."),
      until: day.nullable().default(null),
    })
    .nullable()
    .describe("Finishing the task creates the next one. Not for subtasks. null stops it."),
};

/** A record of the CRM, which guests don't have. */
const crmRecord = {
  company_id: id.optional().describe("Id of a CRM company."),
  contact_id: id.optional().describe("Id of a CRM contact."),
  deal_id: id.optional().describe("Id of a CRM deal."),
};

export const createTaskInput = z
  .strictObject({
    project_id: id.optional().describe("Required unless parent_id is given."),
    parent_id: id.optional().describe("Creates a subtask of this task."),
    ...z.object(taskFields).partial().shape,
    title: taskFields.title,
    ...crmRecord,
  });

export const updateTaskInput = z.strictObject(taskFields).partial();

export const listTasksInput = z.strictObject({
  project_id: id.optional(),
  parent_id: id.optional().describe("Only subtasks of this task."),
  status: z
    .string()
    .min(1)
    .optional()
    .describe("open (anything not done), todo, active, done, a column id, or, with project_id, a column name."),
  assignee: z.string().min(1).optional().describe('Member id, email address, "me" or "none".'),
  label: z.string().min(1).optional().describe("Label name or id."),
  sprint: z.string().min(1).optional().describe('Sprint name or id, "current" or "none".'),
  priority: z.enum(PRIORITY).optional(),
  type: z.enum(TYPE).optional(),
  due_from: day.optional().describe("Due on or after this day (YYYY-MM-DD)."),
  due_to: day.optional().describe("Due on or before this day (YYYY-MM-DD)."),
  updated_since: z.iso
    .datetime({ offset: true })
    .meta(noPattern)
    .optional()
    .describe("Changed at or after this time, e.g. 2026-01-31T09:00:00Z."),
  q: z.string().trim().min(1).max(200).optional().describe("Text in the title."),
  ...crmRecord,
  in_crm: z.boolean().or(z.stringbool()).optional().describe("true: only tasks linked to the CRM, with what they're linked to."),
  include_archived: z.boolean().or(z.stringbool()).optional(),
  sort: z
    .enum(["newest", "oldest", "updated", "due", "priority"])
    .optional()
    .describe("newest (default), oldest, updated (latest change first), due (soonest first), priority (most urgent first)."),
  limit: z.coerce.number().int().min(1).max(200).optional().describe("Default 50, at most 200."),
  offset: z.coerce.number().int().min(0).optional(),
});

export const pageInput = z.strictObject({
  limit: z.coerce.number().int().min(1).max(200).optional().describe("Default 50, at most 200."),
  offset: z.coerce.number().int().min(0).optional(),
});

export const commentInput = z.strictObject({
  text: z.string().trim().min(1).max(20_000).describe("Plain text."),
  mention: z.array(person).max(50).optional().describe("Members to notify."),
});

export const fromTemplateInput = z.strictObject({
  project_id: id,
  title: z.string().trim().min(1).max(500).optional().describe("Default: the template's title."),
  status: taskFields.status.optional(),
  start_date: day
    .optional()
    .describe("First day of the template's dates; the rest follow. Without it, no dates are set."),
});

export const timeInput = z.strictObject({
  minutes: z.number().int().min(1).max(44_640),
  started_at: z.iso
    .datetime({ offset: true })
    .meta(noPattern)
    .optional()
    .describe("Default: the time ends now."),
  note: z.string().trim().max(500).optional(),
});

export const sprintInput = z.strictObject({
  name: z.string().trim().min(1).max(80),
  goal: z.string().trim().max(1000).optional(),
  start_date: day,
  end_date: day.describe("Last day (YYYY-MM-DD), at most 13 weeks after the first."),
});

const amount = z.number().gt(-1e15).lt(1e15);

export const goalInput = z.strictObject({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5000).optional(),
  owner: person.optional().describe('Member id, email address or "me" (default).'),
  start_date: day.optional().describe("YYYY-MM-DD. Default: today."),
  due_date: day.optional(),
  targets: z
    .array(
      z.strictObject({
        name: z.string().trim().min(1).max(200),
        target: amount.optional().describe("Number to reach."),
        start: amount.optional().describe("Where that number starts. Default 0."),
        unit: z.string().trim().max(20).optional().describe('E.g. "$", "%" or "repairs".'),
        project_id: id.optional().describe("Follow the tasks of this project instead."),
        sprint: z.string().min(1).optional().describe("Or of this sprint (name or id)."),
      }),
    )
    .max(50)
    .optional()
    .describe("How progress is measured; each counts equally. One with only a name is either done or not."),
});

export const targetInput = z.strictObject({
  value: z.union([amount, z.boolean()]).describe("The number it's at now; true or false for one that is done or not."),
  note: z.string().trim().max(2000).optional().describe("Shown in the goal's updates."),
});

export const reportInput = z.strictObject({
  from: day.optional().describe("First day (YYYY-MM-DD). Default: 30 days ending with `to`."),
  to: day.optional().describe("Last day (YYYY-MM-DD). Default: today."),
  project_id: id.optional(),
  person: person.optional(),
  timezone: z.string().min(1).max(64).optional().describe("IANA name. Default: the key owner's."),
});

export type CreateSprint = z.infer<typeof sprintInput>;
export type CreateGoal = z.infer<typeof goalInput>;
export type UpdateTarget = z.infer<typeof targetInput>;
export type ReportInput = z.infer<typeof reportInput>;
export type FromTemplate = z.infer<typeof fromTemplateInput>;
export type LogTime = z.infer<typeof timeInput>;
export type CreateTask = z.infer<typeof createTaskInput>;
export type UpdateTask = z.infer<typeof updateTaskInput>;
export type ListTasks = z.infer<typeof listTasksInput>;
export type CommentBody = z.infer<typeof commentInput>;
export type Page = z.infer<typeof pageInput>;
