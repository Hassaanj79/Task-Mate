"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { ArrowUpRight, Bug, CheckCircle2, Circle, CircleDot, Link2, Plus, SquareCheck, X } from "lucide-react";
import { ToneIcon } from "@/components/app/tone-icon";
import { toast } from "sonner";
import { useLevel } from "@/components/app/shell-context";
import { useCrm } from "@/components/crm/crm-context";
import { LinkPicker, RecordSearch, type Linked } from "@/components/crm/link-picker";
import { selectClass } from "@/components/crm/parts";
import { shortDay } from "@/components/reports/format";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { addTask, linkTask, taskProjects, unlinkTask } from "@/lib/actions/crm-links";
import type { CrmTask, RecordTasks } from "@/lib/crm/record-tasks";
import { PRIORITIES, priorityMeta, TASK_TYPES } from "@/lib/constants";
import { isOverdue } from "@/lib/dates";
import { taskHref } from "@/lib/links";
import { cn } from "@/lib/utils";

export function TaskStatus({ status }: { status: CrmTask["status"] }) {
  const Icon = status?.category === "done" ? CheckCircle2 : status?.category === "active" ? CircleDot : Circle;
  return (
    <Icon
      aria-label={status?.name ?? "No status"}
      className={cn(
        "size-4 shrink-0",
        status?.category === "done" ? "text-success" : status?.category === "active" ? "text-info" : "text-muted-foreground",
      )}
    />
  );
}

export const BugMark = () => (
  <span className="inline-flex shrink-0 items-center gap-1 rounded bg-destructive/10 px-1.5 py-px align-middle text-[11px] font-semibold text-destructive">
    <Bug aria-hidden className="size-3" /> Bug
  </span>
);

export function DueDay({ task }: { task: CrmTask }) {
  if (!task.due_date) return null;
  const late = task.status?.category !== "done" && isOverdue(task.due_date);
  return <span className={late ? "font-medium text-destructive" : ""}>{late ? "Overdue, " : ""}{shortDay(task.due_date)}</span>;
}

