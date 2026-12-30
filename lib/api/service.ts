import "server-only";
import { requireWrite, within, type ApiContext } from "@/lib/api/auth";
import { accessOf, MODULES } from "@/lib/rbac";
import { ApiError, fromDb, invalid, notFound } from "@/lib/api/errors";
import type {
  CommentBody,
  CreateTask,
  FromTemplate,
  ListTasks,
  LogTime,
  Page,
  ReportInput,
  UpdateTask,
} from "@/lib/api/schemas";
import { findSprints } from "@/lib/api/sprints";
import { applyDetails, listFields, loadDetails, planDetails } from "@/lib/api/task-details";
import { addLinks, LINK, recordsOfTask, shapeLinks, withOwners, type LinkRow } from "@/lib/crm/links";
import { emitEvent, type TriggerType } from "@/lib/automation/engine";
import { POSITION_STEP } from "@/lib/constants";
import {
  emailTaskChanges,
  emailTaskCreated,
  emailTaskComment,
  snapshotTasks,
} from "@/lib/email/task-emails";
import { addDays, dayKey, dayToTimestamp } from "@/lib/dates";
import { displayName } from "@/lib/format";
import { taskHref } from "@/lib/links";
import { plainToRichText, richTextToPlain } from "@/lib/richtext";
import { completeStatusId, openStatusId } from "@/lib/status";
import type { ReportCounts } from "@/lib/reports";
import type { OrganizationMember, RichText, StatusCategory, Task, TaskStatus } from "@/lib/database.types";

// What the REST API and the MCP server can do. Every query runs under RLS as
// the key's creator and is limited to the key's workspace.

export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const isId = (s: string) => UUID.test(s);
export const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

type Result<T> = { data: T; error: { code?: string; message: string } | null };
export function must<T>({ data, error }: Result<T>): NonNullable<T> {
  if (error) throw fromDb(error);
  return data as NonNullable<T>;
}

type Person = { id: string; full_name: string | null; email: string };
const PERSON = "id, full_name, email";
const shapePerson = (p: Person) => ({ id: p.id, name: displayName(p), email: p.email });

// ---- Workspace, members, labels, projects ----

const workspace = async (ctx: ApiContext) =>
  must(await ctx.db.from("organizations").select("id, name, slug").eq("id", ctx.orgId).single());

/** What a connection can do in each module: what its owner can, and no more than reading if that's all it may. */
export const modulesOf = (ctx: ApiContext) =>
  Object.fromEntries(
    MODULES.map((m) => {
      const there = within(ctx, m);
      return [m, there ? (there.canWrite ? "read_write" : "read") : "none"];
    }),
  );

export async function getMe(ctx: ApiContext) {
  const [profile, org] = await Promise.all([
    ctx.db.from("profiles").select(PERSON).eq("id", ctx.userId).single(),
    workspace(ctx),
  ]);
  return {
    user: shapePerson(must(profile)),
    workspace: org,
    access: ctx.canWrite ? "read_write" : "read",
    ...(ctx.levels && { modules: modulesOf(ctx) }),
  };
}

export async function listMembers(ctx: ApiContext) {
  const rows = must(
    await ctx.db
      .from("organization_members")
      .select(`*, profiles!inner(${PERSON})`)
      .eq("org_id", ctx.orgId)
      .order("created_at"),
  ) as unknown as (Pick<OrganizationMember, "role" | "access"> & { profiles: Person })[];
  return { data: rows.map((m) => ({ ...shapePerson(m.profiles), role: m.role, access: accessOf(m) })) };
}

export async function listLabels(ctx: ApiContext) {
  return {
    data: must(
      await ctx.db.from("labels").select("id, name, color").eq("org_id", ctx.orgId).order("name"),
    ),
  };
}

const PROJECT = "id, name, description, parent_id, visibility, created_at";

export async function listProjects(ctx: ApiContext) {
  return {
    data: must(
      await ctx.db
        .from("projects")
        .select(PROJECT)
        .eq("org_id", ctx.orgId)
        .eq("archived", false)
        .order("created_at"),
    ),
  };
}

