"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Gauge, Loader2, Settings2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Topbar } from "@/components/app/topbar";
import { date, planned, shortDay } from "@/components/reports/format";
import { Card, Notice } from "@/components/reports/parts";
import { useSprints } from "@/components/sprints/use-sprints";
import { AssigneeAvatar } from "@/components/task/task-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToday } from "@/components/views/use-project-view";
import { setCapacity } from "@/lib/actions/sprints";
import { addDays } from "@/lib/dates";
import { displayName } from "@/lib/format";
import { taskHref } from "@/lib/links";
import { canManageMembers } from "@/lib/rbac";
import { fetchCapacity, fetchPlanning, qk } from "@/lib/queries";
import {
  capacityBetween,
  DEFAULT_CAPACITY,
  isoDay,
  planWork,
  sharesBetween,
  type Capacity,
  type PlanTask,
  type Problem,
  type Share,
} from "@/lib/workload";
import { cn } from "@/lib/utils";
import type { OrgDirectory } from "@/lib/org-directory";
import type { Profile } from "@/lib/database.types";

type Column = { from: string; to: string; title: string; label: string };

const PROBLEMS: { id: Problem; title: string; hint: string }[] = [
  { id: "nobody", title: "Nobody assigned", hint: "Choose who does it" },
  { id: "estimate", title: "No estimate", hint: "Say how long it takes" },
  { id: "dates", title: "No dates", hint: "Set a due date or a sprint" },
  { id: "used", title: "Estimate used up", hint: "Still open, but all its time is tracked" },
];
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function WorkloadView({
  directory,
  currentUserId,
}: {
  directory: OrgDirectory;
  currentUserId: string;
}) {
  const { orgId, orgSlug, role } = directory;
  const params = useSearchParams();
  const pathname = usePathname();
  const today = useToday();
  const byWeek = params.get("by") === "week";
  const page = Math.min(26, Math.max(0, Math.trunc(Number(params.get("page"))) || 0));

  const { sprints, missing, available, error } = useSprints(orgId);
  const tasks = useQuery({
    queryKey: qk.planning(orgId, null),
    queryFn: () => fetchPlanning(orgId, null),
    staleTime: 0,
  });
  const capacity = useQuery({
    queryKey: qk.capacity(orgId),
    queryFn: () => fetchCapacity(orgId),
  });

  const model = useMemo(() => {
    if (!tasks.data || !capacity.data || !available) return null;
    const rows = new Map(capacity.data.map((c) => [c.user_id, c]));
    const capacityOf = (id: string): Capacity => rows.get(id) ?? DEFAULT_CAPACITY;
    return { capacityOf, plan: planWork(tasks.data, sprints, capacityOf, today) };
  }, [tasks.data, capacity.data, available, sprints, today]);

  function setParams(next: { by?: string | null; page?: number }) {
    const now = new URLSearchParams(window.location.search);
    if (next.by !== undefined) {
      if (next.by) now.set("by", next.by);
      else now.delete("by");
    }
    if (next.page) now.set("page", String(next.page));
    else now.delete("page");
    const query = now.toString();
    window.history.replaceState(null, "", query ? `${pathname}?${query}` : pathname);
  }

  // Two weeks from today by day, or eight whole weeks from Monday.
  const start = byWeek
    ? addDays(today, 1 - isoDay(today) + page * 56)
    : addDays(today, page * 14);
  const columns: Column[] = byWeek
    ? Array.from({ length: 8 }, (_, i) => {
        const from = addDays(start, i * 7);
        const to = addDays(from, 6);
        return { from, to, title: `${shortDay(from)} – ${shortDay(to)}`, label: shortDay(from) };
      })
    : Array.from({ length: 14 }, (_, i) => {
        const day = addDays(start, i);
        return {
          from: day,
          to: day,
          title: date(day, { weekday: "long", month: "short", day: "numeric" }),
          label: date(day, { weekday: "short", day: "numeric" }),
        };
      });
  const last = columns[columns.length - 1].to;

  const workers = new Set(directory.workerIds);
  const people = directory.members
    .filter((m) => workers.has(m.id) || model?.plan.days.has(m.id))
    .sort(
      (a, b) =>
        Number(b.id === currentUserId) - Number(a.id === currentUserId) ||
        displayName(a).localeCompare(displayName(b)),
    );
  const projectName = new Map(directory.projects.map((p) => [p.id, p.name]));

  return (
    <div className="flex h-full flex-col">
      <Topbar title="Workload" icon={<Gauge className="size-[19px] text-muted-foreground" />} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-7xl space-y-5 px-4 py-6 md:px-6">
          {missing || tasks.data === null ? (
            <Notice>
              Workload isn&apos;t set up yet. Someone with access to the database needs to apply
              migration 0027.
            </Notice>
          ) : !model ? (
            error || tasks.error || capacity.error ? (
              <Notice>Couldn&apos;t load the workload. Reload the page to try again.</Notice>
            ) : (
              <div className="flex justify-center py-24">
                <Loader2 className="size-5 animate-spin text-muted-foreground" />
              </div>
            )
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  value={byWeek ? "week" : "day"}
                  onValueChange={(v) => setParams({ by: v === "week" ? "week" : null })}
                >
                  <SelectTrigger aria-label="Show by">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="day">2 weeks, by day</SelectItem>
                    <SelectItem value="week">8 weeks, by week</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Earlier"
                  disabled={page === 0}
                  onClick={() => setParams({ page: page - 1 })}
                >
                  <ChevronLeft className="size-4" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Later"
                  disabled={page === 26}
                  onClick={() => setParams({ page: page + 1 })}
                >
                  <ChevronRight className="size-4" />
                </Button>
                {page > 0 && (
                  <Button variant="ghost" onClick={() => setParams({ page: 0 })}>
                    Today
                  </Button>
                )}
                <span className="text-sm text-muted-foreground">
                  {shortDay(start)} – {shortDay(last)}
                </span>
              </div>

              <section className="overflow-x-auto rounded-xl border bg-card" aria-label="Workload by person">
                <table className="w-full border-separate border-spacing-0 text-[13px]">
                  <thead>
                    <tr className="text-xs text-muted-foreground">
                      <th
                        scope="col"
                        className="sticky left-0 z-10 bg-card px-3 py-2 text-left font-medium"
                      >
                        Person
                      </th>
                      {columns.map((c) => {
                        const now = c.from <= today && today <= c.to;
                        return (
                          <th
                            key={c.from}
                            scope="col"
                            aria-current={now ? "date" : undefined}
                            className={cn(
                              "px-1 py-2 text-center font-medium whitespace-nowrap",
                              now && "text-primary",
                            )}
                          >
                            {c.label}
                          </th>
                        );
                      })}
                      <th scope="col" className="px-3 py-2 text-right font-medium">
                        Total
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {people.map((person) => {
                      const mine = model.capacityOf(person.id);
                      const days = model.plan.days.get(person.id);
                      const from = start < today ? today : start;
                      const all = minutesOf(sharesBetween(days, from, last));
                      return (
                        <tr key={person.id}>
                          <th
                            scope="row"
                            className="sticky left-0 z-10 border-t bg-card px-3 py-2 text-left font-normal"
                          >
                            <PersonCell
                              orgId={orgId}
                              person={person}
                              capacity={mine}
                              editable={
                                (person.id === currentUserId && workers.has(person.id)) ||
                                canManageMembers(role)
                              }
                            />
                          </th>
                          {columns.map((c) => (
                            <Cell
                              key={c.from}
                              column={c}
                              person={person}
                              shares={sharesBetween(days, c.from, c.to)}
                              capacity={capacityBetween(mine, c.from < today ? today : c.from, c.to)}
                              orgSlug={orgSlug}
                              projectName={projectName}
                            />
                          ))}
                          <td className="border-t px-3 py-2 text-right whitespace-nowrap tabular-nums">
                            {planned(all)}
                            <span className="text-muted-foreground">
                              {" "}
                              / {planned(capacityBetween(mine, from, last))}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </section>
              <p className="text-xs text-muted-foreground">
                Each task&apos;s estimate, less the time already tracked, is spread evenly over its
                working days up to the due date or the end of its sprint. Late tasks count for today.
              </p>

              <NeedsPlanning
                problems={model.plan.problems}
                orgSlug={orgSlug}
                projectName={projectName}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const minutesOf = (shares: Share[]) => shares.reduce((n, s) => n + s.minutes, 0);

function Cell({
  column,
  person,
  shares,
  capacity,
  orgSlug,
  projectName,
}: {
  column: Column;
  person: Profile;
  shares: Share[];
  capacity: number;
  orgSlug: string;
  projectName: Map<string, string>;
}) {
  const minutes = minutesOf(shares);
  const over = Math.round(minutes) > capacity;
  if (shares.length === 0)
    return (
      <td
        className={cn(
          "border-t px-1 py-2 text-center text-muted-foreground",
          capacity === 0 && "bg-muted/40",
        )}
      >
        {capacity === 0 ? (
          <span className="sr-only">Day off</span>
        ) : (
          <span aria-label="Free">·</span>
        )}
      </td>
    );
  const summary = over
    ? `${planned(minutes)} planned, ${planned(minutes - capacity)} too much`
    : `${planned(minutes)} planned, ${planned(capacity - minutes)} free`;
  return (
    <td className="border-t p-1">
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={`${displayName(person)}, ${column.title}: ${summary}`}
            className={cn(
              "w-full min-w-14 rounded-md px-1.5 py-1.5 text-center tabular-nums outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50",
              over && "font-medium text-destructive",
            )}
          >
            <span className="flex items-center justify-center gap-1 whitespace-nowrap">
              {over && <TriangleAlert className="size-3" />}
              {planned(minutes)}
            </span>
            <span className="mt-1 block h-1 overflow-hidden rounded-full bg-muted">
              <span
                className={cn("block h-full rounded-full", over ? "bg-destructive" : "bg-muted-foreground")}
                style={{ width: `${over ? 100 : (minutes / capacity) * 100}%` }}
              />
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-80 p-0">
          <div className="border-b px-3 py-2">
            <p className="text-sm font-medium">{column.title}</p>
            <p className="text-xs text-muted-foreground">
              {displayName(person)} · {summary}
            </p>
          </div>
          <ul className="max-h-72 overflow-y-auto py-1">
            {shares.map(({ task, minutes: part }) => (
              <li key={task.id}>
                <Link
                  href={taskHref(orgSlug, task.project_id, task.id)}
                  className="flex items-center gap-3 px-3 py-1.5 hover:bg-muted/50"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{task.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {[projectName.get(task.project_id), task.due_date && `due ${shortDay(task.due_date)}`]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <span className="text-xs tabular-nums">{planned(part)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </PopoverContent>
      </Popover>
    </td>
  );
}

function PersonCell({
  orgId,
  person,
  capacity,
  editable,
}: {
  orgId: string;
  person: Profile;
  capacity: Capacity;
  editable: boolean;
}) {
  const [open, setOpen] = useState(false);
  const days = capacity.weekdays.length;
  const inside = (
    <>
      <AssigneeAvatar profile={person} />
      <span className="min-w-0">
        <span className="block max-w-24 truncate sm:max-w-40">{displayName(person)}</span>
        <span className="block text-xs whitespace-nowrap text-muted-foreground">
          {planned(capacity.minutes_per_day)}, {days} day{days === 1 ? "" : "s"}
        </span>
      </span>
    </>
  );
  if (!editable) return <span className="flex items-center gap-2">{inside}</span>;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Working hours of ${displayName(person)}`}
          className="group flex items-center gap-2 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          {inside}
          <Settings2 className="size-3.5 shrink-0 text-muted-foreground opacity-60 group-hover:opacity-100" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72">
        <CapacityForm
          orgId={orgId}
          userId={person.id}
          capacity={capacity}
          onSaved={() => setOpen(false)}
        />
      </PopoverContent>
    </Popover>
  );
}

function CapacityForm({
  orgId,
  userId,
  capacity,
  onSaved,
}: {
  orgId: string;
  userId: string;
  capacity: Capacity;
  onSaved: () => void;
}) {
  const queryClient = useQueryClient();
  const [hours, setHours] = useState(String(capacity.minutes_per_day / 60));
  const [weekdays, setWeekdays] = useState(capacity.weekdays);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await setCapacity(orgId, userId, {
      minutes_per_day: Number(hours) * 60,
      weekdays,
    });
    if (error) {
      setBusy(false);
      return void toast.error(error);
    }
    await queryClient.invalidateQueries({ queryKey: qk.capacity(orgId) });
    onSaved();
  }

  return (
    <form onSubmit={save} className="grid gap-3">
      <label className="grid gap-1.5 text-sm font-medium">
        Hours per working day
        <Input
          type="number"
          min={0}
          max={24}
          step="any"
          required
          value={hours}
          onChange={(e) => setHours(e.target.value)}
        />
      </label>
      <div role="group" aria-label="Working days" className="flex justify-between">
        {WEEKDAYS.map((name, i) => {
          const on = weekdays.includes(i + 1);
          return (
            <Button
              key={name}
              type="button"
              size="icon"
              variant={on ? "default" : "outline"}
              className="size-8 text-xs"
              aria-label={name}
              aria-pressed={on}
              onClick={() =>
                setWeekdays(on ? weekdays.filter((d) => d !== i + 1) : [...weekdays, i + 1])
              }
            >
              {name.slice(0, 2)}
            </Button>
          );
        })}
      </div>
      <Button type="submit" size="sm" disabled={busy}>
        Save
      </Button>
    </form>
  );
}

function NeedsPlanning({
  problems,
  orgSlug,
  projectName,
}: {
  problems: Record<Problem, PlanTask[]>;
  orgSlug: string;
  projectName: Map<string, string>;
}) {
  const lists = PROBLEMS.filter((p) => problems[p.id].length > 0);
  if (lists.length === 0) return null;
  return (
    <section aria-label="Not in the plan" className="space-y-3">
      <h2 className="text-sm font-semibold">Not in the plan</h2>
      <div className="grid items-start gap-4 md:grid-cols-2">
        {lists.map((p) => (
          <Card key={p.id} title={`${p.title} (${problems[p.id].length})`} subtitle={p.hint}>
            <TaskLinks tasks={problems[p.id]} orgSlug={orgSlug} projectName={projectName} />
          </Card>
        ))}
      </div>
    </section>
  );
}

function TaskLinks({
  tasks,
  orgSlug,
  projectName,
}: {
  tasks: PlanTask[];
  orgSlug: string;
  projectName: Map<string, string>;
}) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul className="-mx-2">
        {(all ? tasks : tasks.slice(0, 6)).map((t) => (
          <li key={t.id}>
            <Link
              href={taskHref(orgSlug, t.project_id, t.id)}
              className="flex items-baseline justify-between gap-3 rounded-md px-2 py-1.5 hover:bg-muted/50"
            >
              <span className="truncate text-sm">{t.title}</span>
              <span className="max-w-32 shrink-0 truncate text-xs text-muted-foreground">
                {projectName.get(t.project_id)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {tasks.length > 6 && !all && (
        <Button variant="ghost" size="sm" className="mt-1 -ml-2" onClick={() => setAll(true)}>
          Show all {tasks.length}
        </Button>
      )}
    </>
  );
}
