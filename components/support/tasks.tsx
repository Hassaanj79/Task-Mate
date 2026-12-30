"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Link2, MessageSquare, Plus, Unlink } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/app/empty-state";
import { PageBody, PageHeader } from "@/components/app/page-header";
import { Chip, listClass } from "@/components/app/section";
import { useLevel, useShell } from "@/components/app/shell-context";
import { useChat } from "@/components/chat/chat-context";
import { RecordSearch } from "@/components/crm/link-picker";
import { NotReady } from "@/components/crm/not-ready";
import { BugMark, TaskStatus } from "@/components/crm/record-tasks";
import { shortDay } from "@/components/reports/format";
import { useSupport } from "@/components/support/support-context";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { updateTaskFields } from "@/lib/actions/tasks";
import { priorityMeta } from "@/lib/constants";
import { dayKey, isOverdue } from "@/lib/dates";
import { taskHref } from "@/lib/links";
import { fetchStatuses, qk } from "@/lib/queries";
import { callSupport, fetchTasks, supportKeys } from "@/lib/support/api";
import type { SupportTask, TaskView } from "@/lib/support/types";

type Act = (work: Promise<{ error: string | null }>, said?: string) => Promise<boolean>;

/** All tasks about the customer of a conversation; its data is null before migration 0056. */
export function useCustomerTasks(conversation: string) {
  const { orgId } = useSupport();
  return useQuery({ queryKey: supportKeys.tasks(orgId, conversation), queryFn: () => fetchTasks(orgId, "all", conversation) });
}

