import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Task } from "@/lib/database.types";

// Shared by the server pages (first paint) and the browser queries.

export type TaskWithLabels = Task & {
  label_ids: string[];
  /** Everyone assigned, earliest first. assignee_id is the first of these. */
  assignee_ids: string[];
  comment_count: number;
  /** Status of each direct subtask, for "2/5" progress. */
  subtask_status_ids: (string | null)[];
};

// Related rows are embedded per task: a separate unfiltered query would be cut
// off at the API's 1,000-row limit.
export const TASK_SELECT =
  "*, task_labels(label_id), task_assignees(user_id, assigned_at), comments!comments_task_id_fkey(count)";

type EmbeddedTask = Task & {
  task_labels: { label_id: string }[];
  task_assignees: { user_id: string; assigned_at: string }[];
  comments: { count: number }[];
};

export function shapeTask(row: unknown): TaskWithLabels {
  const { task_labels, task_assignees, comments, ...task } = row as EmbeddedTask;
  return {
    ...task,
    label_ids: task_labels.map((l) => l.label_id),
    assignee_ids: [...task_assignees]
      .sort((a, b) => a.assigned_at.localeCompare(b.assigned_at))
      .map((a) => a.user_id),
    comment_count: comments[0]?.count ?? 0,
    subtask_status_ids: [],
  };
}

const PAGE = 1000;

/** Read every row of a query, a page at a time. The query needs a stable order. */
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{
    data: T[] | null;
    error: { message: string } | null;
  }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE) return rows;
  }
}

/** A project's top-level tasks, with progress of their subtasks. */
export async function loadProjectTasks(
  supabase: SupabaseClient<Database>,
  projectId: string,
): Promise<TaskWithLabels[]> {
  const rows = await fetchAll<unknown>((from, to) =>
    supabase
      .from("tasks")
      .select(TASK_SELECT)
      .eq("project_id", projectId)
      .is("archived_at", null)
      .order("position", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to),
  );
  const all = rows.map(shapeTask);
  const byId = new Map(all.map((t) => [t.id, t]));
  for (const t of all)
    if (t.parent_id) byId.get(t.parent_id)?.subtask_status_ids.push(t.status_id);
  return all.filter((t) => t.parent_id === null);
}
