import { z } from "zod";
import { APP_NAME } from "@/lib/brand";
import { crmPaths, crmSchemas } from "@/lib/crm/openapi";
import {
  commentInput,
  createTaskInput,
  fromTemplateInput,
  goalInput,
  listTasksInput,
  pageInput,
  reportInput,
  sprintInput,
  targetInput,
  timeInput,
  updateTaskInput,
} from "@/lib/api/schemas";

const schema = (s: z.ZodType) => {
  const json = z.toJSONSchema(s, { io: "input" });
  delete json.$schema;
  return json;
};

const queryParams = (s: z.ZodObject) =>
  Object.entries(s.shape).map(([name, field]) => {
    const { description, ...rest } = schema(field as z.ZodType);
    return { name, in: "query", required: false, description, schema: rest };
  });

const jsonBody = (s: z.ZodType) => ({
  required: true,
  content: { "application/json": { schema: schema(s) } },
});

const object = (properties: Record<string, unknown>) => ({ type: "object", properties });
const string = { type: "string" };
const uuid = { type: "string", format: "uuid" };
const time = { type: "string", format: "date-time" };
const nullable = (s: object) => ({ anyOf: [s, { type: "null" }] });
const list = (items: object, extra = {}) => object({ data: { type: "array", items }, ...extra });
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const count = { type: "integer" };
const rows = (properties: Record<string, unknown>) => ({ type: "array", items: object(properties) });
const reportCounts = { open: count, overdue: count, completed: count, minutes: count };
const nextOffset = { next_offset: nullable({ type: "integer" }) };

