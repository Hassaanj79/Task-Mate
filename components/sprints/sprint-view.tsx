"use client";

import { EmptyState } from "@/components/app/empty-state";
import { PageBody, PageHeader } from "@/components/app/page-header";
import { Lines } from "@/components/app/screen-skeleton";
import { ToneIcon } from "@/components/app/tone-icon";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CheckCircle2, CircleDashed, Hourglass, MoreHorizontal, Plus, Timer, X } from "lucide-react";
import { toast } from "sonner";
import { count, planned, shortDay } from "@/components/reports/format";
import {
  Card,
  ChartCard,
  HeadRow,
  Notice,
  Num,
  Scroller,
  Tile,
} from "@/components/reports/parts";
import { AddTasksDialog } from "@/components/sprints/add-tasks-dialog";
import { SprintDialog } from "@/components/sprints/sprint-dialog";
import { useSprints } from "@/components/sprints/use-sprints";
import { AssigneeAvatar, AvatarStack } from "@/components/task/task-bits";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToday } from "@/components/views/use-project-view";
import { bulkUpdateTasks } from "@/lib/actions/bulk";
import { completeSprint, deleteSprint } from "@/lib/actions/sprints";
import { todayKey } from "@/lib/dates";
import { displayName } from "@/lib/format";
import { taskHref } from "@/lib/links";
import { fetchCapacity, fetchPlanning, qk } from "@/lib/queries";
import { sprintDates, sprintState, STATE_LABEL } from "@/lib/sprints";
import {
  burndown,
  capacityBetween,
  DEFAULT_CAPACITY,
  remainingMinutes,
  type PlanTask,
} from "@/lib/workload";
import { cn } from "@/lib/utils";
import { canWrite } from "@/lib/rbac";
import type { OrgDirectory } from "@/lib/org-directory";
import type { Sprint, WorkCapacity } from "@/lib/database.types";

const NONE = "none";
const plural = (n: number, word: string) => `${count(n)} ${word}${n === 1 ? "" : "s"}`;
const sum = (tasks: PlanTask[], of: (t: PlanTask) => number) =>
  tasks.reduce((n, t) => n + of(t), 0);

export function SprintView({
  sprintId,
  directory,
}: {
  sprintId: string;
  directory: OrgDirectory;
}) {
  const { orgId, orgSlug } = directory;
  const { sprints, available, missing, error } = useSprints(orgId);
  const sprint = sprints.find((s) => s.id === sprintId);
  const planning = useQuery({
    queryKey: qk.planning(orgId, sprintId),
    queryFn: () => fetchPlanning(orgId, sprintId),
    enabled: Boolean(sprint),
    staleTime: 0,
  });
  const capacity = useQuery({
    queryKey: qk.capacity(orgId),
    queryFn: () => fetchCapacity(orgId),
    enabled: Boolean(sprint),
  });
  const failed = error || planning.error || capacity.error;

  return (
    <div className="flex h-full flex-col">
      <PageHeader title={sprint?.name ?? "Sprint"} back={{ href: `/${orgSlug}/sprints`, label: "Sprints" }} />
      <PageBody width="list">
          {missing ? (
            <Notice>
              Sprints aren&apos;t set up yet. Someone with access to the database needs to apply
              migration 0027.
            </Notice>
          ) : available && !sprint ? (
            <EmptyState title="This sprint no longer exists">
              <Button asChild variant="outline" size="sm">
                <Link href={`/${orgSlug}/sprints`}>All sprints</Link>
              </Button>
            </EmptyState>
          ) : sprint && planning.data && capacity.data ? (
            <SprintBody
              sprint={sprint}
              sprints={sprints}
              tasks={planning.data}
              capacity={capacity.data}
              directory={directory}
            />
          ) : failed ? (
            <Notice>Couldn&apos;t load the sprint. Reload the page to try again.</Notice>
          ) : (
            <Lines />
          )}
      </PageBody>
    </div>
  );
}

type Open = "edit" | "add" | "complete" | "delete" | null;

