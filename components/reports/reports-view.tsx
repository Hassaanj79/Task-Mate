"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { BarChart3, Download, Loader2, Table2 } from "lucide-react";
import { toast } from "sonner";
import { Topbar } from "@/components/app/topbar";
import { ProjectIcon } from "@/components/project/project-icon";
import { Plot, type Series } from "@/components/reports/plot";
import { AssigneeAvatar } from "@/components/task/task-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToday } from "@/components/views/use-project-view";
import { toCsv } from "@/lib/csv";
import { addDays, toLocalDay, todayKey } from "@/lib/dates";
import { formatDuration } from "@/lib/duration";
import { displayName } from "@/lib/format";
import { taskHref } from "@/lib/links";
import { fetchReport, fetchTimeRows, qk, type ReportFilter } from "@/lib/queries";
import {
  MAX_DAYS,
  PERIODS,
  buckets,
  daysBetween,
  parsePeriod,
  sumInto,
  type Bucket,
  type Report,
  type ReportCounts,
} from "@/lib/reports";
import { cn } from "@/lib/utils";
import type { Profile, Project } from "@/lib/database.types";

type ReportProject = Pick<Project, "id" | "name" | "color" | "icon" | "archived">;
type Names = {
  orgSlug: string;
  people: Map<string, Profile>;
  projects: Map<string, ReportProject>;
};

const EVERYONE = "all";
const date = (day: string, options: Intl.DateTimeFormatOptions) =>
  toLocalDay(day).toLocaleDateString("en-US", options);
const shortDay = (day: string) => date(day, { month: "short", day: "numeric" });
const bucketTitle = (b: Bucket) =>
  b.from === b.to
    ? date(b.from, { weekday: "short", month: "short", day: "numeric" })
    : `${shortDay(b.from)} – ${shortDay(b.to)}`;
/** Nothing tracked reads better as a dash. */
const time = (seconds: number) => (seconds > 0 ? formatDuration(seconds) : "–");
const count = (n: number) => n.toLocaleString("en-US");

