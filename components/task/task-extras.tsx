"use client";

import { CheckSquare, Hourglass, Repeat, Timer } from "lucide-react";
import { formatDuration } from "@/lib/duration";
import { cn } from "@/lib/utils";
import type { TaskExtras } from "@/lib/database.types";

/** Small signs on cards and rows: waiting, repeats, checklist, time. */
export function ExtrasBadges({ extras, done }: { extras?: TaskExtras; done: boolean }) {
  if (!extras) return null;
  const { waiting_on, repeats, checklist_done, checklist_total, tracked_seconds } = extras;
  const badge = "flex items-center gap-1 whitespace-nowrap text-xs text-muted-foreground";
  return (
    <>
      {waiting_on > 0 && !done && (
        <span
          title={`Waiting on ${waiting_on} ${waiting_on === 1 ? "task" : "tasks"}`}
          className={cn(badge, "text-amber-700 dark:text-amber-400")}
        >
          <Hourglass className="size-3.5" />
          {waiting_on}
        </span>
      )}
      {checklist_total > 0 && (
        <span
          title={`${checklist_done} of ${checklist_total} checklist items done`}
          className={badge}
        >
          <CheckSquare className="size-3.5" />
          {checklist_done}/{checklist_total}
        </span>
      )}
      {tracked_seconds >= 60 && (
        <span title="Time tracked" className={badge}>
          <Timer className="size-3.5" />
          {formatDuration(tracked_seconds)}
        </span>
      )}
      {repeats && (
        <span title="Repeats" className={badge}>
          <Repeat className="size-3.5" />
        </span>
      )}
    </>
  );
}
