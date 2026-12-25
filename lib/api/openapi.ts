import { z } from "zod";
import { APP_NAME } from "@/lib/brand";
import {
  commentInput,
  createTaskInput,
  listTasksInput,
  pageInput,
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
  }),
  TaskDetail: {
    allOf: [
      ref("Task"),
      object({
        description: string,
        subtasks: { type: "array", items: object({ id: uuid, title: string }) },
      }),
    ],
  },
  Comment: object({ id: uuid, text: string, author: nullable(ref("Person")), created_at: time }),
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
        get: op("getProject", "A project with its columns", {
          allOf: [ref("Project"), object({ statuses: { type: "array", items: ref("Status") } })],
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
