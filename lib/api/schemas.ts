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
const person = z.string().min(1).describe('Member id, email address, or "me" (the key\'s creator)');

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
};

export const createTaskInput = z
  .strictObject({
    project_id: id.optional().describe("Required unless parent_id is given."),
    parent_id: id.optional().describe("Creates a subtask of this task."),
    ...z.object(taskFields).partial().shape,
    title: taskFields.title,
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
  priority: z.enum(PRIORITY).optional(),
  due_from: day.optional().describe("Due on or after this day (YYYY-MM-DD)."),
  due_to: day.optional().describe("Due on or before this day (YYYY-MM-DD)."),
  updated_since: z.iso
    .datetime({ offset: true })
    .meta(noPattern)
    .optional()
    .describe("Changed at or after this time, e.g. 2026-01-31T09:00:00Z."),
  q: z.string().trim().min(1).max(200).optional().describe("Text in the title."),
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

export type CreateTask = z.infer<typeof createTaskInput>;
export type UpdateTask = z.infer<typeof updateTaskInput>;
export type ListTasks = z.infer<typeof listTasksInput>;
export type CommentBody = z.infer<typeof commentInput>;
export type Page = z.infer<typeof pageInput>;
