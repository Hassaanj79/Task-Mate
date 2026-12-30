import { redirect } from "next/navigation";
import { getActiveOrg, getProfile, startOf } from "@/lib/auth";
import { canSee, roleIn } from "@/lib/rbac";
import { createClient } from "@/lib/supabase/server";
import { HomeHeader } from "@/components/screens/home-header";
import { PageBody } from "@/components/app/page-header";
import { ProjectGrid } from "@/components/project/project-grid";
import { DashboardPanels } from "@/components/screens/dashboard-panels";
import { fetchAll } from "@/lib/task-query";
import { addDays, dayKey, todayKey } from "@/lib/dates";
import type { Profile, Task } from "@/lib/database.types";

type DashboardTask = Pick<
  Task,
  "id" | "title" | "project_id" | "parent_id" | "status_id" | "due_date"
> & { task_assignees: { user_id: string }[] };

export default async function OrgDashboard({
  params,
}: {
  params: Promise<{ orgSlug: string }>;
}) {
  const { orgSlug } = await params;
  const [org, profile] = await Promise.all([getActiveOrg(orgSlug), getProfile()]);
  // Everyone lands here; not everyone has tasks.
  if (!canSee(org, "tasks")) redirect(startOf(orgSlug, org));

  const supabase = await createClient();
  const [
    { data: allProjects },
    { data: statuses },
    taskRows,
    { data: memberRows },
    { data: activityRows },
  ] = await Promise.all([
    supabase
      .from("projects")
      .select("*")
      .eq("org_id", org.id)
      .order("created_at", { ascending: true }),
    supabase
      .from("task_statuses")
      .select("id, color, category")
      .eq("org_id", org.id),
    fetchAll<unknown>((from, to) =>
      supabase
        .from("tasks")
        .select(
          "id, title, project_id, parent_id, status_id, due_date, task_assignees(user_id)",
        )
        .eq("org_id", org.id)
        .is("archived_at", null)
        .order("id")
        .range(from, to),
    ),
    supabase
      .from("organization_members")
      .select("profiles(*)")
      .eq("org_id", org.id),
    supabase
      .from("activity_log")
      .select(
        "id, action, created_at, actor:profiles!activity_log_actor_id_fkey(*), task:tasks(id, title, project_id)",
      )
      .eq("org_id", org.id)
      .order("created_at", { ascending: false })
      .limit(6),
  ]);

  const statusById = new Map((statuses ?? []).map((s) => [s.id, s]));
  const myOpenTasks: DashboardTask[] = [];

  const stats = new Map<
    string,
    { total: number; done: number; assignees: Set<string> }
  >();
  const soonCutoff = addDays(todayKey(), 7);
  let dueSoon = 0;
  let completed = 0;

  for (const t of taskRows as DashboardTask[]) {
    const isDone = t.status_id
      ? statusById.get(t.status_id)?.category === "done"
      : false;
    const assignees = t.task_assignees.map((a) => a.user_id);
    if (!isDone && profile && assignees.includes(profile.id)) myOpenTasks.push(t);
    // Project totals count top-level tasks, as on the board.
    if (t.parent_id) continue;

    const st = stats.get(t.project_id) ?? {
      total: 0,
      done: 0,
      assignees: new Set<string>(),
    };
    st.total += 1;
    if (isDone) st.done += 1;
    for (const id of assignees) st.assignees.add(id);
    stats.set(t.project_id, st);

    if (isDone) completed += 1;
    else if (t.due_date && dayKey(t.due_date) <= soonCutoff) dueSoon += 1;
  }
  const assignedToMe = myOpenTasks.length;

  const members = (memberRows ?? [])
    .map((r) => r.profiles as unknown as Profile)
    .filter(Boolean);
  const memberById = new Map(members.map((m) => [m.id, m]));

  const projectsWithStats = (allProjects ?? []).filter((p) => p.parent_id === null).map((p) => {
    const st = stats.get(p.id) ?? { total: 0, done: 0, assignees: new Set() };
    return {
      ...p,
      taskCount: st.total,
      doneCount: st.done,
      pct: st.total ? Math.round((st.done / st.total) * 100) : 0,
      assignees: [...st.assignees]
        .map((id) => memberById.get(id))
        .filter(Boolean) as Profile[],
    };
  });

  // "My upcoming tasks" — assigned to me, not done, soonest first.
  const projectById = new Map((allProjects ?? []).map((p) => [p.id, p]));
  const upcoming = myOpenTasks
    .sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"))
    .slice(0, 5)
    .map((t) => {
      const proj = projectById.get(t.project_id);
      return {
        id: t.id,
        title: t.title,
        due: t.due_date,
        projectId: t.project_id,
        projectName: proj?.name ?? "Project",
        projectColor: proj?.color ?? null,
        projectIcon: proj?.icon ?? null,
        statusColor: t.status_id ? statusById.get(t.status_id)?.color ?? null : null,
      };
    });

  const activity = (activityRows ?? []).map((a) => {
    const actor = a.actor as unknown as Profile | null;
    const task = a.task as unknown as { id: string; title: string; project_id: string } | null;
    return {
      id: a.id,
      action: a.action,
      created_at: a.created_at,
      actor,
      taskId: task?.id ?? null,
      taskTitle: task?.title ?? "a task",
      projectId: task?.project_id ?? null,
    };
  });

  return (
    <div className="flex h-full flex-col">
      <HomeHeader />
      <PageBody width="wide" className="space-y-6">
        <ProjectGrid
          orgId={org.id}
          orgSlug={orgSlug}
          role={roleIn(org, "tasks")}
          stats={{
            assignedToMe,
            dueSoon,
            completed,
            projectCount: projectsWithStats.filter((p) => !p.archived).length,
          }}
          projects={projectsWithStats}
        />
        <DashboardPanels orgSlug={orgSlug} upcoming={upcoming} activity={activity} />
      </PageBody>
    </div>
  );
}
