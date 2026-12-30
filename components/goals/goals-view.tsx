"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { EmptyState } from "@/components/app/empty-state";
import { PageBody, PageHeader } from "@/components/app/page-header";
import { Lines } from "@/components/app/screen-skeleton";
import { listClass, Section } from "@/components/app/section";
import { GoalBadge, ProgressBar, useGoals } from "@/components/goals/goal-bits";
import { GoalDialog } from "@/components/goals/goal-dialog";
import { shortDay } from "@/components/reports/format";
import { Notice } from "@/components/reports/parts";
import { AssigneeAvatar } from "@/components/task/task-bits";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToday } from "@/components/views/use-project-view";
import { displayName } from "@/lib/format";
import { expectedProgress, goalProgress, goalState, percent } from "@/lib/goals";
import { qk } from "@/lib/queries";
import { canWrite } from "@/lib/rbac";
import type { OrgDirectory } from "@/lib/org-directory";

const EVERYONE = "all";

export function GoalsView({
  directory,
  currentUserId,
}: {
  directory: OrgDirectory;
  currentUserId: string;
}) {
  const { orgId, orgSlug } = directory;
  const writable = canWrite(directory.role);
  const router = useRouter();
  const today = useToday();
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [owner, setOwner] = useState(EVERYONE);
  const { data, error } = useGoals(orgId);
  const people = new Map(directory.members.map((m) => [m.id, m]));

  const rows = (data?.goals ?? []).map((goal) => {
    const targets = data?.targets.get(goal.id) ?? [];
    const progress = goalProgress(targets, data?.counts ?? new Map());
    return { goal, targets, progress, state: goalState(goal, progress, today) };
  });
  const owners = [...new Set(rows.flatMap((r) => r.goal.owner_id ?? []))].flatMap(
    (id) => people.get(id) ?? [],
  );
  const shown = rows.filter((r) => owner === EVERYONE || r.goal.owner_id === owner);
  const sections = [
    { title: "In progress", tone: "blue" as const, list: shown.filter((r) => !r.goal.archived_at && r.state !== "reached") },
    { title: "Reached", tone: "green" as const, list: shown.filter((r) => !r.goal.archived_at && r.state === "reached") },
    { title: "Archived", tone: "slate" as const, list: shown.filter((r) => r.goal.archived_at) },
  ].filter((s) => s.list.length > 0);

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        text="What the team wants to reach, and how far along it is."
        action={
          rows.length > 0 && (
            <>
              {owners.length > 1 && (
                <Select value={owner} onValueChange={setOwner}>
                  <SelectTrigger size="sm" aria-label="Owner">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={EVERYONE}>Everyone&apos;s goals</SelectItem>
                    {owners.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {displayName(m)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {writable && (
                <Button size="sm" onClick={() => setCreating(true)}>
                <Plus className="size-4" />
                New goal
              </Button>
              )}
            </>
          )
        }
      />
      <PageBody>
          {data === null ? (
            <Notice>
              Goals aren&apos;t set up yet. Someone with access to the database needs to apply
              migration 0028.
            </Notice>
          ) : error && !data ? (
            <Notice>Couldn&apos;t load the goals. Reload the page to try again.</Notice>
          ) : !data ? (
            <Lines />
          ) : rows.length === 0 ? (
            <EmptyState title="No goals yet" text="Set something the team wants to reach, then add targets to follow how far along it is.">
              {writable && (
                <Button size="sm" onClick={() => setCreating(true)}>
                <Plus className="size-4" />
                New goal
              </Button>
              )}
            </EmptyState>
          ) : (
            <>
              {sections.length === 0 && <Notice>No goals of this person any more.</Notice>}
              {sections.map(({ title, tone, list }) => (
                <Section key={title} title={title} count={list.length} tone={tone}>
                  <ul className={listClass}>
                    {list.map(({ goal, targets, progress, state }) => (
                      <li key={goal.id}>
                        <Link
                          href={`/${orgSlug}/goals/${goal.id}`}
                          className="flex flex-col gap-2 px-4 py-3 hover:bg-muted sm:flex-row sm:items-center sm:gap-4"
                        >
                          <span className="flex min-w-0 flex-1 items-center gap-3">
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium">{goal.name}</span>
                              <span className="block truncate text-xs text-muted-foreground">
                                {[
                                  goal.due_date && `Due ${shortDay(goal.due_date)}`,
                                  `${targets.length} target${targets.length === 1 ? "" : "s"}`,
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </span>
                            </span>
                            <AssigneeAvatar profile={people.get(goal.owner_id ?? "")} size="md" />
                            <GoalBadge state={state} />
                          </span>
                          <span className="flex w-full shrink-0 items-center gap-3 sm:w-56">
                            <ProgressBar
                              className="flex-1"
                              label={goal.name}
                              progress={progress ?? 0}
                              expected={expectedProgress(goal, today)}
                            />
                            <span className="w-9 text-right text-xs tabular-nums">
                              {progress === null ? "–" : `${percent(progress)}%`}
                            </span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </Section>
              ))}
            </>
          )}
      </PageBody>
      {creating && (
        <GoalDialog
          directory={directory}
          goal={null}
          currentUserId={currentUserId}
          onClose={() => setCreating(false)}
          onSaved={(id) => {
            void queryClient.invalidateQueries({ queryKey: qk.goals(orgId) });
            router.push(`/${orgSlug}/goals/${id}`);
          }}
        />
      )}
    </div>
  );
}