export async function getProject(ctx: ApiContext, projectId: string) {
  const [{ data, error }, statuses, fields] = await Promise.all([
    isId(projectId)
      ? ctx.db
          .from("projects")
          .select(`${PROJECT}, archived`)
          .eq("org_id", ctx.orgId)
          .eq("id", projectId)
          .maybeSingle()
      : { data: null, error: null },
    isId(projectId) ? loadStatuses(ctx, projectId) : [],
    isId(projectId) ? listFields(ctx, projectId) : [],
  ]);
  if (error) throw fromDb(error);
  if (!data) throw notFound("Project");
  return {
    ...data,
    statuses: statuses.map(({ id, name, category }) => ({ id, name, category })),
    custom_fields: fields.map((f) => ({
      id: f.id,
      name: f.name,
      type: f.type,
      ...(f.options.length > 0 && { options: f.options.map((o) => o.name) }),
    })),
  };
}

export async function getReport(ctx: ApiContext, input: ReportInput) {
  const [[person], members, projects, profile] = await Promise.all([
    findMembers(ctx, input.person ? [input.person] : []),
    listMembers(ctx),
    ctx.db.from("projects").select("id, name").eq("org_id", ctx.orgId),
    ctx.db.from("profiles").select("timezone").eq("id", ctx.userId).single(),
  ]);
  const projectName = new Map(must(projects).map((p) => [p.id, p.name]));
  if (input.project_id && !projectName.has(input.project_id)) throw notFound("Project");

  const timezone = input.timezone ?? (must(profile).timezone || "UTC");
  let today: string;
  try {
    today = new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());
  } catch {
    throw invalid(`Unknown timezone "${timezone}".`);
  }
  const to = input.to ?? today;
  const from = input.from ?? addDays(to, -29);
  const report = must(
    await ctx.db.rpc("workspace_report", {
      p_org: ctx.orgId,
      p_from: from,
      p_to: to,
      p_zone: timezone,
      p_project: input.project_id ?? null,
      p_person: person ?? null,
    }),
  );

  const personName = new Map(members.data.map((m) => [m.id, m.name]));
  const minutes = (seconds: number) => Math.round(seconds / 60);
  const counts = (r: ReportCounts) => ({
    open: r.open,
    overdue: r.overdue,
    completed: r.completed,
    minutes: minutes(r.seconds),
  });
  const { seconds, previous_seconds, ...totals } = report.totals;
  return {
    from,
    to,
    timezone,
    totals: {
      ...totals,
      minutes: minutes(seconds),
      previous_minutes: minutes(previous_seconds),
    },
    days: report.days.map((d) => ({
      day: d.day,
      created: d.created,
      completed: d.completed,
      minutes: minutes(d.seconds),
    })),
    people: report.people.map((p) => ({
      id: p.user_id,
      name: p.user_id ? (personName.get(p.user_id) ?? "Former member") : "Unassigned",
      ...counts(p),
    })),
    projects: report.projects.map((p) => ({
      id: p.project_id,
      name: projectName.get(p.project_id) ?? "",
      ...counts(p),
    })),
    tasks: report.tasks.map((t) => ({
      id: t.task_id,
      title: t.title,
      project_id: t.project_id,
      minutes: minutes(t.seconds),
      total_minutes: minutes(t.total_seconds),
      estimate_minutes: t.estimate_minutes,
    })),
  };
}

// ---- Turning names into ids ----

type Status = Pick<TaskStatus, "id" | "name" | "category" | "position">;

const loadStatuses = async (ctx: ApiContext, projectId: string): Promise<Status[]> =>
  must(
    await ctx.db
      .from("task_statuses")
      .select("id, name, category, position")
      .eq("org_id", ctx.orgId)
      .eq("project_id", projectId)
      .order("position"),
  );

const CATEGORIES: string[] = ["todo", "active", "done"] satisfies StatusCategory[];

