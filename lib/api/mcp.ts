import "server-only";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { authenticate, type ApiContext } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/errors";
import { createGoal, listGoals, updateTarget } from "@/lib/api/goals";
import * as api from "@/lib/api/service";
import { createSprint, listSprints } from "@/lib/api/sprints";
import {
  commentInput,
  createTaskInput,
  fromTemplateInput,
  goalInput,
  id,
  listTasksInput,
  reportInput,
  sprintInput,
  targetInput,
  timeInput,
  updateTaskInput,
} from "@/lib/api/schemas";
import { addChatTools } from "@/lib/chat/mcp";
import { addCrmTools } from "@/lib/crm/mcp";
import { addDesignTools } from "@/lib/design/mcp";
import { resourceMetadataUrl } from "@/lib/api/oauth";
import { APP_NAME } from "@/lib/brand";

const task = { task_id: id };

function buildServer(ctx: ApiContext) {
  const server = new McpServer(
    { name: "getrepair-task-manager", title: APP_NAME, version: "1.0.0" },
    {
      instructions:
        "Tasks live in projects; each project has its own columns (statuses). " +
        "Statuses, labels and people can be given by name or email. " +
        "To work through tasks: get_next_task, do the work, add_comment, complete_task. " +
        "The CRM holds companies, contacts, deals (in pipelines with stages) and activities " +
        "(notes, calls, emails, meetings and follow-ups). Every CRM change is logged. " +
        "Team chat: messages can be sent, not read. " +
        "Design: before making any page, screen, component or marketing design for this workspace, " +
        "call get_brand and follow it, and look at approved designs with get_design. " +
        "Offer to keep the result with save_design.",
    },
  );

  function tool<S extends z.ZodRawShape>(
    kind: "read" | "write",
    name: string,
    description: string,
    shape: S,
    run: (args: z.output<z.ZodObject<S>>) => Promise<unknown>,
  ) {
    // A read-only key isn't offered tools it can't use.
    if (kind === "write" && !ctx.canWrite) return;
    server.registerTool(
      name,
      {
        description,
        inputSchema: z.strictObject(shape),
        annotations: {
          readOnlyHint: kind === "read",
          destructiveHint: name === "archive_task",
          openWorldHint: false,
        },
      },
      async (args: unknown) => {
        try {
          const result = await run(args as z.output<z.ZodObject<S>>);
          return { content: [{ type: "text" as const, text: JSON.stringify(result) }] };
        } catch (e) {
          if (!(e instanceof ApiError)) console.error("mcp:", e);
          const text = e instanceof ApiError ? e.message : "Something went wrong.";
          return { isError: true, content: [{ type: "text" as const, text }] };
        }
      },
    );
  }

  tool("read", "whoami", "The person, workspace and access this connection has.", {}, () =>
    api.getMe(ctx),
  );
  tool("read", "list_projects", "All projects in the workspace.", {}, () => api.listProjects(ctx));
  tool(
    "read",
    "get_project",
    "One project with its columns (statuses) and custom fields.",
    { project_id: id },
    (a) => api.getProject(ctx, a.project_id),
  );
  tool("read", "list_members", "People in the workspace.", {}, () => api.listMembers(ctx));
  tool("read", "list_labels", "Labels that can be put on tasks.", {}, () => api.listLabels(ctx));
  tool("read", "list_tasks", "Find tasks. All filters are optional.", listTasksInput.shape, (a) =>
    api.listTasks(ctx, a),
  );
  tool(
    "read",
    "get_next_task",
    "The most urgent open task, by priority and then due date. Looks at your own tasks unless assignee is given.",
    { project_id: id.optional(), assignee: listTasksInput.shape.assignee },
    async ({ project_id, assignee = "me" }) => {
      const { data } = await api.listTasks(ctx, {
        project_id,
        assignee,
        status: "open",
        sort: "priority",
        limit: 1,
      });
      return data[0] ? api.getTask(ctx, data[0].id) : { task: null, message: "No open tasks left." };
    },
  );
  tool("read", "get_task", "One task with its description, subtasks, checklist, custom fields, sprint and the tasks it waits for.", task, (a) =>
    api.getTask(ctx, a.task_id),
  );
  tool("read", "list_comments", "Comments on a task, oldest first.", {
    ...task,
    limit: listTasksInput.shape.limit,
    offset: listTasksInput.shape.offset,
  }, ({ task_id, ...page }) => api.listComments(ctx, task_id, page));

  tool("read", "list_time", "Time tracked on a task, latest first.", {
    ...task,
    limit: listTasksInput.shape.limit,
    offset: listTasksInput.shape.offset,
  }, ({ task_id, ...page }) => api.listTime(ctx, task_id, page));
  tool(
    "read",
    "get_report",
    "Open, overdue, created and completed tasks and tracked time for a period, in total, per day, person, project and task.",
    reportInput.shape,
    (a) => api.getReport(ctx, a),
  );
  tool(
    "read",
    "list_goals",
    "Goals with their targets, progress in percent and state (on_track, behind, missed, reached, upcoming or empty).",
    {},
    () => listGoals(ctx),
  );
  tool(
    "read",
    "list_sprints",
    "Sprints with their dates, state (current, upcoming or finished) and progress. list_tasks with sprint gives a sprint's tasks.",
    {},
    () => listSprints(ctx),
  );
  tool("read", "list_templates", "Task templates. project_id null means any project.", {}, () =>
    api.listTemplates(ctx),
  );

  tool(
    "write",
    "create_task_from_template",
    "Create a task, with its checklist and subtasks, from a template.",
    { template_id: id, ...fromTemplateInput.shape },
    ({ template_id, ...input }) => api.createFromTemplate(ctx, template_id, input),
  );
  tool("write", "create_goal", "Create a goal with its targets.", goalInput.shape, (a) =>
    createGoal(ctx, a),
  );
  tool(
    "write",
    "update_goal_target",
    "Record how far along a goal's target is. Targets that follow tasks update by themselves.",
    { target_id: id, ...targetInput.shape },
    ({ target_id, ...input }) => updateTarget(ctx, target_id, input),
  );
  tool(
    "write",
    "create_sprint",
    "Create a sprint. Put tasks in it with update_task.",
    sprintInput.shape,
    (a) => createSprint(ctx, a),
  );
  tool(
    "write",
    "log_time",
    "Record time spent on a task, for the key's creator.",
    { ...task, ...timeInput.shape },
    ({ task_id, ...input }) => api.logTime(ctx, task_id, input),
  );
  tool(
    "write",
    "create_task",
    "Create a task, or a subtask when parent_id is given.",
    createTaskInput.shape,
    (a) => api.createTask(ctx, a),
  );
  tool(
    "write",
    "update_task",
    "Change a task. Only the fields you send are changed.",
    { ...task, ...updateTaskInput.shape },
    ({ task_id, ...input }) => api.updateTask(ctx, task_id, input),
  );
  tool("write", "complete_task", "Move a task to its project's Done column.", task, (a) =>
    api.completeTask(ctx, a.task_id),
  );
  tool(
    "write",
    "archive_task",
    "Archive a task and its subtasks. They can be restored in the app for 30 days.",
    task,
    (a) => api.archiveTask(ctx, a.task_id),
  );
  tool(
    "write",
    "add_comment",
    "Comment on a task, optionally notifying members.",
    { ...task, ...commentInput.shape },
    ({ task_id, ...input }) => api.addComment(ctx, task_id, input),
  );
  addCrmTools(tool, ctx);
  addChatTools(tool, ctx);
  addDesignTools(tool, ctx);
  return server;
}

/** Answer one MCP request. Nothing is kept between requests. */
export async function handleMcp(
  request: Request,
  parsedBody: unknown,
  origin: string,
): Promise<Response> {
  let ctx: ApiContext;
  try {
    ctx = await authenticate(request, origin, "mcp");
  } catch (e) {
    const error = e instanceof ApiError ? e : new ApiError(500, "internal_error", "Something went wrong.");
    if (!(e instanceof ApiError)) console.error("mcp:", e);
    return Response.json(
      { jsonrpc: "2.0", id: null, error: { code: -32001, message: error.message } },
      {
        status: error.status,
        // Tells the client where to sign in.
        headers:
          error.status === 401
            ? {
                "WWW-Authenticate": `Bearer ${request.headers.has("authorization") ? 'error="invalid_token", ' : ""}resource_metadata="${resourceMetadataUrl(origin)}"`,
              }
            : undefined,
      },
    );
  }
  const server = buildServer(ctx);
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(request, { parsedBody });
  } finally {
    await server.close();
  }
}
