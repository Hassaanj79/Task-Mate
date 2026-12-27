import { createClient } from "@/lib/supabase/client";
import type { ChatNote, SupportNote } from "@/lib/links";
import {
  TASK_SELECT,
  fetchAll,
  loadProjectTasks,
  shapeTask,
  type TaskWithLabels,
} from "@/lib/task-query";
import type { TaskCounts } from "@/lib/goals";
import type { Range, Report } from "@/lib/reports";
import type { PlanTask } from "@/lib/workload";
import type {
  Attachment,
  ChecklistItem,
  Comment,
  CustomField,
  Label,
  Profile,
  Goal,
  GoalTarget,
  GoalUpdate,
  SavedView,
  Sprint,
  SprintCounts,
  TaskExtras,
  TaskRecurrence,
  TaskStatus,
  TaskTemplate,
  TimeEntry,
  WorkCapacity,
} from "@/lib/database.types";

// Query key factories.
export const qk = {
  tasks: (projectId: string) => ["tasks", projectId] as const,
  task: (taskId: string) => ["task", taskId] as const,
  statuses: (projectId: string) => ["statuses", projectId] as const,
  comments: (taskId: string) => ["comments", taskId] as const,
  subtasks: (taskId: string) => ["subtasks", taskId] as const,
  attachments: (taskId: string) => ["attachments", taskId] as const,
  activity: (taskId: string) => ["activity", taskId] as const,
  views: (projectId: string) => ["views", projectId] as const,
  // Under "tasks" and "task", so whatever refreshes those refreshes these too.
  extras: (projectId: string) => ["tasks", projectId, "extras"] as const,
  checklist: (taskId: string) => ["task", taskId, "checklist"] as const,
  dependencies: (taskId: string) => ["task", taskId, "dependencies"] as const,
  time: (taskId: string) => ["task", taskId, "time"] as const,
  recurrence: (taskId: string) => ["task", taskId, "recurrence"] as const,
  fields: (projectId: string) => ["fields", projectId] as const,
  templates: (projectId: string) => ["templates", projectId] as const,
  timer: ["timer"] as const,
  goals: (orgId: string) => ["goals", orgId] as const,
  goalUpdates: (goalId: string) => ["goals", "updates", goalId] as const,
  sprints: (orgId: string) => ["sprints", orgId] as const,
  sprintTotals: (orgId: string) => ["planning", orgId, "totals"] as const,
  /** sprintId null: every open task. */
  planning: (orgId: string, sprintId: string | null) => ["planning", orgId, "tasks", sprintId] as const,
  capacity: (orgId: string) => ["capacity", orgId] as const,
  report: (orgId: string, filter: object) => ["report", orgId, filter] as const,
  taskLabels: (projectId: string) => ["task_labels", projectId] as const,
};

export type { TaskWithLabels };

export async function fetchStatuses(projectId: string): Promise<TaskStatus[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("task_statuses")
    .select("*")
    .eq("project_id", projectId)
    .order("position", { ascending: true });
  if (error) throw error;
  return data ?? [];
}

type DbError = { code?: string; message: string } | null;

/** The table or function isn't there: its migration hasn't been applied. */
function notInstalled(error: DbError): boolean {
  return ["PGRST205", "PGRST202", "42P01"].includes(error?.code ?? "");
}

/** Rows, or null when the feature's migration (0024) hasn't been applied. */
function rowsOrNull<T>({ data, error }: { data: T[] | null; error: DbError }): T[] | null {
  if (notInstalled(error)) return null;
  if (error) throw error;
  return data ?? [];
}

export type ExtrasByTask = Map<string, TaskExtras>;

export async function fetchExtras(projectId: string): Promise<ExtrasByTask | null> {
  const supabase = createClient();
  let missing = false;
  const rows = await fetchAll<TaskExtras>(async (from, to) => {
    const res = await supabase
      .from("task_extras")
      .select("*")
      .eq("project_id", projectId)
      .order("task_id")
      .range(from, to);
    if (!notInstalled(res.error)) return res;
    missing = true;
    return { data: [], error: null };
  });
  return missing ? null : new Map(rows.map((r) => [r.task_id, r]));
}

/** The project's own fields and the workspace-wide ones. */
export async function fetchFields(orgId: string, projectId: string): Promise<CustomField[] | null> {
  return rowsOrNull(
    await createClient()
      .from("custom_fields")
      .select("*")
      .eq("org_id", orgId)
      .or(`project_id.is.null,project_id.eq.${projectId}`)
      .order("position")
      .order("created_at"),
  );
}