const schemas = {
  Person: object({ id: uuid, name: string, email: string }),
  Status: object({ id: uuid, name: string, category: { enum: ["todo", "active", "done"] } }),
  Label: object({ id: uuid, name: string }),
  Project: object({
    id: uuid,
    name: string,
    description: nullable(string),
    parent_id: nullable(uuid),
    visibility: { enum: ["workspace", "private"] },
    created_at: time,
  }),
  LinkedRecord: object({
    link_id: { ...uuid, description: "For DELETE /crm/links/{id}." },
    type: { enum: ["company", "contact", "deal"] },
    id: uuid,
    name: string,
  }),
  Task: object({
    id: uuid,
    title: string,
    project: object({ id: uuid, name: string }),
    parent_id: nullable(uuid),
    status: nullable(ref("Status")),
    priority: { enum: ["none", "low", "medium", "high", "urgent"] },
    type: { enum: ["task", "bug", "feature", "story", "improvement"] },
    assignees: { type: "array", items: ref("Person") },
    labels: { type: "array", items: ref("Label") },
    start_date: nullable({ type: "string", format: "date" }),
    due_date: nullable({ type: "string", format: "date" }),
    archived: { type: "boolean" },
    created_at: time,
    updated_at: time,
    url: string,
    crm: {
      type: "array",
      items: ref("LinkedRecord"),
      description: "What it's linked to in the CRM. In lists only with in_crm, company_id, contact_id or deal_id.",
    },
  }),
  TaskDetail: {
    allOf: [
      ref("Task"),
      object({
        description: string,
        subtasks: { type: "array", items: object({ id: uuid, title: string }) },
        sprint: nullable(object({ id: uuid, name: string })),
        estimate_minutes: nullable({ type: "integer" }),
        tracked_minutes: { type: "integer" },
        checklist: { type: "array", items: object({ title: string, done: { type: "boolean" } }) },
        waiting_on: { type: "array", items: ref("LinkedTask") },
        blocking: { type: "array", items: ref("LinkedTask") },
        custom_fields: {
          type: "object",
          description: "Values by field name; null when empty.",
          additionalProperties: true,
        },
        repeat: nullable(
          object({
            unit: { enum: ["day", "week", "month", "year"] },
            every: { type: "integer" },
            weekdays: { type: "array", items: { type: "integer" } },
            from_completion: { type: "boolean" },
            until: nullable({ type: "string", format: "date" }),
          }),
        ),
      }),
    ],
  },
  LinkedTask: object({ id: uuid, title: string, done: { type: "boolean" } }),
  CustomField: object({
    id: uuid,
    name: string,
    type: { enum: ["text", "number", "date", "checkbox", "url", "select", "multi_select"] },
    options: { type: "array", items: string },
  }),
  Sprint: object({
    id: uuid,
    name: string,
    goal: nullable(string),
    start_date: { type: "string", format: "date" },
    end_date: { type: "string", format: "date" },
    state: { enum: ["current", "upcoming", "finished"] },
    tasks: count,
    done: count,
    estimate_minutes: count,
    done_estimate_minutes: count,
  }),
  Goal: object({
    id: uuid,
    name: string,
    description: nullable(string),
    owner: nullable(object({ id: uuid, name: string })),
    start_date: { type: "string", format: "date" },
    due_date: nullable({ type: "string", format: "date" }),
    archived: { type: "boolean" },
    state: { enum: ["empty", "upcoming", "reached", "missed", "behind", "on_track"] },
    progress: { ...nullable(count), description: "Percent. null without targets." },
    targets: {
      type: "array",
      description: "start, target, current and unit for a number; done for a check; the rest for tasks.",
      items: object({
        id: uuid,
        name: string,
        kind: { enum: ["number", "check", "tasks"] },
        progress: count,
        start: { type: "number" },
        target: { type: "number" },
        current: { type: "number" },
        unit: nullable(string),
        done: { type: "boolean" },
        project_id: nullable(uuid),
        sprint_id: nullable(uuid),
        tasks_done: count,
        tasks: count,
      }),
    },
  }),
  Template: object({
    id: uuid,
    name: string,
    project_id: nullable(uuid),
    has_dates: { type: "boolean" },
  }),
  TimeEntry: object({
    id: uuid,
    user: nullable(ref("Person")),
    started_at: time,
    ended_at: nullable(time),
    minutes: nullable({ type: "integer" }),
    note: nullable(string),
  }),
  Report: object({
    from: string,
    to: string,
    timezone: string,
    totals: object({
      ...reportCounts,
      created: count,
      previous_created: count,
      previous_completed: count,
      previous_minutes: count,
    }),
    days: rows({ day: string, created: count, completed: count, minutes: count }),
    people: rows({ id: nullable(uuid), name: string, ...reportCounts }),
    projects: rows({ id: uuid, name: string, ...reportCounts }),
    tasks: rows({
      id: uuid,
      title: string,
      project_id: uuid,
      minutes: count,
      total_minutes: count,
      estimate_minutes: nullable(count),
    }),
  }),
  Comment: object({ id: uuid, text: string, author: nullable(ref("Person")), created_at: time }),
  ...crmSchemas,
  Error: object({ error: object({ code: string, message: string }) }),
};

const op = (
  operationId: string,
  summary: string,
  result: object,
  extra: Record<string, unknown> = {},
  status = "200",
) => ({
  operationId,
  summary,
  ...extra,
  responses: {
    [status]: { description: "OK", content: { "application/json": { schema: result } } },
    default: {
      description: "Error",
      content: { "application/json": { schema: ref("Error") } },
    },
  },
});

const idParam = { parameters: [{ name: "id", in: "path", required: true, schema: uuid }] };

