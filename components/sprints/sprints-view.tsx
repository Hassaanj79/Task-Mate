"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { IterationCw, Loader2, Plus } from "lucide-react";
import { Topbar } from "@/components/app/topbar";
import { count, planned } from "@/components/reports/format";
import { Card, Notice } from "@/components/reports/parts";
import { Plot } from "@/components/reports/plot";
import { SprintDialog } from "@/components/sprints/sprint-dialog";
import { useSprints } from "@/components/sprints/use-sprints";
import { Button } from "@/components/ui/button";
import { useToday } from "@/components/views/use-project-view";
import { formatDuration } from "@/lib/duration";
import { fetchSprintTotals, qk } from "@/lib/queries";
import { sprintDates, sprintState, type SprintState } from "@/lib/sprints";
import type { Sprint, SprintCounts } from "@/lib/database.types";

const EMPTY: SprintCounts = { tasks: 0, done: 0, minutes: 0, done_minutes: 0 };
const SECTIONS: { state: SprintState; title: string }[] = [
  { state: "current", title: "Current" },
  { state: "upcoming", title: "Upcoming" },
  { state: "finished", title: "Finished" },
];

export function SprintsView({ orgId, orgSlug }: { orgId: string; orgSlug: string }) {
  const router = useRouter();
  const today = useToday();
  const [creating, setCreating] = useState(false);
  const { sprints, available, missing, error } = useSprints(orgId);
  const { data: totals } = useQuery({
    queryKey: qk.sprintTotals(orgId),
    queryFn: () => fetchSprintTotals(orgId),
    enabled: available,
    staleTime: 0,
  });
  const countsOf = (s: Sprint) => s.result ?? totals?.get(s.id) ?? EMPTY;
  const finished = sprints.filter((s) => s.completed_at);

  return (
    <div className="flex h-full flex-col">
      <Topbar
        title="Sprints"
        icon={<IterationCw className="size-[19px] text-muted-foreground" />}
        right={
          available && (
            <Button size="sm" onClick={() => setCreating(true)}>
              <Plus className="size-4" />
              New sprint
            </Button>
          )
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl space-y-6 px-4 py-6 md:px-6">
          {missing ? (
            <Notice>
              Sprints aren&apos;t set up yet. Someone with access to the database needs to apply
              migration 0027.
            </Notice>
          ) : error && !available ? (
            <Notice>Couldn&apos;t load the sprints. Reload the page to try again.</Notice>
          ) : !available ? (
            <div className="flex justify-center py-24">
              <Loader2 className="size-5 animate-spin text-muted-foreground" />
            </div>
          ) : sprints.length === 0 ? (
            <Notice>
              Plan the next week or two: create a sprint, then add tasks to it from any project.
              <Button size="sm" onClick={() => setCreating(true)}>
                <Plus className="size-4" />
                New sprint
              </Button>
            </Notice>
          ) : (
            <>
              {SECTIONS.map(({ state, title }) => {
                const list = sprints.filter((s) => sprintState(s, today) === state);
                if (state === "finished") list.reverse();
                if (list.length === 0) return null;
                return (
                  <section key={state} aria-label={title}>
                    <h2 className="mb-2 text-[13px] font-semibold text-muted-foreground">{title}</h2>
                    <ul className="divide-y rounded-xl border bg-card">
                      {list.map((s) => (
                        <SprintRow
                          key={s.id}
                          sprint={s}
                          counts={countsOf(s)}
                          href={`/${orgSlug}/sprints/${s.id}`}
                          late={!s.completed_at && s.end_date < today}
                        />
                      ))}
                    </ul>
                  </section>
                );
              })}
              {finished.length > 1 && <Velocity sprints={finished.slice(-10)} />}
            </>
          )}
        </div>
      </div>
      {creating && (
        <SprintDialog
          orgId={orgId}
          sprint={null}
          sprints={sprints}
          onClose={() => setCreating(false)}
          onCreated={(id) => router.push(`/${orgSlug}/sprints/${id}`)}
        />
      )}
    </div>
  );
}

function SprintRow({
  sprint,
  counts,
  href,
  late,
}: {
  sprint: Sprint;
  counts: SprintCounts;
  href: string;
  late: boolean;
}) {
  const share = counts.tasks ? (counts.done / counts.tasks) * 100 : 0;
  return (
    <li>
      <Link
        href={href}
        className="flex flex-col gap-2 px-4 py-3 hover:bg-muted/50 sm:flex-row sm:items-center sm:gap-4"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{sprint.name}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {sprintDates(sprint)}
            {late && " · past its last day, ready to finish"}
            {sprint.goal && ` · ${sprint.goal}`}
          </span>
        </span>
        <span className="w-full shrink-0 sm:w-56">
          <span className="flex justify-between gap-2 text-xs text-muted-foreground">
            <span>
              {counts.tasks ? `${count(counts.done)} of ${count(counts.tasks)} done` : "No tasks"}
            </span>
            {counts.minutes > 0 && (
              <span>
                {planned(counts.done_minutes)} of {planned(counts.minutes)}
              </span>
            )}
          </span>
          <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-muted">
            <span className="block h-full rounded-full bg-primary" style={{ width: `${share}%` }} />
          </span>
        </span>
      </Link>
    </li>
  );
}

/** What recent sprints got done; the numbers are also in the list above. */
function Velocity({ sprints }: { sprints: Sprint[] }) {
  const timed = sprints.some((s) => s.result?.done_minutes);
  const values = sprints.map((s) =>
    timed ? (s.result?.done_minutes ?? 0) / 60 : (s.result?.done ?? 0),
  );
  const average = values.reduce((a, b) => a + b, 0) / values.length;
  const format = (n: number) =>
    timed
      ? formatDuration(Math.round(n * 60) * 60)
      : `${n.toLocaleString("en-US", { maximumFractionDigits: 1 })} tasks`;
  return (
    <Card
      title="Finished per sprint"
      subtitle={`${timed ? "Estimated time of finished tasks" : "Finished tasks"} · ${format(average)} on average`}
    >
      <Plot
        kind="bar"
        label={`${timed ? "Estimated time of finished tasks" : "Finished tasks"} per sprint`}
        series={[{ name: "finished", color: "var(--chart-1)", values }]}
        axisLabels={sprints.map((s) => (s.name.length > 10 ? `${s.name.slice(0, 9)}…` : s.name))}
        titles={sprints.map((s) => s.name)}
        format={format}
        formatAxis={(n) => (timed ? `${n}h` : String(n))}
      />
    </Card>
  );
}