/** The tasks of a company, contact or deal. */
export function RecordTasksCard({
  kind,
  record,
  tasks,
  plain = false,
  onChanged,
}: {
  kind: "company" | "contact" | "deal";
  record: { id: string; name: string };
  tasks: RecordTasks;
  /** Without a frame, for the side panel. */
  plain?: boolean;
  onChanged?: () => void;
}) {
  const { orgSlug, canEdit } = useCrm();
  // Making a task is for who can change tasks too.
  const makes = useLevel("tasks") === 2 && canEdit;
  const [adding, setAdding] = useState<"task" | "bug" | null>(null);
  const [linking, setLinking] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [busy, start] = useTransition();
  const about = { [`${kind}_id`]: record.id };
  const all = [...tasks.open, ...tasks.done];

  const apply = (work: () => Promise<{ error: string | null }>, done: string) =>
    start(async () => {
      const { error } = await work();
      if (error) return void toast.error(error);
      toast.success(done);
      onChanged?.();
    });

  const row = (t: CrmTask) => {
    const link = t.crm?.find((l) => l.id === record.id);
    return (
      <li key={t.id} className="group/row flex items-start gap-2.5 text-[13px]">
        <span className="pt-0.5">
          <TaskStatus status={t.status} />
        </span>
        <div className="min-w-0 flex-1">
          <Link
            href={taskHref(orgSlug, t.project.id, t.id)}
            className="block font-medium break-words underline-offset-4 hover:text-primary hover:underline"
          >
            {t.title}
          </Link>
          {t.text && <p className="mt-0.5 line-clamp-2 text-xs break-words text-secondary-foreground">{t.text}</p>}
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t.type === "bug" && <><BugMark /> </>}
            {[t.priority !== "none" && priorityMeta(t.priority).label, t.status?.name, t.assignees.map((a) => a.name).join(", ") || "Nobody", t.project.name, t.type === "bug" && `Reported ${shortDay(t.created_at.slice(0, 10))}`]
              .filter(Boolean)
              .join(" · ")}
            {t.due_date && " · "}
            <DueDay task={t} />
          </p>
        </div>
        <Link
          href={taskHref(orgSlug, t.project.id, t.id)}
          aria-label={`Open ${t.title}`}
          title="Open the task"
          className="rounded-md p-1 text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <ArrowUpRight className="size-3.5" />
        </Link>
        {link && canEdit && (
          <Button
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
            aria-label={`Unlink ${t.title}`}
            title="Unlink; the task itself is kept"
            disabled={busy}
            onClick={() => apply(() => unlinkTask(orgSlug, link.link_id), "Task unlinked")}
          >
            <X />
          </Button>
        )}
      </li>
    );
  };

  return (
    <section aria-label="Tasks" className={plain ? "" : "rounded-xl border bg-card p-4"}>
      <div className="mb-2 flex min-h-6 items-center justify-between">
        <h2 className="flex items-center gap-2.5 text-sm font-semibold">
          <ToneIcon icon={SquareCheck} tone="blue" />
          <span>
          Tasks
          {tasks.open_total > 0 && (
            <span className="ml-1.5 text-xs font-normal text-muted-foreground">
              {tasks.open_total.toLocaleString("en-US")} open
              {tasks.open_bugs > 0 && `, ${tasks.open_bugs.toLocaleString("en-US")} ${tasks.open_bugs === 1 ? "bug" : "bugs"}`}
            </span>
          )}
          </span>
        </h2>
        <span className="flex gap-0.5">
          {canEdit && (
            <Popover open={linking} onOpenChange={setLinking}>
              <PopoverTrigger asChild>
                <Button
                  variant="ghost"
                  size="xs"
                  className="text-muted-foreground"
                  aria-label="Link an existing task"
                  disabled={busy}
                >
                  <Link2 /> Link
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-80 gap-0 p-0" align="end">
                <RecordSearch
                  kind="task"
                  onPick={(t) => {
                    setLinking(false);
                    if (all.some((x) => x.id === t.id)) toast(`${t.name} is already here`);
                    else apply(() => linkTask(orgSlug, { task_id: t.id, ...about }), "Task linked");
                  }}
                />
              </PopoverContent>
            </Popover>
          )}
          {makes && (
            <>
              <Button variant="ghost" size="xs" className="text-muted-foreground" aria-label="Report a bug" onClick={() => setAdding("bug")}>
                <Bug /> Bug
              </Button>
              <Button
                variant="ghost"
                size="xs"
                className="text-muted-foreground"
                aria-label="New task"
                onClick={() => setAdding("task")}
              >
                <Plus /> New
              </Button>
            </>
          )}
        </span>
      </div>
      {tasks.open.length === 0 && (
        <p className="text-[13px] text-muted-foreground">{tasks.done_total > 0 ? "Nothing open" : "None"}</p>
      )}
      <ul className="space-y-2.5">{tasks.open.map(row)}</ul>
      {tasks.done_total > 0 && (
        <button
          type="button"
          aria-expanded={showDone}
          onClick={() => setShowDone(!showDone)}
          className="mt-2.5 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          {showDone ? "Hide" : "Show"} {tasks.done_total.toLocaleString("en-US")} done
        </button>
      )}
      {showDone && <ul className="mt-2.5 space-y-2.5">{tasks.done.map(row)}</ul>}
      {(tasks.open_total > tasks.open.length || (showDone && tasks.done_total > tasks.done.length)) && (
        <Link
          href={`/${orgSlug}/crm/tasks?${kind}_id=${record.id}`}
          className="mt-2 block text-xs font-medium text-primary hover:underline"
        >
          Show all
        </Link>
      )}
      {adding && <TaskDialog type={adding} about={{ kind, ...record }} onClose={() => setAdding(null)} onSaved={onChanged} />}
    </section>
  );
}

const LAST = "crm-task-project";