export async function fetchChecklist(taskId: string): Promise<ChecklistItem[] | null> {
  return rowsOrNull(
    await createClient()
      .from("checklist_items")
      .select("*")
      .eq("task_id", taskId)
      .order("position")
      .order("created_at"),
  );
}

export type LinkedTask = {
  id: string;
  title: string;
  project_id: string;
  archived_at: string | null;
  project: { name: string } | null;
  status: { name: string; color: string | null; category: string } | null;
};
const LINKED =
  "id, title, project_id, archived_at, project:projects(name), status:task_statuses(name, color, category)";

/** Tasks this one waits for, and tasks waiting for it. */
export async function fetchDependencies(
  taskId: string,
): Promise<{ waitingOn: LinkedTask[]; blocking: LinkedTask[] } | null> {
  const db = createClient();
  const side = (mine: string, other: string) =>
    db
      .from("task_dependencies")
      .select(`other:tasks!task_dependencies_${other}_fkey(${LINKED})`)
      .eq(mine, taskId)
      .order("created_at");
  const [a, b] = (
    await Promise.all([side("task_id", "depends_on_id"), side("depends_on_id", "task_id")])
  ).map((r) => rowsOrNull(r as unknown as { data: { other: LinkedTask | null }[]; error: DbError }));
  if (!a || !b) return null;
  // Archived tasks no longer hold anything up.
  const live = (rows: { other: LinkedTask | null }[]) =>
    rows.flatMap((r) => (r.other && !r.other.archived_at ? [r.other] : []));
  return { waitingOn: live(a), blocking: live(b) };
}

/** Open tasks to pick from, by title. */
export async function searchTasks(orgId: string, text: string): Promise<LinkedTask[]> {
  let query = createClient()
    .from("tasks")
    .select(LINKED)
    .eq("org_id", orgId)
    .is("archived_at", null)
    .order("updated_at", { ascending: false })
    .limit(20);
  if (text.trim()) query = query.ilike("title", `%${text.trim().replace(/[\\%_]/g, "\\$&")}%`);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as unknown as LinkedTask[];
}

export async function fetchTime(taskId: string): Promise<TimeEntry[] | null> {
  return rowsOrNull(
    await createClient()
      .from("time_entries")
      .select("*")
      .eq("task_id", taskId)
      .order("started_at", { ascending: false }),
  );
}

export type RunningTimer = TimeEntry & {
  task: { title: string; project_id: string; org: { slug: string } | null } | null;
};

/** The signed-in person's running timer, in any workspace. */
export async function fetchTimer(userId: string): Promise<RunningTimer | null> {
  const rows = rowsOrNull(
    await createClient()
      .from("time_entries")
      .select("*, task:tasks(title, project_id, org:organizations(slug))")
      .eq("user_id", userId)
      .is("ended_at", null)
      .limit(1),
  );
  return (rows?.[0] as unknown as RunningTimer) ?? null;
}

/** undefined would mean "not loaded" to React Query, hence the wrapper. */
export async function fetchRecurrence(
  taskId: string,
): Promise<{ rule: TaskRecurrence | null } | null> {
  const rows = rowsOrNull(
    await createClient().from("task_recurrences").select("*").eq("task_id", taskId),
  );
  return rows && { rule: rows[0] ?? null };
}

export type TemplateSummary = Omit<TaskTemplate, "content">;

export async function fetchTemplates(
  orgId: string,
  projectId: string,
): Promise<TemplateSummary[] | null> {
  return rowsOrNull(
    await createClient()
      .from("task_templates")
      .select("id, org_id, project_id, name, has_dates, created_by, created_at")
      .eq("org_id", orgId)
      .or(`project_id.is.null,project_id.eq.${projectId}`)
      .order("name"),
  );
}

/** null when the saved_views table isn't there yet (0021 not applied). */
export async function fetchViews(projectId: string): Promise<SavedView[] | null> {
  const { data, error } = await createClient()
    .from("saved_views")
    .select("*")
    .eq("project_id", projectId)
    .order("created_at", { ascending: true });
  return rowsOrNull({ data, error });
}

export async function fetchTasks(projectId: string): Promise<TaskWithLabels[]> {
  return loadProjectTasks(createClient(), projectId);
}

export async function fetchTask(taskId: string): Promise<TaskWithLabels | null> {
  const { data, error } = await createClient()
    .from("tasks")
    .select(TASK_SELECT)
    .eq("id", taskId)
    .maybeSingle();
  // A mangled id in a pasted link is "not found", not a failure to retry.
  if (error?.code === "22P02") return null;
  if (error) throw error;
  return data ? shapeTask(data) : null;
}

