import { createClient } from "@/lib/supabase/server";
import { BoardView } from "@/components/board/board-view";
import { loadProjectTasks } from "@/lib/task-query";

export default async function BoardPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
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

  return <BoardView initialStatuses={statuses ?? []} initialTasks={tasks} />;
}
