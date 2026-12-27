"use client";

import type { ActivityWithActor } from "@/lib/queries";
import { displayName, relativeTime } from "@/lib/format";

const ACTION_TEXT: Record<string, string> = {
  created: "created this task",
  form_submitted: "made this task with a form",
  status_changed: "moved this task",
  commented: "commented",
  attached_file: "attached a file",
  updated_title: "renamed the task",
  updated_priority: "changed priority",
  updated_assignee_id: "changed the assignee",
  assigned: "added an assignee",
  unassigned: "removed an assignee",
  updated_start_date: "changed the start date",
  updated_due_date: "changed the due date",
  updated_description: "edited the description",
  updated_status_id: "changed the status",
  updated_estimate_minutes: "changed the time estimate",
  updated_sprint_id: "changed the sprint",
  updated_field: "changed a custom field",
  updated_recurrence: "changed how often it repeats",
  repeated: "finished it; the next one was created",
  added_dependency: "linked a task",
  removed_dependency: "unlinked a task",
  logged_time: "tracked time",
  linked_crm: "linked it to the CRM",
  unlinked_crm: "removed a link to the CRM",
};

/** One change to the task, as a line in its activity. */
export function ActivityLine({ event }: { event: ActivityWithActor }) {
  return (
    <div className="flex items-baseline gap-2.5 pl-2.5 text-xs text-muted-foreground">
      <span className="size-1.5 shrink-0 -translate-y-px rounded-full bg-border-strong" />
      <p className="min-w-0 flex-1">
        <span className="font-medium text-foreground">{event.actor || event.action !== "form_submitted" ? displayName(event.actor) : "Someone"}</span>{" "}
        {ACTION_TEXT[event.action] ?? event.action.replaceAll("_", " ")}
      </p>
      <span className="shrink-0">{relativeTime(event.created_at)}</span>
    </div>
  );
}