/** Keep in step with the routes in app/api/v1. */
export function openApiDocument(origin: string) {
  return {
    openapi: "3.1.0",
    info: {
      title: `${APP_NAME} API`,
      version: "1",
      description:
        "Create a key in Settings → Integrations and send it as `Authorization: Bearer grtm_…`.",
    },
    servers: [{ url: `${origin}/api/v1` }],
    security: [{ apiKey: [] }],
    components: {
      securitySchemes: { apiKey: { type: "http", scheme: "bearer" } },
      schemas,
    },
    paths: {
      ...crmPaths({ op, jsonBody, queryParams }),
      "/me": {
        get: op(
          "getMe",
          "The key's owner, workspace and access",
          object({
            user: ref("Person"),
            workspace: object({ id: uuid, name: string, slug: string }),
            access: { enum: ["read", "read_write"] },
          }),
        ),
      },
      "/members": { get: op("listMembers", "Workspace members", list(ref("Person"))) },
      "/labels": { get: op("listLabels", "Labels", list(ref("Label"))) },
      "/projects": { get: op("listProjects", "Projects", list(ref("Project"))) },
      "/projects/{id}": {
        ...idParam,
        get: op("getProject", "A project with its columns and custom fields", {
          allOf: [
            ref("Project"),
            object({
              statuses: { type: "array", items: ref("Status") },
              custom_fields: { type: "array", items: ref("CustomField") },
            }),
          ],
        }),
      },
      "/tasks": {
        get: op(
          "listTasks",
          "Find tasks",
          list(ref("Task"), { total: nullable({ type: "integer" }), ...nextOffset }),
          { parameters: queryParams(listTasksInput) },
        ),
        post: op(
          "createTask",
          "Create a task or subtask",
          ref("TaskDetail"),
          { requestBody: jsonBody(createTaskInput) },
          "201",
        ),
      },
      "/tasks/{id}": {
        ...idParam,
        get: op("getTask", "A task with its description and subtasks", ref("TaskDetail")),
        patch: op("updateTask", "Change a task", ref("TaskDetail"), {
          requestBody: jsonBody(updateTaskInput),
        }),
        delete: op(
          "archiveTask",
          "Archive a task (can be restored in the app for 30 days)",
          object({ id: uuid, archived: { type: "boolean" } }),
        ),
      },
      "/tasks/{id}/time": {
        ...idParam,
        get: op("listTime", "Tracked time, latest first", list(ref("TimeEntry"), nextOffset), {
          parameters: queryParams(pageInput),
        }),
        post: op(
          "logTime",
          "Record time spent",
          ref("TimeEntry"),
          { requestBody: jsonBody(timeInput) },
          "201",
        ),
      },
      "/report": {
        get: op("getReport", "Tasks and tracked time over a period (at most 366 days)", ref("Report"), {
          parameters: queryParams(reportInput),
        }),
      },
      "/goals": {
        get: op("listGoals", "Goals that aren't archived, with their progress", list(ref("Goal"))),
        post: op(
          "createGoal",
          "Create a goal with its targets",
          ref("Goal"),
          { requestBody: jsonBody(goalInput) },
          "201",
        ),
      },
      "/goals/{id}": { ...idParam, get: op("getGoal", "A goal", ref("Goal")) },
      "/goal-targets/{id}": {
        ...idParam,
        patch: op("updateGoalTarget", "Record how far along a target is", ref("Goal"), {
          requestBody: jsonBody(targetInput),
        }),
      },
      "/sprints": {
        get: op("listSprints", "Sprints with their progress", list(ref("Sprint"))),
        post: op(
          "createSprint",
          "Create a sprint",
          ref("Sprint"),
          { requestBody: jsonBody(sprintInput) },
          "201",
        ),
      },
      "/templates": { get: op("listTemplates", "Task templates", list(ref("Template"))) },
      "/templates/{id}/tasks": {
        ...idParam,
        post: op(
          "createTaskFromTemplate",
          "Create a task from a template",
          ref("TaskDetail"),
          { requestBody: jsonBody(fromTemplateInput) },
          "201",
        ),
      },
      "/tasks/{id}/comments": {
        ...idParam,
        get: op("listComments", "Comments, oldest first", list(ref("Comment"), nextOffset), {
          parameters: queryParams(pageInput),
        }),
        post: op(
          "addComment",
          "Comment on a task",
          ref("Comment"),
          { requestBody: jsonBody(commentInput) },
          "201",
        ),
      },
    },
  };
}