function findStatus(statuses: Status[], value: string): string {
  const found =
    statuses.find((s) => s.id === value.toLowerCase()) ??
    statuses.find((s) => same(s.name, value)) ??
    (CATEGORIES.includes(value) ? statuses.find((s) => s.category === value) : undefined);
  if (!found)
    throw invalid(
      `No status "${value}" in this project. It has: ${statuses.map((s) => s.name).join(", ") || "none"}.`,
    );
  return found.id;
}

export async function findMembers(ctx: ApiContext, values: string[]): Promise<string[]> {
  if (values.length === 0) return [];
  const { data: members } = await listMembers(ctx);
  const ids = values.map((v) => {
    const id = same(v, "me")
      ? ctx.userId
      : members.find((m) => same(m.id, v) || same(m.email, v))?.id;
    if (!id) throw invalid(`"${v}" is not a member of this workspace.`);
    return id;
  });
  return [...new Set(ids)];
}

async function findLabels(ctx: ApiContext, values: string[]): Promise<string[]> {
  if (values.length === 0) return [];
  const { data: labels } = await listLabels(ctx);
  const ids = values.map((v) => {
    const id = labels.find((l) => same(l.id, v) || same(l.name, v))?.id;
    if (!id) throw invalid(`There is no label "${v}" in this workspace.`);
    return id;
  });
  return [...new Set(ids)];
}

// ---- Reading tasks ----

const TASK = `id, project_id, status_id, parent_id, title, type, priority, start_date, due_date,
  archived_at, created_at, updated_at,
  project:projects!inner(id, name, archived),
  status:task_statuses(id, name, category),
  task_assignees(assigned_at, profiles(${PERSON})),
  task_labels(labels(id, name))`;

type TaskRow = Omit<Task, "description"> & {
  description?: RichText;
  project: { id: string; name: string };
  status: { id: string; name: string; category: StatusCategory } | null;
  task_assignees: { assigned_at: string; profiles: Person | null }[];
  task_labels: { labels: { id: string; name: string } | null }[];
  /** Only when the CRM is asked about. */
  crm_links?: LinkRow[];
};

function shapeTask(ctx: ApiContext, slug: string, t: TaskRow) {
  return {
    id: t.id,
    title: t.title,
    project: { id: t.project.id, name: t.project.name },
    parent_id: t.parent_id,
    status: t.status && { id: t.status.id, name: t.status.name, category: t.status.category },
    priority: t.priority,
    type: t.type,
    assignees: [...t.task_assignees]
      .sort((a, b) => a.assigned_at.localeCompare(b.assigned_at))
      .flatMap((a) => (a.profiles ? [shapePerson(a.profiles)] : [])),
    labels: t.task_labels.flatMap((l) => (l.labels ? [l.labels] : [])),
    start_date: t.start_date && dayKey(t.start_date),
    due_date: t.due_date && dayKey(t.due_date),
    archived: t.archived_at !== null,
    created_at: t.created_at,
    updated_at: t.updated_at,
    url: ctx.origin + taskHref(slug, t.project_id, t.id),
    ...(t.crm_links && { crm: shapeLinks(t.crm_links) }),
  };
}

const SORT: Record<NonNullable<ListTasks["sort"]>, [column: string, ascending: boolean][]> = {
  newest: [["created_at", false]],
  oldest: [["created_at", true]],
  updated: [["updated_at", false]],
  due: [["due_date", true]],
  priority: [["priority", false], ["due_date", true], ["created_at", true]],
};

