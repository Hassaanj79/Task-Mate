import "server-only";
import { createClient } from "@/lib/supabase/server";
import { loadProjectTasks } from "@/lib/task-query";

/** First paint of any project view: its columns and top-level tasks. */
export async function loadProjectView(params: Promise<{ projectId: string }>) {
  const { projectId } = await params;
  const supabase = await createClient();
  const [{ data: statuses }, tasks] = await Promise.all([
    supabase
      .from("task_statuses")
      .select("*")
      .eq("project_id", projectId)
      .order("position", { ascending: true }),
    loadProjectTasks(supabase, projectId),
  ]);
  return { initialStatuses: statuses ?? [], initialTasks: tasks };
}
