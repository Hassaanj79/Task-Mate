"use client";

import { useRouter } from "next/navigation";
import { Circle, CheckCircle2 } from "lucide-react";
import { EmptyState } from "@/components/app/empty-state";
import { PageBody, PageHeader } from "@/components/app/page-header";
import { listClass, Section } from "@/components/app/section";
import { PriorityFlag, DueDateBadge } from "@/components/task/task-bits";
import { ProjectIcon } from "@/components/project/project-icon";
import { dayKey, isOverdue, todayKey } from "@/lib/dates";
import type { Tone } from "@/lib/crm/tones";
import { taskHref } from "@/lib/links";
import type { TaskPriority } from "@/lib/database.types";

export type MyTask = {
  id: string;
  title: string;
  parentTitle: string | null;
  due_date: string | null;
  priority: TaskPriority;
  projectId: string;
  projectName: string;
  projectColor: string | null;
  projectIcon: string | null;
  statusName: string | null;
  statusColor: string | null;
  done: boolean;
};

export function MyTasksView({
  orgSlug,
  tasks,
}: {
  orgSlug: string;
  tasks: MyTask[];
}) {
  const router = useRouter();
  const today = todayKey();

  const groups: { id: string; label: string; rows: MyTask[]; tone: Tone }[] = [
    {
      id: "overdue",
      label: "Overdue",
      tone: "red",
      rows: tasks.filter(
        (t) => !t.done && t.due_date && isOverdue(t.due_date, today),
      ),
    },
    {
      id: "today",
      label: "Today",
      tone: "orange",
      rows: tasks.filter((t) => !t.done && t.due_date && dayKey(t.due_date) === today),
    },
    {
      id: "upcoming",
      label: "Upcoming",
      tone: "blue",
      rows: tasks.filter(
        (t) => !t.done && t.due_date && dayKey(t.due_date) > today,
      ),
    },
    {
      id: "nodate",
      label: "No due date",
      tone: "slate",
      rows: tasks.filter((t) => !t.done && !t.due_date),
    },
    { id: "done", label: "Completed", tone: "green", rows: tasks.filter((t) => t.done) },
  ];

  function open(t: MyTask) {
    router.push(taskHref(orgSlug, t.projectId, t.id));
  }

  return (
    <div className="flex h-full flex-col">
      <PageHeader text="Everything assigned to you, in every project." />
      <PageBody>
        {tasks.length === 0 && (
          <EmptyState title="Nothing assigned to you yet" text="Tasks show up here as soon as someone gives you one." />
        )}
        {groups.map(
          (g) =>
            g.rows.length > 0 && (
              <Section key={g.id} title={g.label} count={g.rows.length} tone={g.tone}>
                <div className={listClass}>
                  {g.rows.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => open(t)}
                      className="flex h-11.5 w-full items-center gap-3 px-4 text-left transition hover:bg-muted"
                    >
                      {t.done ? (
                        <CheckCircle2
                          className="size-[18px] shrink-0"
                          style={{ color: "var(--success)" }}
                        />
                      ) : (
                        <Circle
                          className="size-[18px] shrink-0"
                          style={{ color: t.statusColor ?? "#94a3b8" }}
                        />
                      )}
                      <span
                        className={`grow truncate text-[13.5px] font-medium ${
                          t.done ? "text-muted-foreground line-through" : ""
                        }`}
                      >
                        {t.title}
                        {t.parentTitle && (
                          <span className="ml-2 text-xs font-normal text-muted-foreground">
                            in {t.parentTitle}
                          </span>
                        )}
                      </span>
                      <span className="flex max-w-36 items-center gap-1.5 truncate text-xs font-medium text-muted-foreground max-sm:hidden">
                        <ProjectIcon
                          icon={t.projectIcon}
                          className="size-3.5"
                          style={{ color: t.projectColor ?? undefined }}
                        />
                        {t.projectName}
                      </span>
                      {t.due_date && <DueDateBadge due={t.due_date} done={t.done} />}
                      <PriorityFlag priority={t.priority} />
                    </button>
                  ))}
                </div>
              </Section>
            ),
        )}
      </PageBody>
    </div>
  );
}