export async function listTasks(ctx: ApiContext, input: ListTasks) {
  const { limit = 50, offset = 0, status, assignee, label } = input;

  let columns = TASK;
  let statusId: string | undefined;
  if (status && status !== "open") {
    if (isId(status)) statusId = status;
    else if (input.project_id) {
      const statuses = await loadStatuses(ctx, input.project_id);
      // A category means every column of that kind, not just the first.
      if (!CATEGORIES.includes(status)) statusId = findStatus(statuses, status);
    } else if (!CATEGORIES.includes(status))
      throw invalid("status must be open, todo, active, done or a column id, unless project_id is given.");
  }
  const byCategory = status && !statusId;
  // Extra inner joins, only there to filter.
  if (byCategory) columns += ", by_status:task_statuses(category)";
  const assigneeId = assignee && assignee !== "none" ? (await findMembers(ctx, [assignee]))[0] : null;
  if (assigneeId) columns += ", by_assignee:task_assignees!inner(user_id)";
  const labelId = label ? (await findLabels(ctx, [label]))[0] : null;
  if (labelId) columns += ", by_label:task_labels!inner(label_id)";

  const records = (["company_id", "contact_id", "deal_id"] as const).filter((key) => input[key]);
  if (records.length > 0 || input.in_crm) columns += `, crm_links(${LINK}), by_crm:crm_links!inner(id)`;
  for (const key of records) columns += `, by_${key}:crm_links!inner(${key})`;

  const noSprint = input.sprint !== undefined && same(input.sprint, "none");
  const sprints =
    input.sprint && !noSprint ? (await findSprints(ctx, input.sprint)).map((s) => s.id) : null;

  let query = ctx.db
    .from("tasks")
    .select(columns, { count: "exact" })
    .eq("org_id", ctx.orgId);
  if (!input.include_archived) query = query.is("archived_at", null).eq("project.archived", false);
  if (input.project_id) query = query.eq("project_id", input.project_id);
  if (input.parent_id) query = query.eq("parent_id", input.parent_id);
  if (statusId) query = query.eq("status_id", statusId);
  else if (status === "open")
    // Tasks without a status are open too.
    query = query.neq("by_status.category", "done").or("status_id.is.null,by_status.not.is.null");
  else if (byCategory) query = query.eq("by_status.category", status).not("by_status", "is", null);
  if (assignee === "none") query = query.is("assignee_id", null);
  if (assigneeId) query = query.eq("by_assignee.user_id", assigneeId);
  if (labelId) query = query.eq("by_label.label_id", labelId);
  for (const key of records) query = query.eq(`by_${key}.${key}`, input[key]!);
  if (noSprint) query = query.is("sprint_id", null);
  if (sprints) query = query.in("sprint_id", sprints);
  if (input.priority) query = query.eq("priority", input.priority);
  if (input.type) query = query.eq("type", input.type);
  if (input.due_from) query = query.gte("due_date", `${input.due_from}T00:00:00Z`);
  if (input.due_to) query = query.lte("due_date", `${input.due_to}T23:59:59.999Z`);
  if (input.updated_since) query = query.gte("updated_at", input.updated_since);
  if (input.q) query = query.ilike("title", `%${input.q.replace(/[\\%_]/g, "\\$&")}%`);
  for (const [column, ascending] of SORT[input.sort ?? "newest"])
    query = query.order(column, { ascending, nullsFirst: false });

  const [res, org] = await Promise.all([
    query.order("id").range(offset, offset + limit - 1),
    workspace(ctx),
  ]);
  // Asked for a page past the end.
  if (res.error?.code === "PGRST103") return { data: [], total: null, next_offset: null };
  const rows = must(res) as unknown as TaskRow[];
  const total = res.count ?? rows.length;
  const next = offset + rows.length;
  return {
    data: rows.map((t) => shapeTask(ctx, org.slug, t)),
    total,
    next_offset: next < total && rows.length > 0 ? next : null,
  };
}

async function loadTask(ctx: ApiContext, taskId: string): Promise<TaskRow & { description: RichText }> {
  if (!isId(taskId)) throw notFound("Task");
  const { data, error } = await ctx.db
    .from("tasks")
    .select(`${TASK}, description`)
    .eq("org_id", ctx.orgId)
    .eq("id", taskId)
    .maybeSingle();
  if (error) throw fromDb(error);
  if (!data) throw notFound("Task");
  return data as unknown as TaskRow & { description: RichText };
}