/** A new task for a record, or for a company chosen here. Render it only while it's open. */
export function TaskDialog({
  type = "task",
  about,
  onClose,
  onSaved,
}: {
  type?: "task" | "bug";
  about?: { kind: "company" | "contact" | "deal"; id: string; name: string };
  onClose: () => void;
  onSaved?: () => void;
}) {
  const { orgSlug, people, me } = useCrm();
  const [projects, setProjects] = useState<{ id: string; name: string }[] | null>(null);
  const [project, setProject] = useState("");
  const [company, setCompany] = useState<Linked>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    void taskProjects(orgSlug).then((result) => {
      if (!current) return;
      if (result.error !== null) return setError(result.error);
      setProjects(result.data);
      // Usually the same one as last time.
      let last: string | null = null;
      try {
        last = localStorage.getItem(LAST);
      } catch {}
      setProject((result.data.find((p) => p.id === last) ?? result.data[0])?.id ?? "");
    });
    return () => {
      current = false;
    };
  }, [orgSlug]);

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    if (!about && !company) return setError("Choose the company it's for.");
    setBusy(true);
    setError(null);
    const who = String(form.get("who"));
    const result = await addTask(orgSlug, {
      title: String(form.get("title")),
      project_id: project,
      type: String(form.get("type")),
      priority: String(form.get("priority")),
      ...(who && { assignees: [who] }),
      ...(form.get("due") && { due_date: String(form.get("due")) }),
      ...(String(form.get("text")).trim() && { description: String(form.get("text")) }),
      ...(about ? { [`${about.kind}_id`]: about.id } : { company_id: company!.id }),
    });
    setBusy(false);
    if (result.error !== null) return setError(result.error);
    try {
      localStorage.setItem(LAST, project);
    } catch {}
    toast.success(form.get("type") === "bug" ? "Bug added" : "Task added", {
      action: {
        label: "Open",
        onClick: () => window.location.assign(taskHref(orgSlug, project, result.data.id)),
      },
    });
    onClose();
    onSaved?.();
  }

  const label = "mb-1.5 block text-sm font-medium";
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={save} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{type === "bug" ? "Report a bug" : "New task"}</DialogTitle>
            <DialogDescription>
              {about ? `For ${about.name}. It's also on the project's board.` : "It's also on the project's board."}
            </DialogDescription>
          </DialogHeader>
          {projects?.length === 0 ? (
            <p className="text-sm text-muted-foreground">Create a project under Tasks first: every task is in one.</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="task-title" className={label}>
                  {type === "bug" ? "What goes wrong" : "Title"} <span className="text-destructive">*</span>
                </label>
                <Input id="task-title" name="title" required maxLength={500} autoFocus />
              </div>
              {!about && (
                <div className="sm:col-span-2">
                  <span className={label}>
                    Company <span className="text-destructive">*</span>
                  </span>
                  <LinkPicker kind="company" label="Company" value={company} onChange={setCompany} />
                </div>
              )}
              <div>
                <label htmlFor="task-type" className={label}>
                  Type
                </label>
                <select id="task-type" name="type" className={selectClass} defaultValue={type}>
                  {TASK_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="task-priority" className={label}>
                  Priority
                </label>
                <select id="task-priority" name="priority" className={selectClass} defaultValue={type === "bug" ? "high" : "none"}>
                  {PRIORITIES.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="task-project" className={label}>
                  Project
                </label>
                <select
                  id="task-project"
                  className={selectClass}
                  value={project}
                  disabled={!projects}
                  onChange={(e) => setProject(e.target.value)}
                >
                  {!projects && <option value="">Loading…</option>}
                  {projects?.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="task-who" className={label}>
                  Assignee
                </label>
                <select id="task-who" name="who" className={selectClass} defaultValue={me}>
                  <option value="">Nobody</option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="task-due" className={label}>
                  Due date
                </label>
                <Input id="task-due" name="due" type="date" />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="task-text" className={label}>
                  Description
                </label>
                <textarea
                  id="task-text"
                  name="text"
                  rows={3}
                  maxLength={50000}
                  className={cn(selectClass, "h-auto py-2")}
                />
              </div>
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !project}>
              {type === "bug" ? "Add bug" : "Add task"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
