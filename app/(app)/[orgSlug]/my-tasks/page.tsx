import { requireModule, getUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { Task } from "@/lib/database.types";
import { MyTasksView, type MyTask } from "@/components/screens/my-tasks-view";

type MineRow = Pick<
  Task,
  "id" | "title" | "due_date" | "priority" | "status_id" | "project_id" | "parent_id"
>;

export default async function MyTasksPage({
  params,
}: {
  params: Promise<{ orgSlug: string }>;
}) {
  const { orgSlug } = await params;
  const [org, user] = await Promise.all([requireModule(orgSlug, "tasks"), getUser()]);
  const supabase = await createClient();

  const [{ data: tasks }, { data: projects }, { data: statuses }] =
    await Promise.all([
      supabase
        .from("tasks")
        .select(
          "id, title, due_date, priority, status_id, project_id, parent_id, task_assignees!inner(user_id)",
        )
        .eq("org_id", org.id)
        .eq("task_assignees.user_id", user!.id)
        .is("archived_at", null),
      supabase.from("projects").select("id, name, color, icon").eq("org_id", org.id),
      supabase
        .from("task_statuses")
        .select("id, name, color, category, project_id")
        .eq("org_id", org.id),
    ]);

  const mine = (tasks ?? []) as unknown as MineRow[];

  // Subtasks assigned to me are listed too, labelled with their parent.
  const parentIds = [...new Set(mine.map((t) => t.parent_id).filter((id) => id !== null))];
  const { data: parents } = parentIds.length
    ? await supabase.from("tasks").select("id, title").in("id", parentIds)
    : { data: [] };
  const parentTitle = new Map((parents ?? []).map((p) => [p.id, p.title]));

  const statusById = new Map((statuses ?? []).map((s) => [s.id, s]));
  const projectById = new Map((projects ?? []).map((p) => [p.id, p]));

  const rows: MyTask[] = mine.map((t) => ({
    id: t.id,
    title: t.title,
    parentTitle: t.parent_id ? parentTitle.get(t.parent_id) ?? null : null,
    due_date: t.due_date,
    priority: t.priority,
    projectId: t.project_id,
    projectName: projectById.get(t.project_id)?.name ?? "Project",
    projectColor: projectById.get(t.project_id)?.color ?? null,
    projectIcon: projectById.get(t.project_id)?.icon ?? null,
    statusName: t.status_id ? statusById.get(t.status_id)?.name ?? null : null,
    statusColor: t.status_id ? statusById.get(t.status_id)?.color ?? null : null,
    done: t.status_id ? statusById.get(t.status_id)?.category === "done" : false,
  }));

  return <MyTasksView orgSlug={orgSlug} tasks={rows} />;
}