export async function getTask(ctx: ApiContext, taskId: string) {
  const [task, org] = await Promise.all([loadTask(ctx, taskId), workspace(ctx)]);
  const [subtasks, more, crm] = await Promise.all([
    ctx.db
      .from("tasks")
      .select("id, title, status:task_statuses(name, category)")
      .eq("parent_id", task.id)
      .is("archived_at", null)
      .order("position")
      .then(must),
    loadDetails(ctx, task),
    recordsOfTask(ctx, task.id),
  ]);
  return {
    ...shapeTask(ctx, org.slug, task),
    description: richTextToPlain(task.description),
    subtasks,
    ...more,
    ...(crm && { crm }),
  };
}

// ---- Changing tasks ----

export async function log(
  ctx: ApiContext,
  taskId: string,
  action: string,
  meta: Record<string, unknown> | null = null,
) {
  const { error } = await ctx.db
    .from("activity_log")
    .insert({ org_id: ctx.orgId, task_id: taskId, actor_id: ctx.userId, action, meta });
  if (error) console.error("api: activity not logged", error.message);
}

const emit = (
  ctx: ApiContext,
  taskId: string,
  type: TriggerType,
  eventConfig?: Record<string, unknown>,
) => emitEvent(ctx.db, { taskId, type, actorId: ctx.userId, eventConfig });

function checkDates(start: string | null | undefined, due: string | null | undefined) {
  if (start && due && dayKey(start) > dayKey(due))
    throw invalid("start_date can't be after due_date.");
}

const denied = () => new ApiError(403, "forbidden", "The key's owner can't edit this project.");

export async function createTask(ctx: ApiContext, input: CreateTask) {
  requireWrite(ctx);
  let projectId = input.project_id;
  if (input.parent_id) {
    const parent = await loadTask(ctx, input.parent_id);
    if (projectId && projectId !== parent.project_id)
      throw invalid("parent_id belongs to another project.");
    projectId = parent.project_id;
  }
  if (!projectId) throw invalid("project_id is required.");
  const project = await getProject(ctx, projectId);
  if (project.archived) throw invalid("This project is archived.");

  checkDates(input.start_date, input.due_date);
  const statuses = await loadStatuses(ctx, projectId);
  const statusId = input.status ? findStatus(statuses, input.status) : openStatusId(statuses);
  const [people, labels] = await Promise.all([
    findMembers(ctx, input.assignees ?? []),
    findLabels(ctx, input.labels ?? []),
  ]);
  const details = await planDetails(ctx, { projectId, parentId: input.parent_id ?? null }, input);
  const records = await withOwners(ctx, input);

  // Bottom of the column, or of the parent's subtasks.
  let siblings = ctx.db.from("tasks").select("position").eq("project_id", projectId);
  if (input.parent_id) siblings = siblings.eq("parent_id", input.parent_id);
  else {
    siblings = siblings.is("parent_id", null);
    siblings = statusId ? siblings.eq("status_id", statusId) : siblings.is("status_id", null);
  }
  const { data: last } = await siblings
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { id } = must(
    await ctx.db
      .from("tasks")
      .insert({
        org_id: ctx.orgId,
        project_id: projectId,
        parent_id: input.parent_id ?? null,
        status_id: statusId,
        title: input.title,
        description: input.description ? plainToRichText(input.description) : null,
        ...(input.priority && { priority: input.priority }),
        ...(input.type && { type: input.type }),
        assignee_id: people[0] ?? null,
        start_date: input.start_date ?? null,
        due_date: input.due_date ? dayToTimestamp(input.due_date) : null,
        ...(input.estimate_minutes && { estimate_minutes: input.estimate_minutes }),
        position: (last ? Number(last.position) : 0) + POSITION_STEP,
        created_by: ctx.userId,
      })
      .select("id")
      .single(),
  );
  // Before the event, so automations see them.
  await attach(ctx, id, people.slice(1), labels);
  await applyDetails(ctx, id, details);
  await log(ctx, id, "created");
  await addLinks(ctx, id, records);
  await emit(ctx, id, "task_created");
  emailTaskCreated(ctx.db, ctx.userId, id);
  return getTask(ctx, id);
}