export function ReportsView({
  orgId,
  orgSlug,
  projects,
  members,
}: {
  orgId: string;
  orgSlug: string;
  projects: ReportProject[];
  members: Profile[];
}) {
  const params = useSearchParams();
  const pathname = usePathname();
  const today = useToday();
  const { period, from, to } = parsePeriod(new URLSearchParams(params), today);
  const project = projects.find((p) => p.id === params.get("project")) ?? null;
  const person = members.find((m) => m.id === params.get("person")) ?? null;
  const filter: ReportFilter = {
    from,
    to,
    projectId: project?.id ?? null,
    personId: person?.id ?? null,
  };

  const { data, error, isPlaceholderData, refetch } = useQuery({
    queryKey: qk.report(orgId, filter),
    queryFn: () =>
      fetchReport(orgId, Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", filter),
    placeholderData: keepPreviousData,
  });

  function setParams(next: Record<string, string | null>) {
    const now = new URLSearchParams(window.location.search);
    for (const [key, value] of Object.entries(next)) {
      if (value) now.set(key, value);
      else now.delete(key);
    }
    const query = now.toString();
    window.history.replaceState(null, "", query ? `${pathname}?${query}` : pathname);
  }

  const names: Names = {
    orgSlug,
    people: new Map(members.map((m) => [m.id, m])),
    projects: new Map(projects.map((p) => [p.id, p])),
  };

  return (
    <div className="flex h-full flex-col">
      <Topbar title="Reports" icon={<BarChart3 className="size-[19px] text-muted-foreground" />} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-6xl space-y-5 px-4 py-6 md:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={period}
              onValueChange={(value) =>
                setParams(
                  value === "custom"
                    ? { period: null, from, to }
                    : { period: value, from: null, to: null },
                )
              }
            >
              <SelectTrigger aria-label="Period">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PERIODS.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {period === "custom" && (
              <CustomDates
                key={`${from}:${to}`}
                from={from}
                to={to}
                onChange={(range) => setParams(range)}
              />
            )}
            <Select
              value={project?.id ?? EVERYONE}
              onValueChange={(v) => setParams({ project: v === EVERYONE ? null : v })}
            >
              <SelectTrigger aria-label="Project" className="max-w-52">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={EVERYONE}>All projects</SelectItem>
                {projects.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                    {p.archived && " (archived)"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={person?.id ?? EVERYONE}
              onValueChange={(v) => setParams({ person: v === EVERYONE ? null : v })}
            >
              <SelectTrigger aria-label="Person" className="max-w-52">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={EVERYONE}>Everyone</SelectItem>
                {members.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {displayName(m)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {data && <ExportTime orgId={orgId} filter={filter} names={names} />}
          </div>

          {error ? (
            <Notice>
              Couldn&apos;t load the report.
              <Button variant="outline" size="sm" onClick={() => refetch()}>
                Try again
              </Button>
            </Notice>
          ) : data === null ? (
            <Notice>
              Reports aren&apos;t set up yet. Someone with access to the database needs to apply
              migration 0026.
            </Notice>
          ) : data === undefined ? (
            <div className="flex justify-center py-24">
              <Loader2 className="size-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <div
              className={cn("space-y-5 transition-opacity", isPlaceholderData && "opacity-60")}
              aria-busy={isPlaceholderData}
            >
              <ReportBody report={data} names={names} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ReportBody({ report, names }: { report: Report; names: Names }) {
  const { totals, days } = report;
  // From the data, not the filters: they differ while a new period loads.
  const range = { from: days[0].day, to: days[days.length - 1].day };
  const length = daysBetween(range);
  const before = length === 1 ? "the day before" : `the ${length} days before`;
  const list = buckets(range);
  const daily = list.every((b) => b.from === b.to);
  const unit = daily ? "day" : "week";

  const personName = (id: string | null) =>
    id ? displayName(names.people.get(id) ?? { full_name: "Former member" }) : "Unassigned";
  const projectName = (id: string) => names.projects.get(id)?.name ?? "Project";

  return (
    <>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Open tasks" value={count(totals.open)} note="Right now" />
        <Tile
          label="Overdue"
          value={count(totals.overdue)}
          note={totals.open ? `${Math.round((totals.overdue / totals.open) * 100)}% of open tasks` : "Right now"}
        />
        <Tile
          label="Completed"
          value={count(totals.completed)}
          note={compare(totals.completed, totals.previous_completed, count, before)}
        />
        <Tile
          label="Time tracked"
          value={formatDuration(totals.seconds)}
          note={compare(totals.seconds, totals.previous_seconds, formatDuration, before)}
        />
      </dl>

      <div className="grid gap-5 lg:grid-cols-2">
        <ChartCard
          title="Created and completed"
          subtitle={`Tasks per ${unit}`}
          kind="line"
          list={list}
          series={[
            {
              name: "Created",
              color: "var(--chart-2)",
              values: sumInto(list, days, (d) => d.created),
            },
            {
              name: "Completed",
              color: "var(--chart-1)",
              values: sumInto(list, days, (d) => d.completed),
            },
          ]}
          format={count}
          empty="No tasks were created or completed in this period."
        />
        <ChartCard
          title="Time tracked"
          subtitle={`Hours per ${unit}`}
          kind="bar"
          list={list}
          series={[
            {
              name: "Tracked",
              color: "var(--chart-1)",
              values: sumInto(list, days, (d) => d.seconds / 3600),
            },
          ]}
          format={(hours) => formatDuration(Math.round(hours * 3600))}
          formatAxis={(hours) => `${hours}h`}
          empty="No time was tracked in this period."
        />
      </div>

      <CountsTable
        title="By person"
        first="Person"
        rows={report.people.map((r) => ({
          ...r,
          id: r.user_id ?? "none",
          name: personName(r.user_id),
          icon: r.user_id ? (
            <AssigneeAvatar profile={names.people.get(r.user_id)} />
          ) : null,
          last: r.user_id === null,
        }))}
        empty="Nobody has open tasks, finished tasks or tracked time here."
      />
      <CountsTable
        title="By project"
        first="Project"
        rows={report.projects.map((r) => {
          const p = names.projects.get(r.project_id);
          return {
            ...r,
            id: r.project_id,
            name: projectName(r.project_id),
            href: taskHref(names.orgSlug, r.project_id),
            icon: (
              <ProjectIcon
                icon={p?.icon ?? null}
                className="size-4 shrink-0"
                style={{ color: p?.color ?? undefined }}
              />
            ),
          };
        })}
        empty="No projects with tasks in this period."
      />

      {report.timesheet.length > 0 && (
        <Timesheet report={report} list={buckets(range, 14)} personName={personName} />
      )}

      {report.tasks.length > 0 && (
        <Card title="Where the time went" subtitle="Tasks with the most time in this period">
          <Scroller>
            <thead>
              <HeadRow cells={["Task", "Project", "This period", "In total", "Estimate"]} text={2} />
            </thead>
            <tbody>
              {report.tasks.map((t) => {
                const over =
                  t.estimate_minutes !== null && t.total_seconds > t.estimate_minutes * 60;
                return (
                  <tr key={t.task_id} className="border-t">
                    <td className="max-w-72 truncate py-2 pr-3">
                      <Link
                        href={taskHref(names.orgSlug, t.project_id, t.task_id)}
                        className="font-medium hover:underline"
                      >
                        {t.title}
                      </Link>
                    </td>
                    <td className="max-w-44 truncate py-2 pr-3 text-muted-foreground">
                      {projectName(t.project_id)}
                    </td>
                    <Num>{time(t.seconds)}</Num>
                    <Num>{time(t.total_seconds)}</Num>
                    <Num className={cn(over && "text-destructive")}>
                      {t.estimate_minutes === null
                        ? "–"
                        : `${formatDuration(t.estimate_minutes * 60)}${over ? " (over)" : ""}`}
                    </Num>
                  </tr>
                );
              })}
            </tbody>
          </Scroller>
        </Card>
      )}

      <p className="text-xs text-muted-foreground">
        Subtasks count as tasks. A task with several assignees counts once for each of them. Time
        belongs to the day it was started; running timers are added when they stop. You only see
        projects you have access to.
      </p>
    </>
  );
}

function compare(
  now: number,
  was: number,
  format: (n: number) => string,
  before: string,
): string {
  if (now === was) return `Same as ${before}`;
  return `${now > was ? "Up" : "Down"} from ${format(was)} in ${before}`;
}

function Tile({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tracking-tight">{value}</dd>
      <dd className="mt-1 text-xs text-muted-foreground">{note}</dd>
    </div>
  );
}

function Card({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="min-w-0 rounded-xl border bg-card p-4" aria-label={title}>
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">{title}</h2>
          {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function ChartCard({
  title,
  subtitle,
  kind,
  list,
  series,
  format,
  formatAxis,
  empty,
}: {
  title: string;
  subtitle: string;
  kind: "line" | "bar";
  list: Bucket[];
  series: Series[];
  format: (n: number) => string;
  formatAxis?: (n: number) => string;
  empty: string;
}) {
  const [asTable, setAsTable] = useState(false);
  const titles = list.map(bucketTitle);
  const nothing = series.every((s) => s.values.every((v) => v === 0));
  return (
    <Card
      title={title}
      subtitle={subtitle}
      action={
        !nothing && (
          <Button
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground"
            aria-pressed={asTable}
            aria-label={`Show ${title.toLowerCase()} as a table`}
            title={asTable ? "Show as a chart" : "Show as a table"}
            onClick={() => setAsTable(!asTable)}
          >
            {asTable ? <BarChart3 className="size-4" /> : <Table2 className="size-4" />}
          </Button>
        )
      }
    >
      {nothing ? (
        <p className="py-16 text-center text-sm text-muted-foreground">{empty}</p>
      ) : asTable ? (
        <div className="max-h-56 overflow-y-auto">
          <Scroller>
            <thead>
              <HeadRow cells={["Date", ...series.map((s) => s.name)]} />
            </thead>
            <tbody>
              {titles.map((t, i) => (
                <tr key={t} className="border-t">
                  <td className="py-1.5 pr-3">{t}</td>
                  {series.map((s) => (
                    <Num key={s.name}>{format(s.values[i])}</Num>
                  ))}
                </tr>
              ))}
            </tbody>
          </Scroller>
        </div>
      ) : (
        <>
          {series.length > 1 && (
            <div className="mb-1 flex gap-4 text-xs text-muted-foreground">
              {series.map((s) => (
                <span key={s.name} className="flex items-center gap-1.5">
                  <span className="h-0.5 w-3.5 rounded-full" style={{ backgroundColor: s.color }} />
                  {s.name}
                </span>
              ))}
            </div>
          )}
          <Plot
            kind={kind}
            label={`${title}, ${subtitle.toLowerCase()}`}
            series={series}
            axisLabels={list.map((b) => shortDay(b.from))}
            titles={titles}
            format={format}
            formatAxis={formatAxis}
          />
        </>
      )}
    </Card>
  );
}

type CountsRow = ReportCounts & {
  id: string;
  name: string;
  icon: React.ReactNode;
  href?: string;
  /** Kept at the bottom, whatever its numbers. */
  last?: boolean;
};

function CountsTable({
  title,
  first,
  rows,
  empty,
}: {
  title: string;
  first: string;
  rows: CountsRow[];
  empty: string;
}) {
  const sorted = [...rows].sort(
    (a, b) =>
      Number(a.last ?? false) - Number(b.last ?? false) ||
      b.seconds - a.seconds ||
      b.open - a.open ||
      a.name.localeCompare(b.name),
  );
  const most = Math.max(...rows.map((r) => r.open), 1);
  return (
    <Card title={title} subtitle="Open and overdue are as of now">
      {sorted.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p>
      ) : (
        <Scroller>
          <thead>
            <HeadRow cells={[first, "Open", "Overdue", "Completed", "Time"]} />
          </thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r.id} className="border-t">
                <td className="py-2 pr-3">
                  <span className="flex min-w-0 items-center gap-2">
                    {r.icon}
                    {r.href ? (
                      <Link href={r.href} className="max-w-56 truncate font-medium hover:underline">
                        {r.name}
                      </Link>
                    ) : (
                      <span className={cn("max-w-56 truncate", !r.last && "font-medium")}>{r.name}</span>
                    )}
                  </span>
                </td>
                <Num>
                  <span className="flex items-center justify-end gap-2.5">
                    <span className="hidden h-2 w-24 justify-end sm:flex" aria-hidden>
                      <span
                        className="h-full rounded-l-sm"
                        style={{
                          width: `${(r.open / most) * 100}%`,
                          backgroundColor: "var(--chart-2)",
                        }}
                      />
                    </span>
                    <span className="min-w-6">{count(r.open)}</span>
                  </span>
                </Num>
                <Num className={cn(r.overdue > 0 && "font-medium text-destructive")}>
                  {r.overdue > 0 ? count(r.overdue) : "–"}
                </Num>
                <Num>{r.completed > 0 ? count(r.completed) : "–"}</Num>
                <Num>{time(r.seconds)}</Num>
              </tr>
            ))}
          </tbody>
        </Scroller>
      )}
    </Card>
  );
}

function Timesheet({
  report,
  list,
  personName,
}: {
  report: Report;
  list: Bucket[];
  personName: (id: string) => string;
}) {
  const people = [...new Set(report.timesheet.map((r) => r.user_id))]
    .map((id) => {
      const mine = report.timesheet.filter((r) => r.user_id === id);
      return {
        id,
        name: personName(id),
        cells: sumInto(list, mine, (r) => r.seconds),
        total: mine.reduce((n, r) => n + r.seconds, 0),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  const daily = list.every((b) => b.from === b.to);
  return (
    <Card title="Timesheet" subtitle={daily ? "Time per person and day" : "Time per person and week"}>
      <Scroller>
        <thead>
          <HeadRow
            cells={[
              "Person",
              ...list.map((b) => (daily ? date(b.from, { weekday: "short", day: "numeric" }) : shortDay(b.from))),
              "Total",
            ]}
          />
        </thead>
        <tbody>
          {people.map((p) => (
            <tr key={p.id} className="border-t">
              <td className="sticky left-0 max-w-40 truncate bg-card py-2 pr-3 font-medium">{p.name}</td>
              {p.cells.map((s, i) => (
                <Num key={i} className={cn(s === 0 && "text-muted-foreground/60")}>
                  {time(s)}
                </Num>
              ))}
              <Num className="font-semibold">{time(p.total)}</Num>
            </tr>
          ))}
        </tbody>
        {people.length > 1 && (
          <tfoot>
            <tr className="border-t font-semibold">
              <td className="sticky left-0 bg-card py-2 pr-3">Everyone</td>
              {list.map((b, i) => (
                <Num key={b.from}>{time(people.reduce((n, p) => n + p.cells[i], 0))}</Num>
              ))}
              <Num>{time(people.reduce((n, p) => n + p.total, 0))}</Num>
            </tr>
          </tfoot>
        )}
      </Scroller>
    </Card>
  );
}

function Scroller({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">{children}</table>
    </div>
  );
}

/** The first `text` columns are words; the rest are numbers, right-aligned. */
function HeadRow({ cells, text = 1 }: { cells: string[]; text?: number }) {
  return (
    <tr className="text-xs text-muted-foreground">
      {cells.map((c, i) => (
        <th
          key={i}
          scope="col"
          className={cn(
            "py-1.5 font-medium whitespace-nowrap",
            i < text ? "pr-3 text-left" : "pl-3 text-right",
            i === 0 && "sticky left-0 bg-card",
          )}
        >
          {c}
        </th>
      ))}
    </tr>
  );
}

function Num({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <td className={cn("py-2 pl-3 text-right whitespace-nowrap tabular-nums", className)}>{children}</td>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border bg-card px-6 py-16 text-center text-sm text-muted-foreground">
      {children}
    </div>
  );
}

/** Applied on Enter or when leaving a field, so half-typed dates don't count. */
function CustomDates({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (range: { from: string; to: string }) => void;
}) {
  const [range, setRange] = useState({ from, to });
  function apply() {
    if (!range.from || !range.to || (range.from === from && range.to === to)) return;
    if (range.from > range.to) toast.error("The first day can't be after the last day.");
    else if (daysBetween(range) > MAX_DAYS) toast.error(`Choose at most ${MAX_DAYS} days.`);
    else onChange(range);
  }
  const field = (key: "from" | "to", label: string) => (
    <Input
      type="date"
      aria-label={label}
      className="h-8 w-36"
      value={range[key]}
      onChange={(e) => setRange({ ...range, [key]: e.target.value })}
      onBlur={apply}
      onKeyDown={(e) => e.key === "Enter" && apply()}
    />
  );
  return (
    <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
      {field("from", "First day")} to {field("to", "Last day")}
    </span>
  );
}

function ExportTime({
  orgId,
  filter,
  names,
}: {
  orgId: string;
  filter: ReportFilter;
  names: Names;
}) {
  const [busy, setBusy] = useState(false);
  async function download() {
    setBusy(true);
    try {
      const rows = await fetchTimeRows(
        orgId,
        toLocalDay(filter.from).toISOString(),
        toLocalDay(addDays(filter.to, 1)).toISOString(),
        filter,
      );
      if (rows.length === 0) {
        toast("No time was tracked in this period.");
        return;
      }
      const clock = (at: Date) =>
        `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
      const csv = toCsv([
        ["Date", "Person", "Project", "Task", "Start", "End", "Hours", "Note"],
        ...rows.map((r) => {
          const start = new Date(r.started_at);
          const end = new Date(r.ended_at);
          return [
            todayKey(start),
            displayName(names.people.get(r.user_id) ?? { full_name: "Former member" }),
            names.projects.get(r.task.project_id)?.name ?? "",
            r.task.title,
            clock(start),
            clock(end),
            Math.round((end.getTime() - start.getTime()) / 36_000) / 100,
            r.note ?? "",
          ];
        }),
      ]);
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `time-${filter.from}-to-${filter.to}.csv`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      console.error("time export:", e);
      toast.error("Couldn't export the time. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button variant="outline" size="sm" className="ml-auto h-8" disabled={busy} onClick={download}>
      {busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
      Export time (CSV)
    </Button>
  );
}
