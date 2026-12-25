"use client";

import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { fetchGoals, qk } from "@/lib/queries";
import { GOAL_STATE_LABEL, percent, type GoalState } from "@/lib/goals";
import { cn } from "@/lib/utils";

export function useGoals(orgId: string) {
  return useQuery({
    queryKey: qk.goals(orgId),
    queryFn: () => fetchGoals(orgId),
    // Progress follows tasks, which change elsewhere.
    staleTime: 0,
  });
}

const TONE: Record<GoalState, string> = {
  empty: "bg-secondary text-secondary-foreground",
  upcoming: "bg-secondary text-secondary-foreground",
  on_track: "bg-info-muted text-info",
  reached: "bg-success-muted text-success",
  behind: "bg-warning-muted text-warning",
  missed: "bg-destructive/10 text-destructive",
};

export function GoalBadge({ state }: { state: GoalState }) {
  return <Badge className={cn("shrink-0", TONE[state])}>{GOAL_STATE_LABEL[state]}</Badge>;
}

/** `expected` marks where a steady pace would be. */
export function ProgressBar({
  progress,
  expected,
  label,
  className,
}: {
  progress: number;
  expected?: number | null;
  label: string;
  className?: string;
}) {
  const now = percent(progress);
  return (
    <div className={cn("relative", className)}>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={now}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-2 overflow-hidden rounded-full bg-secondary"
      >
        <div
          className={cn("h-full rounded-full", now === 100 ? "bg-success" : "bg-primary-solid")}
          style={{ width: `${now}%` }}
        />
      </div>
      {typeof expected === "number" && expected > 0 && expected < 1 && now < 100 && (
        <span
          title={`A steady pace would be at ${percent(expected)}%`}
          className="absolute -top-1 h-4 w-0.5 rounded-full bg-foreground/60"
          style={{ left: `${expected * 100}%` }}
        />
      )}
    </div>
  );
}