export async function listTemplates(ctx: ApiContext) {
  return {
    data: must(
      await ctx.db
        .from("task_templates")
        .select("id, name, project_id, has_dates")
        .eq("org_id", ctx.orgId)
        .order("name"),
    ),
  };
}

export async function createFromTemplate(ctx: ApiContext, templateId: string, input: FromTemplate) {
  requireWrite(ctx);
  if (!isId(templateId)) throw notFound("Template");
  const project = await getProject(ctx, input.project_id);
  if (project.archived) throw invalid("This project is archived.");
  const statuses = await loadStatuses(ctx, project.id);
  const taskId = must(
    await ctx.db.rpc("create_task_from_template", {
      p_template: templateId,
      p_project: project.id,
      p_status: input.status ? findStatus(statuses, input.status) : openStatusId(statuses),
      p_title: input.title ?? null,
      p_start: input.start_date ?? null,
    }),
  );
  await log(ctx, taskId, "created");
  await emit(ctx, taskId, "task_created");
  emailTaskCreated(ctx.db, ctx.userId, taskId);
  return getTask(ctx, taskId);
}

const TIME = `id, started_at, ended_at, note, user:profiles(${PERSON})`;
type TimeRow = {
  id: string;
  started_at: string;
  ended_at: string | null;
  note: string | null;
  user: Person | null;
};
const shapeTime = (e: TimeRow) => ({
  id: e.id,
  user: e.user && shapePerson(e.user),
  started_at: e.started_at,
  ended_at: e.ended_at,
  /** null while the timer is running. */
  minutes: e.ended_at && Math.round((Date.parse(e.ended_at) - Date.parse(e.started_at)) / 60_000),
  note: e.note,
});

export async function listTime(ctx: ApiContext, taskId: string, page: Page = {}) {
  const { limit = 50, offset = 0 } = page;
  const task = await loadTask(ctx, taskId);
  const rows = must(
    await ctx.db
      .from("time_entries")
      .select(TIME)
      .eq("task_id", task.id)
      .order("started_at", { ascending: false })
      .order("id")
      .range(offset, offset + limit),
  ) as unknown as TimeRow[];
  return {
    data: rows.slice(0, limit).map(shapeTime),
    next_offset: rows.length > limit ? offset + limit : null,
  };
}

/** Records time for the key's creator. */
export async function logTime(ctx: ApiContext, taskId: string, input: LogTime) {
  requireWrite(ctx);
  const task = await loadTask(ctx, taskId);
  const length = input.minutes * 60_000;
  const start = input.started_at ? Date.parse(input.started_at) : Date.now() - length;
  const entry = must(
    await ctx.db
      .from("time_entries")
      .insert({
        org_id: ctx.orgId,
        task_id: task.id,
        user_id: ctx.userId,
        started_at: new Date(start).toISOString(),
        ended_at: new Date(start + length).toISOString(),
        note: input.note || null,
      })
      .select(TIME)
      .single(),
  ) as unknown as TimeRow;
  await log(ctx, task.id, "logged_time", { minutes: input.minutes });
  return shapeTime(entry);
}

async function attach(ctx: ApiContext, taskId: string, people: string[], labels: string[]) {
  const errors = await Promise.all([
    people.length > 0 &&
      ctx.db
        .from("task_assignees")
        .insert(people.map((user_id) => ({ task_id: taskId, user_id, org_id: ctx.orgId }))),
    labels.length > 0 &&
      ctx.db
        .from("task_labels")
        .insert(labels.map((label_id) => ({ task_id: taskId, label_id, org_id: ctx.orgId }))),
  ]);
  // 23505: someone else added the same one first, which is what we wanted.
  for (const r of errors) if (r && r.error && r.error.code !== "23505") throw fromDb(r.error);
}