/** Where a task stands, to change right here. */
function StatusPicker({ task: t }: { task: SupportTask }) {
  const { orgId, refresh } = useSupport();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const statuses = useQuery({ queryKey: qk.statuses(t.project_id), queryFn: () => fetchStatuses(t.project_id), enabled: open });
  const mark = <TaskStatus status={{ name: t.status ?? "No status", category: t.category } as React.ComponentProps<typeof TaskStatus>["status"]} />;
  if (!t.can_write) return <span className="p-1" title={t.status ?? "No status"}>{mark}</span>;

  async function move(status_id: string) {
    if (status_id === t.status_id) return;
    setBusy(true);
    try {
      const { error } = await updateTaskFields(t.id, orgId, { status_id });
      if (error) toast.error(error);
    } catch {
      toast.error("Couldn't reach the server. Try again.");
    }
    setBusy(false);
    refresh();
    void qc.invalidateQueries({ queryKey: qk.tasks(t.project_id) });
    void qc.invalidateQueries({ queryKey: qk.task(t.id) });
  }

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger disabled={busy} aria-label={`Status of ${t.title}: ${t.status ?? "none"}. Change it`} title={`${t.status ?? "No status"}. Click to change`} className="rounded-md p-1 outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
        {mark}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-48">
        {statuses.data ? (
          statuses.data.map((s) => (
            <DropdownMenuItem key={s.id} onSelect={() => void move(s.id)}>
              <TaskStatus status={s as React.ComponentProps<typeof TaskStatus>["status"]} />
              <span className="truncate">{s.name}</span>
              {s.id === t.status_id && <Check className="ml-auto" />}
            </DropdownMenuItem>
          ))
        ) : (
          <p className="px-2 py-1.5 text-sm text-muted-foreground">{statuses.isError ? "The statuses couldn't be loaded." : "Loading…"}</p>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Task({ task: t, children, note }: { task: SupportTask; /** What can be done with it. */ children?: React.ReactNode; note?: string | null }) {
  const { activeSlug } = useShell();
  const { nameOf } = useChat();
  const done = t.category === "done";
  const late = !done && !!t.due_date && isOverdue(t.due_date);
  const parts = [
    t.status,
    t.priority !== "none" && priorityMeta(t.priority).label,
    t.assignees.map(nameOf).join(", ") || "Nobody",
    t.project,
    note,
    done && t.completed_at && `Done ${shortDay(dayKey(t.completed_at))}`,
  ].filter(Boolean);
  return (
    <div className="flex items-start gap-1.5 text-[13px]">
      <StatusPicker task={t} />
      <div className="min-w-0 flex-1 pt-0.5">
        <Link href={taskHref(activeSlug, t.project_id, t.id)} className="font-medium break-words underline-offset-4 hover:underline">{t.title}</Link>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {t.type === "bug" && <><BugMark /> </>}
          {parts.join(" · ")}
          {!done && t.due_date && <> · <span className={late ? "font-medium text-destructive" : undefined}>{late ? "Overdue, " : "Due "}{shortDay(dayKey(t.due_date))}</span></>}
        </p>
      </div>
      {children}
    </div>
  );
}

/** In a conversation's side panel: what's being done for this customer. */
export function CustomerTasks({ conversation, act, onNew, onOpen }: { conversation: string; act: Act; onNew: () => void; onOpen: (id: string) => void }) {
  const tasks = useCustomerTasks(conversation);
  const { canAnswer } = useSupport();
  const level = useLevel("tasks");
  const [linking, setLinking] = useState(false);
  const [all, setAll] = useState(false);
  // Before migration 0056 there's nothing to show.
  if (tasks.data === null) return null;
  const open = tasks.data?.filter((t) => t.category !== "done") ?? [];
  const done = tasks.data?.filter((t) => t.category === "done") ?? [];

  const row = (t: SupportTask) => (
    <li key={t.id}>
      <Task task={t} note={t.of_company ? "Of their company" : null}>
        {t.conversation && t.conversation !== conversation && (
          <Button variant="ghost" size="icon-xs" aria-label={`Open the chat of ${t.title}`} title="Open the chat it came from" className="text-muted-foreground" onClick={() => onOpen(t.conversation!)}><MessageSquare /></Button>
        )}
        {canAnswer && t.can_write && !t.of_company && (
          <Button variant="ghost" size="icon-xs" aria-label={`Unlink ${t.title}`} title="Not about this customer; the task itself is kept" className="text-muted-foreground" onClick={() => void act(callSupport("unlink_support_task", { p_conversation: conversation, p_task: t.id }), "Task unlinked")}><Unlink /></Button>
        )}
      </Task>
    </li>
  );

  return (
    <section aria-label="Tasks" className="p-4">
      <div className="mb-2 flex items-center gap-1">
        <h3 className="mr-auto text-xs font-semibold text-muted-foreground">Tasks{open.length > 0 && ` (${open.length} open)`}</h3>
        {canAnswer && level > 0 && (
        <Popover open={linking} onOpenChange={setLinking}>
          <PopoverTrigger asChild><Button variant="ghost" size="xs" aria-label="Link an existing task" className="text-muted-foreground"><Link2 /> Link</Button></PopoverTrigger>
          <PopoverContent className="w-80 p-0" align="end">
            <RecordSearch
              kind="task"
              onPick={(t) => {
                setLinking(false);
                if (tasks.data?.some((x) => x.id === t.id && !x.of_company)) return void toast(`${t.name} is already here`);
                void act(callSupport("link_support_task", { p_conversation: conversation, p_task: t.id }), "Task linked");
              }}
            />
          </PopoverContent>
        </Popover>
        )}
        {canAnswer && level === 2 && <Button variant="ghost" size="xs" aria-label="New task" className="text-muted-foreground" onClick={onNew}><Plus /> New</Button>}
      </div>
      {tasks.isPending ? (
        <Skeleton className="h-10" />
      ) : tasks.isError ? (
        <p className="text-muted-foreground">The tasks couldn&apos;t be loaded. <button type="button" className="font-medium underline" onClick={() => void tasks.refetch()}>Try again</button></p>
      ) : open.length === 0 ? (
        <p className="text-muted-foreground">{done.length > 0 ? "Nothing open." : "No tasks for this customer yet."}</p>
      ) : (
        <ul className="-ml-1 space-y-2.5">{open.map(row)}</ul>
      )}
      {done.length > 0 && <Button variant="ghost" size="sm" className="mt-1 -ml-2" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Hide" : "Show"} {done.length} done</Button>}
      {all && <ul className="mt-1.5 -ml-1 space-y-2.5">{done.map(row)}</ul>}
    </section>
  );
}

const VIEWS: { id: Exclude<TaskView, "all">; label: string; none: string }[] = [
  { id: "open", label: "Open", none: "Make one from a conversation: New under Tasks on the right, or Create a task in its menu." },
  { id: "mine", label: "Yours", none: "None of the open tasks from conversations are yours." },
  { id: "done", label: "Done", none: "Tasks from conversations show up here once they're done." },
];

/** All tasks that came from conversations, with who they're for. */
export function SupportTasks() {
  const { orgId, base } = useSupport();
  const path = usePathname();
  const wanted = useSearchParams().get("view");
  const view = VIEWS.find((v) => v.id === wanted) ?? VIEWS[0];
  const tasks = useQuery({ queryKey: supportKeys.tasks(orgId, view.id), queryFn: () => fetchTasks(orgId, view.id, null), placeholderData: keepPreviousData });
  if (tasks.data === null) return <div className="p-3 md:p-5"><NotReady what="Support tasks" migration="0056" /></div>;
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        text="What's being done for customers. When a task is finished, whoever has the chat hears of it, to let the customer know."
        nav={VIEWS.map((v) => <Chip key={v.id} active={v === view} onClick={() => window.history.replaceState(null, "", v === VIEWS[0] ? path : `${path}?view=${v.id}`)}>{v.label}</Chip>)}
      />
      <PageBody>
        {tasks.isPending ? (
          <Skeleton className="h-64 rounded-xl" />
        ) : tasks.isError ? (
          <EmptyState text="The tasks couldn't be loaded."><Button variant="outline" onClick={() => void tasks.refetch()}>Try again</Button></EmptyState>
        ) : tasks.data.length === 0 ? (
          <EmptyState title={view.id === "done" ? "Nothing done yet" : "No open tasks"} text={view.none} />
        ) : (
          <>
            <ul className={listClass} aria-busy={tasks.isPlaceholderData}>
              {tasks.data.map((t) => (
                <li key={t.id} className="px-3 py-3">
                  <Task task={t}>
                    {t.conversation && (
                      <Button asChild variant="outline" size="sm" className="max-w-48">
                        <Link href={`${base}?c=${t.conversation}`} title={`Open the chat with ${t.customer}`}><MessageSquare /><span className="truncate">{t.customer}</span></Link>
                      </Button>
                    )}
                  </Task>
                </li>
              ))}
            </ul>
            {tasks.data.length >= 200 && <p className="text-center text-xs text-muted-foreground">Only the first 200 are shown.</p>}
          </>
        )}
      </PageBody>
    </div>
  );
}
