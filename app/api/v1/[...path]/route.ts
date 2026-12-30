import { authenticate, requireWithin } from "@/lib/api/auth";
import { ApiError, notFound } from "@/lib/api/errors";
import { body, query, type Routes } from "@/lib/api/http";
import { openApiDocument } from "@/lib/api/openapi";
import { createGoal, getGoal, listGoals, updateTarget } from "@/lib/api/goals";
import * as api from "@/lib/api/service";
import { createSprint, listSprints } from "@/lib/api/sprints";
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
import { CRM_ROUTES } from "@/lib/crm/routes";
import { siteUrl } from "@/lib/site-url";

const NO_STORE = { "Cache-Control": "no-store" };

// ":id" stands for one path segment. Keep in step with lib/api/openapi.ts.
const ROUTES: Routes = {
  ...CRM_ROUTES,
  me: { GET: api.getMe },
  members: { GET: api.listMembers },
  labels: { GET: api.listLabels },
  projects: { GET: api.listProjects },
  "projects/:id": { GET: (ctx, _, id) => api.getProject(ctx, id) },
  report: { GET: async (ctx, req) => api.getReport(ctx, query(req, reportInput)) },
  goals: {
    GET: listGoals,
    POST: async (ctx, req) => createGoal(ctx, await body(req, goalInput)),
  },
  "goals/:id": { GET: (ctx, _, id) => getGoal(ctx, id) },
  "goal-targets/:id": {
    PATCH: async (ctx, req, id) => updateTarget(ctx, id, await body(req, targetInput)),
  },
  sprints: {
    GET: listSprints,
    POST: async (ctx, req) => createSprint(ctx, await body(req, sprintInput)),
  },
  templates: { GET: api.listTemplates },
  "templates/:id/tasks": {
    POST: async (ctx, req, id) => api.createFromTemplate(ctx, id, await body(req, fromTemplateInput)),
  },
  tasks: {
    GET: async (ctx, req) => api.listTasks(ctx, query(req, listTasksInput)),
    POST: async (ctx, req) => api.createTask(ctx, await body(req, createTaskInput)),
  },
  "tasks/:id": {
    GET: (ctx, _, id) => api.getTask(ctx, id),
    PATCH: async (ctx, req, id) => api.updateTask(ctx, id, await body(req, updateTaskInput)),
    DELETE: (ctx, _, id) => api.archiveTask(ctx, id),
  },
  "tasks/:id/time": {
    GET: async (ctx, req, id) => api.listTime(ctx, id, query(req, pageInput)),
    POST: async (ctx, req, id) => api.logTime(ctx, id, await body(req, timeInput)),
  },
  "tasks/:id/comments": {
    GET: async (ctx, req, id) => api.listComments(ctx, id, query(req, pageInput)),
    POST: async (ctx, req, id) => api.addComment(ctx, id, await body(req, commentInput)),
  },
};

async function handle(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  try {
    const { path } = await params;
    const origin = await siteUrl();
    if (path.join("/") === "openapi.json") return Response.json(openApiDocument(origin));

    const access = await authenticate(request, origin);
    // CRM paths have one more segment in front: crm/deals/:id.
    const idAt = path[0] === "crm" ? 2 : 1;
    const route = ROUTES[path.map((part, i) => (i === idAt ? ":id" : part)).join("/")];
    if (!route) throw notFound("Endpoint");
    const handler = route[request.method];
    if (!handler)
      throw new ApiError(405, "method_not_allowed", `Use ${Object.keys(route).join(" or ")} here.`);
    // Who the key belongs to and the people are for everyone; the rest is of a module.
    const everyone = path[0] === "me" || path[0] === "members";
    const ctx = everyone ? access : requireWithin(access, path[0] === "crm" ? "crm" : "tasks");
    const result = await handler(ctx, request, path[idAt]);
    return Response.json(result, {
      status: request.method === "POST" ? 201 : 200,
      headers: NO_STORE,
    });
  } catch (e) {
    const error =
      e instanceof ApiError ? e : new ApiError(500, "internal_error", "Something went wrong.");
    if (!(e instanceof ApiError)) console.error("api:", e);
    return Response.json(
      { error: { code: error.code, message: error.message } },
      {
        status: error.status,
        headers: error.status === 401 ? { ...NO_STORE, "WWW-Authenticate": "Bearer" } : NO_STORE,
      },
    );
  }
}

export { handle as GET, handle as POST, handle as PATCH, handle as DELETE, handle as PUT };