const FIELD_EVENT: Partial<Record<keyof Task, TriggerType>> = {
  status_id: "status_changed",
  priority: "priority_changed",
  due_date: "due_changed",
};

/** Applies only what differs, so repeating a request changes nothing. */
export async function updateTask(ctx: ApiContext, taskId: string, input: UpdateTask) {
  requireWrite(ctx);
  if (Object.keys(input).length === 0) throw invalid("Nothing to update.");
  const task = await loadTask(ctx, taskId);

  // Check everything first, so a mistake doesn't leave half the changes made.
  const patch: Partial<Task> = {};
  if (input.title !== undefined && input.title !== task.title) patch.title = input.title;
  if (
    input.description !== undefined &&
    // Both flattened: blank lines don't survive the round trip.
    richTextToPlain(plainToRichText(input.description ?? "")) !== richTextToPlain(task.description)
  )
    patch.description = input.description ? plainToRichText(input.description) : null;
  if (input.priority && input.priority !== task.priority) patch.priority = input.priority;
  if (input.type && input.type !== task.type) patch.type = input.type;
  if (input.status) {
    const statusId = findStatus(await loadStatuses(ctx, task.project_id), input.status);
    // "done" shouldn't move a task out of another done column.
    if (statusId !== task.status_id && input.status !== task.status?.category)
      patch.status_id = statusId;
  }
  if (input.start_date !== undefined && input.start_date !== task.start_date)
    patch.start_date = input.start_date;
  if (input.due_date !== undefined && input.due_date !== (task.due_date && dayKey(task.due_date)))
    patch.due_date = input.due_date && dayToTimestamp(input.due_date);
  if (input.estimate_minutes !== undefined) {
    // Read on its own: the column only exists since migration 0024.
    const now = must(
      await ctx.db.from("tasks").select("estimate_minutes").eq("id", task.id).single(),
    );
    if (input.estimate_minutes !== now.estimate_minutes)
      patch.estimate_minutes = input.estimate_minutes;
  }
  if ("start_date" in patch || "due_date" in patch)
    checkDates(
      "start_date" in patch ? patch.start_date : task.start_date,
      "due_date" in patch ? patch.due_date : task.due_date,
    );

  const people = diff(
    must(
      await ctx.db.from("task_assignees").select("user_id").eq("task_id", task.id),
    ).map((a) => a.user_id),
    input.assignees && (await findMembers(ctx, input.assignees)),
  );
  const labels = diff(
    task.task_labels.flatMap((l) => (l.labels ? [l.labels.id] : [])),
    input.labels && (await findLabels(ctx, input.labels)),
  );

  const details = await planDetails(
    ctx,
    { id: task.id, projectId: task.project_id, parentId: task.parent_id },
    input,
  );

  const before = await snapshotTasks(ctx.db, [task.id]);
  // First, so that finishing a task repeats it with these in place.
  await applyDetails(ctx, task.id, details);
  const fields = Object.keys(patch) as (keyof Task)[];
  if (fields.length > 0) {
    const saved = await ctx.db
      .from("tasks")
      .update(patch as never)
      .eq("id", task.id)
      .select("id")
      .maybeSingle();
    if (saved.error) throw fromDb(saved.error);
    // RLS skips rows the person can see but not edit.
    if (!saved.data) throw denied();
  }
  await attach(ctx, task.id, people.added, labels.added);
  if (people.removed.length > 0)
    must(
      await ctx.db
        .from("task_assignees")
        .delete()
        .eq("task_id", task.id)
        .in("user_id", people.removed)
        .select("user_id"),
    );
  if (labels.removed.length > 0)
    must(
      await ctx.db
        .from("task_labels")
        .delete()
        .eq("task_id", task.id)
        .in("label_id", labels.removed)
        .select("label_id"),
    );

  for (const field of fields) {
    await log(ctx, task.id, `updated_${field}`, { [field]: patch[field] });
    const event = FIELD_EVENT[field];
    if (event) await emit(ctx, task.id, event);
  }
  for (const [ids, action] of [[people.added, "assigned"], [people.removed, "unassigned"]] as const)
    for (const user_id of ids) {
      await log(ctx, task.id, action, { user_id });
      await emit(ctx, task.id, "assignee_changed", {
        assignee_id: action === "assigned" ? user_id : null,
      });
    }
  for (const label_id of labels.added) await emit(ctx, task.id, "label_added", { label_id });
  emailTaskChanges(ctx.db, ctx.userId, before);

  return getTask(ctx, task.id);
}