export async function fetchSubtasks(parentId: string): Promise<TaskWithLabels[]> {
  const { data, error } = await createClient()
    .from("tasks")
    .select(TASK_SELECT)
    .eq("parent_id", parentId)
    .is("archived_at", null)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []).map(shapeTask);
}

/** Ids of the people following a task. */
export async function fetchFollowers(taskId: string): Promise<string[]> {
  const { data, error } = await createClient()
    .from("task_followers")
    .select("user_id")
    .eq("task_id", taskId);
  if (error) throw error;
  return (data ?? []).map((f) => f.user_id);
}

export type CommentWithAuthor = Comment & { author: Profile | null };

export async function fetchComments(taskId: string): Promise<CommentWithAuthor[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("comments")
    .select("*, author:profiles!comments_author_id_fkey(*)")
    .eq("task_id", taskId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []).map((c) => ({
    ...(c as unknown as Comment),
    author: (c as unknown as { author: Profile | null }).author,
  }));
}

export async function fetchAttachments(taskId: string): Promise<Attachment[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("attachments")
    .select("*")
    .eq("task_id", taskId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data ?? [];
}

export type ActivityWithActor = {
  id: string;
  action: string;
  meta: Record<string, unknown> | null;
  created_at: string;
  actor: Profile | null;
};

export async function fetchActivity(taskId: string): Promise<ActivityWithActor[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("activity_log")
    .select("id, action, meta, created_at, actor:profiles!activity_log_actor_id_fkey(*)")
    .eq("task_id", taskId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as unknown as ActivityWithActor[];
}

export type OrgActivity = {
  id: string;
  action: string;
  meta: Record<string, unknown> | null;
  created_at: string;
  actor: Profile | null;
  task: { id: string; title: string; project_id: string } | null;
};

export async function fetchOrgActivity(
  orgId: string,
  limit = 20,
): Promise<OrgActivity[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("activity_log")
    .select(
      "id, action, meta, created_at, actor:profiles!activity_log_actor_id_fkey(*), task:tasks(id, title, project_id)",
    )
    .eq("org_id", orgId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as unknown as OrgActivity[];
}

export type NotificationRow = {
  id: string;
  type: string;
  body: string | null;
  read: boolean;
  created_at: string;
  actor: Profile | null;
  task: { id: string; title: string; project_id: string } | null;
  company?: { id: string; name: string } | null;
  contact?: { id: string; name: string } | null;
  deal?: { id: string; name: string } | null;
  doc?: { id: string; title: string } | null;
  form?: { id: string; title: string; project_id: string } | null;
  chat_message_id?: string | null;
  chat?: ChatNote | null;
  support?: SupportNote | null;
};

const NOTIFICATION =
  "id, type, body, read, created_at, actor:profiles!notifications_actor_id_fkey(*), task:tasks(id, title, project_id)";
const ABOUT_CRM = "company:crm_companies(id, name), contact:crm_contacts(id, name), deal:crm_deals(id, name)";

// RLS restricts rows to the current recipient automatically.
export async function fetchNotifications(orgId: string): Promise<NotificationRow[]> {
  const supabase = createClient();
  const read = (columns: string) =>
    supabase
      .from("notifications")
      .select(columns)
      .eq("org_id", orgId)
      .order("created_at", { ascending: false })
      .limit(40);
  const upToForms = `${NOTIFICATION}, ${ABOUT_CRM}, doc:docs(id, title), form:forms(id, title, project_id)`;
  const upToChat = `${upToForms}, chat_message_id, chat:chat_messages(id, thread_id, channel:chat_channels(id, name, kind))`;
  let { data, error } = await read(`${upToChat}, support:support_conversations(id, visitor:support_visitors(name, email))`);
  // Until migration 0046 is applied none are about support.
  if (error?.code === "PGRST200") ({ data, error } = await read(upToChat));
  // Until migration 0044 is applied none are about chat.
  if (error?.code === "PGRST200" || error?.code === "42703") ({ data, error } = await read(upToForms));
  // Until migration 0042 is applied none are about forms.
  if (error?.code === "PGRST200")
    ({ data, error } = await read(`${NOTIFICATION}, ${ABOUT_CRM}, doc:docs(id, title)`));
  // Until migration 0041 is applied none are about documents.
  if (error?.code === "PGRST200") ({ data, error } = await read(`${NOTIFICATION}, ${ABOUT_CRM}`));
  // Until migration 0031 is applied they are only about tasks.
  if (error?.code === "PGRST200") ({ data, error } = await read(NOTIFICATION));
  if (error) throw error;
  return (data ?? []) as unknown as NotificationRow[];
}

export async function fetchLabels(orgId: string): Promise<Label[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("labels")
    .select("*")
    .eq("org_id", orgId)
    .order("name", { ascending: true });
  if (error) throw error;
  return data ?? [];
}

export type ReportFilter = Range & { projectId: string | null; personId: string | null };

/** null when the migration (0026) hasn't been applied. */
export async function fetchReport(
  orgId: string,
  zone: string,
  { from, to, projectId, personId }: ReportFilter,
): Promise<Report | null> {
  const { data, error } = await createClient().rpc("workspace_report", {
    p_org: orgId,
    p_from: from,
    p_to: to,
    p_zone: zone,
    p_project: projectId,
    p_person: personId,
  });
  if (notInstalled(error)) return null;
  if (error) throw error;
  return data;
}

export type TimeRow = {
  user_id: string;
  started_at: string;
  ended_at: string;
  note: string | null;
  task: { title: string; project_id: string };
};

/** Every finished stretch of time that a report counts, oldest first. */
export function fetchTimeRows(
  orgId: string,
  start: string,
  end: string,
  { projectId, personId }: ReportFilter,
): Promise<TimeRow[]> {
  const supabase = createClient();
  return fetchAll<TimeRow>((from, to) => {
    let query = supabase
      .from("time_entries")
      .select("user_id, started_at, ended_at, note, task:tasks!inner(title, project_id)")
      .eq("org_id", orgId)
      .not("ended_at", "is", null)
      .gte("started_at", start)
      .lt("started_at", end);
    if (projectId) query = query.eq("task.project_id", projectId);
    if (personId) query = query.eq("user_id", personId);
    return query.order("started_at").order("id").range(from, to) as unknown as PromiseLike<{
      data: TimeRow[] | null;
      error: { message: string } | null;
    }>;
  });
}

// ---- Sprints and workload (migration 0027): null until it is applied ----

export async function fetchSprints(orgId: string): Promise<Sprint[] | null> {
  return rowsOrNull(
    await createClient()
      .from("sprints")
      .select("*")
      .eq("org_id", orgId)
      .order("start_date")
      .order("created_at"),
  );
}

export async function fetchSprintTotals(orgId: string): Promise<Map<string, SprintCounts>> {
  const { data, error } = await createClient().rpc("sprint_totals", { p_org: orgId });
  if (error && !notInstalled(error)) throw error;
  return new Map((data ?? []).map(({ sprint_id, ...counts }) => [sprint_id, counts]));
}

export async function fetchPlanning(
  orgId: string,
  sprintId: string | null,
): Promise<PlanTask[] | null> {
  const { data, error } = await createClient().rpc("planning_tasks", {
    p_org: orgId,
    p_sprint: sprintId,
  });
  if (notInstalled(error)) return null;
  if (error) throw error;
  return data;
}

export async function fetchCapacity(orgId: string): Promise<WorkCapacity[]> {
  return (
    rowsOrNull(await createClient().from("work_capacity").select("*").eq("org_id", orgId)) ?? []
  );
}

// ---- Goals (migration 0028): null until it is applied ----

export type GoalsData = {
  goals: Goal[];
  /** goal id → its targets, oldest first */
  targets: Map<string, GoalTarget[]>;
  /** target id → its tasks, for targets that follow tasks */
  counts: Map<string, TaskCounts>;
};

export async function fetchGoals(orgId: string): Promise<GoalsData | null> {
  const db = createClient();
  const [goals, targets, counts] = await Promise.all([
    db
      .from("goals")
      .select("*")
      .eq("org_id", orgId)
      .order("due_date", { nullsFirst: false })
      .order("created_at"),
    db.from("goal_targets").select("*").eq("org_id", orgId).order("created_at").order("id"),
    db.rpc("goal_task_counts", { p_org: orgId }),
  ]);
  if (notInstalled(goals.error)) return null;
  const error = goals.error ?? targets.error ?? counts.error;
  if (error) throw error;
  const byGoal = new Map<string, GoalTarget[]>();
  for (const t of targets.data ?? []) {
    const list = byGoal.get(t.goal_id);
    if (list) list.push(t);
    else byGoal.set(t.goal_id, [t]);
  }
  return {
    goals: goals.data ?? [],
    targets: byGoal,
    counts: new Map((counts.data ?? []).map((c) => [c.target_id, c])),
  };
}

/** The latest 100. */
export async function fetchGoalUpdates(goalId: string): Promise<GoalUpdate[]> {
  return (
    rowsOrNull(
      await createClient()
        .from("goal_updates")
        .select("*")
        .eq("goal_id", goalId)
        .order("created_at", { ascending: false })
        .limit(100),
    ) ?? []
  );
}
