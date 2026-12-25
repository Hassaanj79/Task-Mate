"use server";

import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth";
import { announceRepeats, emitEvent, type TriggerType } from "@/lib/automation/engine";
import { emailTaskChanges, snapshotTasks } from "@/lib/email/task-emails";
import { dayKey, dayToTimestamp } from "@/lib/dates";
import { PRIORITY_RANK } from "@/lib/constants";
import type { Task, TaskPriority } from "@/lib/database.types";

export type BulkChange =
  | { kind: "status"; statusId: string }
  | { kind: "priority"; priority: TaskPriority }
  | { kind: "due"; day: string | null }
  | { kind: "assignee"; userId: string; attach: boolean }
  | { kind: "label"; labelId: string; attach: boolean }
  | { kind: "sprint"; sprintId: string | null }
  | { kind: "archive" }
  | { kind: "restore" };

/** Most tasks one call accepts; the caller splits larger selections. */
const MAX = 100;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export type BulkResult = {
  error: string | null;
  /** Tasks that actually changed. */
  changed: string[];
  /** Tasks left alone because their start date is after the new due date. */
  conflicts: number;
};

// Apply one change to many tasks. RLS decides which of them the user may
// touch; tasks that already match are left alone, so they don't trigger
// automations or clutter the activity feed.
export async function bulkUpdateTasks(
  orgId: string,
  ids: string[],
  change: BulkChange,
): Promise<BulkResult> {
  const user = await requireUser();
  const fail = (error: string): BulkResult => ({ error, changed: [], conflicts: 0 });
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX || !ids.every((id) => UUID.test(id)))
    return fail("Invalid selection.");

  const supabase = await createClient();
  const before = await snapshotTasks(supabase, ids);
  let changed: string[] = [];
  let conflicts = 0;
  let action: string;
  let meta: Record<string, unknown> | null = null;
  let event: { type: TriggerType; config?: Record<string, unknown> } | null = null;

  switch (change.kind) {
    case "status":
    case "priority":
    case "due": {
      const { data: rows, error: readError } = await supabase
        .from("tasks")
        .select("id, project_id, status_id, priority, start_date, due_date")
        .eq("org_id", orgId)
        .in("id", ids);
      if (readError) return fail(readError.message);
      let targets = rows ?? [];
      let patch: Partial<Task>;

      if (change.kind === "status") {
        const { data: status } = await supabase
          .from("task_statuses")
          .select("project_id")
          .eq("id", change.statusId)
          .maybeSingle();
        if (!status) return fail("That column no longer exists.");
        targets = targets.filter(
          (t) => t.project_id === status.project_id && t.status_id !== change.statusId,
        );
        patch = { status_id: change.statusId };
        event = { type: "status_changed" };
      } else if (change.kind === "priority") {
        if (!Object.hasOwn(PRIORITY_RANK, change.priority)) return fail("Unknown priority.");
        targets = targets.filter((t) => t.priority !== change.priority);
        patch = { priority: change.priority };
        event = { type: "priority_changed" };
      } else {
        const { day } = change;
        if (day !== null && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return fail("Invalid date.");
        targets = targets.filter((t) => (t.due_date ? dayKey(t.due_date) : null) !== day);
        const ok = targets.filter((t) => !day || !t.start_date || dayKey(t.start_date) <= day);
        conflicts = targets.length - ok.length;
        targets = ok;
        patch = { due_date: day && dayToTimestamp(day) };
        event = { type: "due_changed" };
      }

      action = `updated_${Object.keys(patch)[0]}`;
      meta = patch;
      if (targets.length > 0) {
        const { data, error } = await supabase
          .from("tasks")
          .update(patch as never)
          .in("id", targets.map((t) => t.id))
          .select("id");
        if (error) return fail(error.message);
        changed = (data ?? []).map((t) => t.id);
      }
      break;
    }

    case "assignee": {
      const { data, error } = change.attach
        ? await supabase
            .from("task_assignees")
            .upsert(
              ids.map((id) => ({ task_id: id, user_id: change.userId, org_id: orgId })),
              { onConflict: "task_id,user_id", ignoreDuplicates: true },
            )
            .select("task_id")
        : await supabase
            .from("task_assignees")
            .delete()
            .eq("user_id", change.userId)
            .in("task_id", ids)
            .select("task_id");
      if (error) return fail(error.message);
      changed = (data ?? []).map((r) => r.task_id);
      action = change.attach ? "assigned" : "unassigned";
      meta = { user_id: change.userId };
      event = {
        type: "assignee_changed",
        config: { assignee_id: change.attach ? change.userId : null },
      };
      break;
    }

    case "label": {
      const { data, error } = change.attach
        ? await supabase
            .from("task_labels")
            .upsert(
              ids.map((id) => ({ task_id: id, label_id: change.labelId, org_id: orgId })),
              { onConflict: "task_id,label_id", ignoreDuplicates: true },
            )
            .select("task_id")
        : await supabase
            .from("task_labels")
            .delete()
            .eq("label_id", change.labelId)
            .in("task_id", ids)
            .select("task_id");
      if (error) return fail(error.message);
      changed = (data ?? []).map((r) => r.task_id);
      action = change.attach ? "added_type" : "removed_type";
      meta = { label_id: change.labelId };
      if (change.attach)
        event = { type: "label_added", config: { label_id: change.labelId } };
      break;
    }

    case "sprint": {
      // Subtasks follow their parent.
      let query = supabase
        .from("tasks")
        .update({ sprint_id: change.sprintId })
        .eq("org_id", orgId)
        .is("parent_id", null)
        .in("id", ids);
      if (change.sprintId === null) query = query.not("sprint_id", "is", null);
      else if (UUID.test(change.sprintId))
        query = query.or(`sprint_id.is.null,sprint_id.neq.${change.sprintId}`);
      else return fail("Unknown sprint.");
      const { data, error } = await query.select("id");
      if (error) return fail(error.message);
      changed = (data ?? []).map((t) => t.id);
      action = "updated_sprint_id";
      meta = { sprint_id: change.sprintId };
      break;
    }

    case "archive":
    case "restore": {
      const archiving = change.kind === "archive";
      const query = supabase
        .from("tasks")
        .update({ archived_at: archiving ? new Date().toISOString() : null })
        .eq("org_id", orgId)
        .in("id", ids);
      const { data, error } = await (archiving
        ? query.is("archived_at", null)
        : query.not("archived_at", "is", null)
      ).select("id");
      if (error) return fail(error.message);
      changed = (data ?? []).map((t) => t.id);
      action = archiving ? "archived" : "restored";
      break;
    }

    default:
      return fail("Unknown change.");
  }

  if (changed.length > 0) {
    await supabase.from("activity_log").insert(
      changed.map((id) => ({
        org_id: orgId,
        task_id: id,
        actor_id: user.id,
        action,
        meta,
      })),
    );
    if (event) await emitForAll(supabase, orgId, changed, event, user.id);
    emailTaskChanges(supabase, user.id, before, changed);
  }
  return { error: null, changed, conflicts };
}

async function emitForAll(
  supabase: Awaited<ReturnType<typeof createClient>>,
  orgId: string,
  ids: string[],
  event: { type: TriggerType; config?: Record<string, unknown> },
  actorId: string,
) {
  // Most workspaces have no rule for this event: one query instead of
  // several per task.
  const { count, error } = await supabase
    .from("automations")
    .select("id", { count: "exact", head: true })
    .eq("org_id", orgId)
    .eq("enabled", true)
    .eq("trigger->>type", event.type);
  if (!error && !count) {
    if (event.type === "status_changed") await announceRepeats(supabase, actorId, ids);
    return;
  }

  const queue = [...ids];
  await Promise.all(
    Array.from({ length: 5 }, async () => {
      for (let id = queue.shift(); id; id = queue.shift())
        await emitEvent(supabase, {
          taskId: id,
          type: event.type,
          actorId,
          eventConfig: event.config,
        });
    }),
  );
}