function diff(current: string[], wanted: string[] | undefined) {
  if (!wanted) return { added: [], removed: [] };
  return {
    added: wanted.filter((x) => !current.includes(x)),
    removed: current.filter((x) => !wanted.includes(x)),
  };
}

export async function completeTask(ctx: ApiContext, taskId: string) {
  requireWrite(ctx);
  const task = await loadTask(ctx, taskId);
  const done = completeStatusId(await loadStatuses(ctx, task.project_id));
  if (!done) throw invalid("This project has no Done column.");
  return updateTask(ctx, taskId, {
    status: task.status?.category === "done" ? task.status.id : done,
  });
}

/** Archived tasks can be restored in the app for 30 days. */
export async function archiveTask(ctx: ApiContext, taskId: string) {
  requireWrite(ctx);
  const task = await loadTask(ctx, taskId);
  if (task.archived_at) return { id: task.id, archived: true };
  const before = await snapshotTasks(ctx.db, [task.id]);
  const { data, error } = await ctx.db
    .from("tasks")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", task.id)
    .select("id")
    .maybeSingle();
  if (error) throw fromDb(error);
  if (!data) throw denied();
  await log(ctx, task.id, "archived");
  emailTaskChanges(ctx.db, ctx.userId, before);
  return { id: task.id, archived: true };
}

// ---- Comments ----

const COMMENT = `id, body, created_at, author:profiles!comments_author_id_fkey(${PERSON})`;
type CommentRow = { id: string; body: RichText; created_at: string; author: Person | null };
const shapeComment = (c: CommentRow) => ({
  id: c.id,
  text: richTextToPlain(c.body),
  author: c.author && shapePerson(c.author),
  created_at: c.created_at,
});

export async function listComments(ctx: ApiContext, taskId: string, page: Page = {}) {
  const { limit = 50, offset = 0 } = page;
  const task = await loadTask(ctx, taskId);
  // One extra row tells whether there is another page.
  const rows = must(
    await ctx.db
      .from("comments")
      .select(COMMENT)
      .eq("task_id", task.id)
      .order("created_at")
      .order("id")
      .range(offset, offset + limit),
  ) as unknown as CommentRow[];
  return {
    data: rows.slice(0, limit).map(shapeComment),
    next_offset: rows.length > limit ? offset + limit : null,
  };
}

export async function addComment(ctx: ApiContext, taskId: string, input: CommentBody) {
  requireWrite(ctx);
  const task = await loadTask(ctx, taskId);
  const recipients = (await findMembers(ctx, input.mention ?? [])).filter((u) => u !== ctx.userId);
  const comment = must(
    await ctx.db
      .from("comments")
      .insert({
        org_id: ctx.orgId,
        task_id: task.id,
        author_id: ctx.userId,
        body: plainToRichText(input.text),
      })
      .select(COMMENT)
      .single(),
  ) as unknown as CommentRow;

  await log(ctx, task.id, "commented");
  await emit(ctx, task.id, "comment_added");
  if (recipients.length > 0) {
    const { error } = await ctx.db.from("notifications").insert(
      recipients.map((recipient_id) => ({
        org_id: ctx.orgId,
        recipient_id,
        actor_id: ctx.userId,
        type: "mention",
        task_id: task.id,
        comment_id: comment.id,
        body: input.text.slice(0, 140),
      })),
    );
    if (error) console.error("api: mention not delivered", error.message);
  }
  emailTaskComment(ctx.db, ctx.userId, task.id, recipients, input.text);
  return shapeComment(comment);
}
