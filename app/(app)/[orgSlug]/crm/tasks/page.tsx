import { NotReady } from "@/components/crm/not-ready";
import { TasksScreen } from "@/components/crm/tasks-screen";
import type { Filter, Preset } from "@/components/crm/toolbar";
import { listTasksInput, type ListTasks } from "@/lib/api/schemas";
import { listProjects, listTasks } from "@/lib/api/service";
import { ifReady } from "@/lib/crm/automation";
import { PAGE_SIZE } from "@/lib/crm/labels";
import { accepted, orEmpty, ownerFilter, pageNumber, readSearch, type Search } from "@/lib/crm/pages";
import { crmSession } from "@/lib/crm/session";
import { TASK_TYPES } from "@/lib/constants";
import { addDays, todayKey } from "@/lib/dates";

export default async function CrmTasksPage({
  params,
  searchParams,
}: {
  params: Promise<{ orgSlug: string }>;
  searchParams: Search;
}) {
  const [{ orgSlug }, search] = await Promise.all([params, readSearch(searchParams)]);
  const { ctx } = await crmSession(orgSlug);
  const page = pageNumber(search);
  const input = accepted<ListTasks>(listTasksInput, search);
  const [found, projects, person] = await Promise.all([
    ifReady(
      orEmpty(
        listTasks(ctx, {
          ...input,
          in_crm: true,
          sort: input.status === "done" ? "updated" : "due",
          limit: PAGE_SIZE,
          offset: (page - 1) * PAGE_SIZE,
        }).then((r) => ({ data: r.data, total: r.total ?? 0 })),
      ),
    ),
    listProjects(ctx),
    ownerFilter(ctx, "Assignee"),
  ]);
  if (!found)
    return (
      <div className="p-6">
        <NotReady what="Linking tasks to the CRM" migration="0035" />
      </div>
    );
  const filters: Filter[] = [
    { ...person, key: "assignee" },
    { key: "type", label: "Type", options: TASK_TYPES.map((t) => ({ value: t.value, label: t.label })) },
    {
      key: "project_id",
      label: "Project",
      options: projects.data.map((p) => ({ value: p.id, label: p.name })),
    },
  ];
  const presets: Preset[] = [
    { label: "All", params: {} },
    { label: "Open", params: { status: "open" } },
    { label: "Open bugs", params: { status: "open", type: "bug" } },
    { label: "My open tasks", params: { status: "open", assignee: "me" } },
    { label: "Overdue", params: { status: "open", due_to: addDays(todayKey(), -1) } },
    { label: "Done", params: { status: "done" } },
  ];
  return <TasksScreen tasks={found.data} total={found.total} page={page} filters={filters} presets={presets} />;
}