function SprintBody({
  sprint,
  sprints,
  tasks,
  capacity,
  directory,
}: {
  sprint: Sprint;
  sprints: Sprint[];
  tasks: PlanTask[];
  capacity: WorkCapacity[];
  directory: OrgDirectory;
}) {
  const { orgId } = directory;
  const today = useToday();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<Open>(null);
  const state = sprintState(sprint, today);
  const finished = state === "finished";

  const refresh = () => {
    for (const key of ["sprints", "planning", "tasks", "task", "activity"])
      void queryClient.invalidateQueries({ queryKey: [key] });
  };

  const top = tasks.filter((t) => t.parent_id === null);
  const live = {
    tasks: top.length,
    done: top.filter((t) => t.completed_at).length,
    minutes: sum(tasks, (t) => t.estimate_minutes ?? 0),
    done_minutes: sum(tasks, (t) => (t.completed_at ? (t.estimate_minutes ?? 0) : 0)),
  };
  // A finished sprint only keeps its finished tasks; the rest moved on.
  const totals = sprint.result ?? live;
  const left = sum(tasks, (t) => remainingMinutes(t) ?? 0);
  const tracked = sum(tasks, (t) => t.tracked_seconds);

  const parents = new Set(tasks.map((t) => t.parent_id));
  const unestimated = tasks.filter(
    (t) => !t.completed_at && t.estimate_minutes === null && !parents.has(t.id),
  ).length;

  const dayOf = (timestamp: string) => todayKey(new Date(timestamp));
  const lastDay = sprint.completed_at ? dayOf(sprint.completed_at) : today;
  const burn = burndown(tasks, sprint, lastDay < today ? lastDay : today, dayOf, {
    tasks: Math.max(0, totals.tasks - live.tasks),
    minutes: Math.max(0, totals.minutes - live.minutes),
  });
  const inHours = burn.unit === "minutes";
  const scale = (n: number) => (inHours ? n / 60 : n);

  const daysLeft = Math.round((Date.parse(sprint.end_date) - Date.parse(today)) / 86_400_000) + 1;
  const when =
    state === "upcoming"
      ? `Starts ${shortDay(sprint.start_date)}`
      : finished
        ? `Finished ${shortDay(lastDay)}`
        : daysLeft > 0
          ? `${plural(daysLeft, "day")} left`
          : `Ended ${shortDay(sprint.end_date)}`;

  return (
    <>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge variant={state === "current" ? "default" : "secondary"}>
              {STATE_LABEL[state]}
            </Badge>
            <span>{sprintDates(sprint)}</span>
            <span className="text-muted-foreground">{when}</span>
          </div>
          {sprint.goal && (
            <p className="mt-2 text-sm break-words whitespace-pre-wrap">{sprint.goal}</p>
          )}
        </div>
        {canWrite(directory.role) && (
        <div className="flex items-center gap-2">
          {!finished && (
            <>
              <Button size="sm" variant="outline" onClick={() => setOpen("add")}>
                <Plus className="size-4" />
                Add tasks
              </Button>
              {state === "current" && (
                <Button size="sm" onClick={() => setOpen("complete")}>
                  <Check className="size-4" />
                  Finish sprint
                </Button>
              )}
            </>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon" variant="ghost" className="size-8" aria-label="Sprint options">
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setOpen("edit")}>Edit</DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={() => setOpen("delete")}>
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile
          label="Tasks done"
          tone="green"
          icon={<ToneIcon icon={CheckCircle2} />}
          value={`${count(totals.done)} of ${count(totals.tasks)}`}
          note={totals.tasks ? `${Math.round((totals.done / totals.tasks) * 100)}%` : "No tasks yet"}
        />
        <Tile
          label="Estimated work"
          tone="blue"
          icon={<ToneIcon icon={Hourglass} />}
          value={totals.minutes ? planned(totals.minutes) : "–"}
          note={totals.minutes ? `${planned(totals.done_minutes)} finished` : "No estimates"}
        />
        {finished ? (
          <Tile
            label="Not finished"
            tone="slate"
            icon={<ToneIcon icon={CircleDashed} />}
            value={count(totals.tasks - totals.done)}
            note="Moved on when the sprint ended"
          />
        ) : (
          <Tile
            label="Work left"
            tone="amber"
            icon={<ToneIcon icon={Hourglass} />}
            value={planned(left)}
            note={unestimated ? `${plural(unestimated, "task")} without an estimate` : "By the estimates"}
          />
        )}
        <Tile
          label="Time tracked"
          tone="violet"
          icon={<ToneIcon icon={Timer} />}
          value={planned(tracked / 60)}
          note="On this sprint's tasks, ever"
        />
      </dl>

      {state !== "upcoming" && (
        <ChartCard
          title="Burndown"
          subtitle={inHours ? "Estimated hours left at the end of each day" : "Tasks left at the end of each day"}
          kind="line"
          list={burn.days.map((d) => ({ from: d, to: d }))}
          series={[
            { name: "Left", color: "var(--chart-5)", values: burn.left.map((n) => (n === null ? null : scale(n))) },
            { name: "Even pace", color: "var(--muted-foreground)", values: burn.ideal.map(scale), reference: true },
          ]}
          format={(n) =>
            inHours ? planned(n * 60) : n.toLocaleString("en-US", { maximumFractionDigits: 1 })
          }
          formatAxis={(n) => (inHours ? `${n}h` : String(n))}
          empty="Add tasks to see how the work goes down."
        />
      )}

      {!finished && (
        <People sprint={sprint} tasks={tasks} capacity={capacity} directory={directory} today={today} />
      )}
      <Tasks sprint={sprint} tasks={tasks} directory={directory} onChanged={refresh} />

      {open === "edit" && (
        <SprintDialog orgId={orgId} sprint={sprint} sprints={sprints} onClose={() => setOpen(null)} />
      )}
      {open === "add" && (
        <AddTasksDialog
          orgId={orgId}
          sprint={sprint}
          sprints={sprints}
          projects={directory.projects}
          onClose={() => setOpen(null)}
          onAdded={refresh}
        />
      )}
      {open === "complete" && (
        <CompleteDialog
          sprint={sprint}
          sprints={sprints}
          unfinished={live.tasks - live.done}
          onClose={() => setOpen(null)}
          onDone={refresh}
        />
      )}
      {open === "delete" && (
        <DeleteDialog
          sprint={sprint}
          back={`/${directory.orgSlug}/sprints`}
          onClose={() => setOpen(null)}
          onDone={refresh}
        />
      )}
    </>
  );
}

function People({
  sprint,
  tasks,
  capacity,
  directory,
  today,
}: {
  sprint: Sprint;
  tasks: PlanTask[];
  capacity: WorkCapacity[];
  directory: OrgDirectory;
  today: string;
}) {
  const from = sprint.start_date > today ? sprint.start_date : today;
  const capacityOf = new Map(capacity.map((c) => [c.user_id, c]));
  const workers = new Set(directory.workerIds);
  const rows = directory.members
    .map((person) => {
      const mine = tasks.filter((t) => t.assignees.includes(person.id));
      return {
        person,
        tasks: mine.length,
        done: mine.filter((t) => t.completed_at).length,
        // Shared work counts as evenly split.
        left: sum(mine, (t) => (remainingMinutes(t) ?? 0) / t.assignees.length),
        room: capacityBetween(capacityOf.get(person.id) ?? DEFAULT_CAPACITY, from, sprint.end_date),
      };
    })
    .filter((r) => r.tasks > 0 || workers.has(r.person.id))
    .sort(
      (a, b) =>
        b.left - a.left || b.tasks - a.tasks || displayName(a.person).localeCompare(displayName(b.person)),
    );
  const nobody = tasks.filter((t) => !t.completed_at && t.assignees.length === 0);

  return (
    <Card title="People" subtitle="Work left in this sprint, against the working time left in it">
      <Scroller>
        <thead>
          <HeadRow cells={["Person", "Tasks done", "Work left", "Time left", ""]} />
        </thead>
        <tbody>
          {rows.map(({ person, tasks: n, done, left, room }) => {
            const over = Math.round(left) > room;
            return (
              <tr key={person.id} className="border-t">
                <td className="sticky left-0 bg-card py-2 pr-3">
                  <span className="flex items-center gap-2">
                    <AssigneeAvatar profile={person} />
                    <span className="max-w-40 truncate">{displayName(person)}</span>
                  </span>
                </td>
                <Num>{n ? `${done} of ${n}` : "–"}</Num>
                <Num>{left ? planned(left) : "–"}</Num>
                <Num>{planned(room)}</Num>
                <Num className={cn("w-36", over ? "font-medium text-destructive" : "text-muted-foreground")}>
                  {over ? `${planned(left - room)} too much` : `${planned(room - left)} free`}
                </Num>
              </tr>
            );
          })}
          {nobody.length > 0 && (
            <tr className="border-t text-muted-foreground">
              <td className="sticky left-0 bg-card py-2 pr-3">Nobody yet</td>
              <Num>{`0 of ${nobody.length}`}</Num>
              <Num>{planned(sum(nobody, (t) => remainingMinutes(t) ?? 0))}</Num>
              <Num>–</Num>
              <Num>–</Num>
            </tr>
          )}
        </tbody>
      </Scroller>
    </Card>
  );
}

const GROUPS = [
  { category: "active", title: "In progress" },
  { category: "todo", title: "To do" },
  { category: "done", title: "Done" },
] as const;

function Tasks({
  sprint,
  tasks,
  directory,
  onChanged,
}: {
  sprint: Sprint;
  tasks: PlanTask[];
  directory: OrgDirectory;
  onChanged: () => void;
}) {
  const [removing, setRemoving] = useState<string | null>(null);
  const people = new Map(directory.members.map((m) => [m.id, m]));
  const projects = new Map(directory.projects.map((p) => [p.id, p]));
  const top = tasks.filter((t) => t.parent_id === null);

  async function remove(task: PlanTask) {
    setRemoving(task.id);
    const { error } = await bulkUpdateTasks(directory.orgId, [task.id], {
      kind: "sprint",
      sprintId: null,
    });
    setRemoving(null);
    if (error) return void toast.error(error);
    onChanged();
  }

  if (top.length === 0)
    return (
      <Notice>
        {sprint.completed_at
          ? "No task was finished in this sprint."
          : canWrite(directory.role) ? "No tasks yet. Add some here, or choose this sprint in a task." : "No tasks yet."}
      </Notice>
    );

  return GROUPS.map(({ category, title }) => {
    const list = top.filter((t) => (t.completed_at ? "done" : t.category === "done" ? "active" : t.category) === category);
    if (list.length === 0) return null;
    return (
      <Card key={category} title={title} subtitle={plural(list.length, "task")}>
        <ul className="-mx-2 divide-y">
          {list.map((t) => {
            const subtasks = tasks.filter((s) => s.parent_id === t.id);
            const estimate = sum([t, ...subtasks], (x) => x.estimate_minutes ?? 0);
            const project = projects.get(t.project_id);
            return (
              <li key={t.id} className="flex items-center gap-3 px-2 py-2">
                <span
                  className="size-2 shrink-0 rounded-full bg-muted-foreground"
                  style={t.status_color ? { backgroundColor: t.status_color } : undefined}
                  title={t.status ?? undefined}
                />
                <Link
                  href={taskHref(directory.orgSlug, t.project_id, t.id)}
                  className="min-w-0 flex-1 hover:underline"
                >
                  <span className="block truncate text-sm">{t.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {[
                      project?.name,
                      t.status,
                      t.due_date && `due ${shortDay(t.due_date)}`,
                      subtasks.length &&
                        `${subtasks.filter((s) => s.completed_at).length} of ${plural(subtasks.length, "subtask")} done`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </Link>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {estimate ? planned(estimate) : ""}
                </span>
                <AvatarStack
                  profiles={t.assignees.flatMap((id) => people.get(id) ?? [])}
                  max={3}
                />
                {!sprint.completed_at && canWrite(directory.role) && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7 shrink-0 text-muted-foreground"
                    aria-label={`Take ${t.title} out of the sprint`}
                    title="Take out of the sprint"
                    disabled={removing === t.id}
                    onClick={() => remove(t)}
                  >
                    <X className="size-4" />
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
    );
  });
}

function CompleteDialog({
  sprint,
  sprints,
  unfinished,
  onClose,
  onDone,
}: {
  sprint: Sprint;
  sprints: Sprint[];
  unfinished: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const others = sprints.filter((s) => s.id !== sprint.id && !s.completed_at);
  const [next, setNext] = useState(
    () => (others.find((s) => s.start_date > sprint.start_date) ?? others[0])?.id ?? NONE,
  );
  const [busy, setBusy] = useState(false);

  async function complete() {
    setBusy(true);
    const result = await completeSprint(sprint.id, next === NONE ? null : next);
    setBusy(false);
    if (result.error !== null) return void toast.error(result.error);
    toast.success(
      result.moved
        ? `${sprint.name} finished. ${plural(result.moved, "task")} moved on.`
        : `${sprint.name} finished.`,
    );
    onClose();
    onDone();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Finish {sprint.name}?</DialogTitle>
          <DialogDescription>
            {unfinished
              ? `${plural(unfinished, "task")} ${unfinished === 1 ? "isn't" : "aren't"} done yet.`
              : "Everything in it is done."}{" "}
            A finished sprint can&apos;t be opened again.
          </DialogDescription>
        </DialogHeader>
        {unfinished > 0 && (
          <div className="grid gap-1.5 text-sm font-medium">
            Move unfinished tasks to
            <Select value={next} onValueChange={setNext}>
              <SelectTrigger className="w-full" aria-label="Move unfinished tasks to">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {others.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                    <span className="text-muted-foreground">{sprintDates(s)}</span>
                  </SelectItem>
                ))}
                <SelectItem value={NONE}>No sprint</SelectItem>
              </SelectContent>
            </Select>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy} onClick={complete}>
            Finish sprint
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDialog({
  sprint,
  back,
  onClose,
  onDone,
}: {
  sprint: Sprint;
  back: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function remove() {
    setBusy(true);
    const { error } = await deleteSprint(sprint.id);
    setBusy(false);
    if (error) return void toast.error(error);
    router.push(back);
    onDone();
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {sprint.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Its tasks stay, without a sprint.
            {sprint.completed_at && " Its result disappears from the sprints page."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy}
            onClick={(e) => {
              e.preventDefault();
              void remove();
            }}
          >
            Delete sprint
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
