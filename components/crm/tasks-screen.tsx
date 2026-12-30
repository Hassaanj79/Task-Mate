"use client";

import { EmptyState } from "@/components/app/empty-state";
import { useState } from "react";
import Link from "next/link";
import { CheckSquare, Plus } from "lucide-react";
import { useLevel } from "@/components/app/shell-context";
import { useCrm } from "@/components/crm/crm-context";
import { Pages } from "@/components/crm/pages-nav";
import { TextLink } from "@/components/crm/parts";
import { BugMark, DueDay, TaskDialog, TaskStatus } from "@/components/crm/record-tasks";
import { Toolbar, type Filter, type Preset } from "@/components/crm/toolbar";
import { Button } from "@/components/ui/button";
import type { CrmTask } from "@/lib/crm/record-tasks";
import { PAGE_SIZE } from "@/lib/crm/labels";
import { taskHref } from "@/lib/links";

const PATH = { company: "companies", contact: "contacts", deal: "deals" };
const none = <span className="text-muted-foreground/50">–</span>;

export function TasksScreen({
  tasks,
  total,
  page,
  filters,
  presets,
}: {
  tasks: CrmTask[];
  total: number;
  page: number;
  filters: Filter[];
  presets: Preset[];
}) {
  const { orgSlug, canEdit } = useCrm();
  const makes = useLevel("tasks") === 2 && canEdit;
  const [adding, setAdding] = useState(false);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Toolbar
        title="Tasks"
        icon={CheckSquare}
        filters={filters}
        presets={presets}
        searchLabel="Search tasks"
        summary={`${total.toLocaleString("en-US")} ${total === 1 ? "task" : "tasks"}`}
      >
        {makes && (
          <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
            <Plus /> New task
          </Button>
        )}
      </Toolbar>
      <div className="min-h-0 flex-1 overflow-auto bg-card">
        {tasks.length === 0 ? (
          <EmptyState
            className="border-0"
            icon={CheckSquare}
            title="No tasks here"
            text="Tasks linked to a company, contact or deal show up on this page."
          />
        ) : (
          <table className="w-full text-[13px]">
            <thead className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--border)]">
              <tr className="text-left text-xs whitespace-nowrap text-muted-foreground">
                {["Task", "For", "Status", "Assignee", "Due", "Project"].map((h, i) => (
                  <th key={h} scope="col" className={i ? "px-2.5 font-medium" : "py-2.5 pr-2.5 pl-3 font-medium md:pl-5"}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tasks.map((t) => (
                <tr key={t.id} className="h-11.5 border-b hover:bg-muted/60">
                  <td className="max-w-96 min-w-52 pr-2.5 pl-3 md:pl-5">
                    <span className="flex items-center gap-2.5">
                      <TaskStatus status={t.status} />
                      <Link
                        href={taskHref(orgSlug, t.project.id, t.id)}
                        className="truncate font-medium hover:text-primary hover:underline"
                      >
                        {t.title}
                      </Link>
                      {t.type === "bug" && <BugMark />}
                    </span>
                  </td>
                  <td className="max-w-72 truncate px-2.5">
                    {t.crm?.map((r, i) => (
                      <span key={r.link_id}>
                        {i > 0 && ", "}
                        <TextLink href={`/${orgSlug}/crm/${PATH[r.type]}/${r.id}`}>{r.name}</TextLink>
                        {r.type === "deal" && <span className="text-muted-foreground"> (deal)</span>}
                      </span>
                    ))}
                  </td>
                  <td className="px-2.5 whitespace-nowrap">{t.status?.name ?? none}</td>
                  <td className="max-w-48 truncate px-2.5">{t.assignees.map((a) => a.name).join(", ") || none}</td>
                  <td className="px-2.5 whitespace-nowrap">{t.due_date ? <DueDay task={t} /> : none}</td>
                  <td className="max-w-48 truncate px-2.5">{t.project.name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <Pages page={page} pages={Math.ceil(total / PAGE_SIZE)} />
      {adding && <TaskDialog onClose={() => setAdding(false)} />}
    </div>
  );
}
