"use server";

import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth";
import { POSITION_STEP } from "@/lib/constants";
import { emitEvent } from "@/lib/automation/engine";
import { emailTaskChanges, emailTaskCreated, snapshotTasks } from "@/lib/email/task-emails";
import { dayKey, dayToTimestamp } from "@/lib/dates";
import type { FieldValue, TaskPriority, TaskType } from "@/lib/database.types";

const EDITABLE_FIELDS = new Set([
  "title",
  "description",
  "type",
  "priority",
  "assignee_id",
  "start_date",
  "due_date",
  "status_id",
  "estimate_minutes",
  "sprint_id",
]);

async function logActivity(
  supabase: Awaited<ReturnType<typeof createClient>>,
  orgId: string,
  taskId: string,
  actorId: string,
  action: string,
  meta?: Record<string, unknown>,
) {
  await supabase.from("activity_log").insert({
    org_id: orgId,
    task_id: taskId,
    actor_id: actorId,
    action,
    meta: meta ?? null,
  });
}

export async function createTask(input: {
  orgId: string;
  projectId: string;
  statusId: string | null;
  title: string;
  parentId?: string | null;
  /** Set when adding inside a group or on a calendar day. */
  preset?: {
    type?: TaskType;
    priority?: TaskPriority;
    assignee_id?: string;
    label_id?: string;
    /** The first one is the main assignee. */
    assignee_ids?: string[];
    label_ids?: string[];
    description?: unknown;
    start_date?: string;
    due_date?: string;
    sprint_id?: string;
    field?: { id: string; value: string | boolean };
    /** Custom fields by id. */
    fields?: Record<string, FieldValue>;
  };
}) {
  const user = await requireUser();
  const supabase = await createClient();
  const title = input.title.trim();
  if (!title) return { error: "Title is required." };

  const { type, priority, start_date, due_date, sprint_id, field, description } = input.preset ?? {};
  const assignees = [...new Set(input.preset?.assignee_ids ?? [])];
  const assignee_id = input.preset?.assignee_id ?? assignees[0];
  const labels = [...new Set(input.preset?.label_ids ?? [])];
  if (input.preset?.label_id && !labels.includes(input.preset.label_id))
    labels.push(input.preset.label_id);
  if (start_date && due_date && dayKey(start_date) > dayKey(due_date))
    return { error: "The start date can't be after the due date." };

  // Place at the bottom of the target column (or of the parent's subtasks).
  let position = POSITION_STEP;
  if (input.parentId || input.statusId) {
    const siblings = supabase.from("tasks").select("position");
    const { data: last } = await (input.parentId
      ? siblings.eq("parent_id", input.parentId)
      : siblings
          .eq("project_id", input.projectId)
          .eq("status_id", input.statusId!)
          .is("parent_id", null)
    )
      .order("position", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (last) position = Number(last.position) + POSITION_STEP;
  }

  const { data, error } = await supabase
    .from("tasks")
    .insert({
      ...(type && { type }),
      ...(priority && { priority }),
      ...(assignee_id && { assignee_id }),
      ...(start_date && { start_date: dayKey(start_date) }),
      ...(due_date && { due_date: dayToTimestamp(due_date) }),
      ...(sprint_id && { sprint_id }),
      ...(description ? { description: description as never } : {}),
      org_id: input.orgId,
      project_id: input.projectId,
      status_id: input.statusId,
      parent_id: input.parentId ?? null,
      title,
      position,
      created_by: user.id,
    })
    .select("id")
    .single();

  if (error || !data) return { error: error?.message ?? "Could not create task." };
  // Before the event, so automations and the email see them. The task exists
  // either way, so what didn't save is reported rather than failing.
  const unsaved: string[] = [];
  if (labels.length > 0) {
    const { error: labelError } = await supabase
      .from("task_labels")
      .insert(labels.map((label_id) => ({ task_id: data.id, label_id, org_id: input.orgId })));
    if (labelError) {
      console.error("createTask: label not attached", labelError.message);
      unsaved.push("type");
    }
  }
  const others = assignees.filter((id) => id !== assignee_id);
  if (others.length > 0) {
    const { error: assigneeError } = await supabase
      .from("task_assignees")
      .insert(others.map((user_id) => ({ task_id: data.id, user_id, org_id: input.orgId })));
    if (assigneeError) {
      console.error("createTask: assignees not added", assigneeError.message);
      unsaved.push("other assignees");
    }
  }
  const values = Object.entries({
    ...input.preset?.fields,
    ...(field && { [field.id]: field.value }),
  });
  if (values.length > 0) {
    const { error: fieldError } = await supabase.from("custom_field_values").insert(
      values.map(([field_id, value]) => ({ task_id: data.id, field_id, org_id: input.orgId, value })),
    );
    if (fieldError) {
      console.error("createTask: fields not set", fieldError.message);
      unsaved.push("custom fields");
    }
  }
  await logActivity(supabase, input.orgId, data.id, user.id, "created");
  await emitEvent(supabase, { taskId: data.id, type: "task_created", actorId: user.id });
  emailTaskCreated(supabase, user.id, data.id);
  return { error: null, id: data.id, unsaved };
}

export async function updateTaskFields(
  taskId: string,
  orgId: string,
  input: {
    title?: string;
    description?: unknown;
    type?: TaskType;
    priority?: TaskPriority;
    assignee_id?: string | null;
    start_date?: string | null;
    due_date?: string | null;
    status_id?: string | null;
    estimate_minutes?: number | null;
    sprint_id?: string | null;
  },
) {
  const user = await requireUser();
  const supabase = await createClient();

  // Server actions are callable with any payload: only accept known fields.
  const patch = Object.fromEntries(
    Object.entries(input).filter(([k]) => EDITABLE_FIELDS.has(k)),
  ) as typeof input;
  if (Object.keys(patch).length === 0) return { error: "Nothing to update." };

  if (patch.start_date || patch.due_date) {
    const { data: current } = await supabase
      .from("tasks")
      .select("start_date, due_date")
      .eq("id", taskId)
      .maybeSingle();
    const start = "start_date" in patch ? patch.start_date : current?.start_date;
    const due = "due_date" in patch ? patch.due_date : current?.due_date;
    if (start && due && dayKey(start) > dayKey(due))
      return { error: "The start date can't be after the due date." };
  }

  const before = await snapshotTasks(supabase, [taskId]);
  const { error } = await supabase
    .from("tasks")
    .update(patch as never)
    .eq("id", taskId);
  if (error) return { error: error.message };

  const action = Object.keys(patch)[0] ?? "updated";
  await logActivity(supabase, orgId, taskId, user.id, `updated_${action}`, patch as Record<string, unknown>);

  // Fire field-change automation triggers.
  if ("status_id" in patch)
    await emitEvent(supabase, { taskId, type: "status_changed", actorId: user.id });
  if ("assignee_id" in patch)
    await emitEvent(supabase, { taskId, type: "assignee_changed", actorId: user.id });
  if ("priority" in patch)
    await emitEvent(supabase, { taskId, type: "priority_changed", actorId: user.id });
  if ("due_date" in patch)
    await emitEvent(supabase, { taskId, type: "due_changed", actorId: user.id });
  emailTaskChanges(supabase, user.id, before);

  return { error: null };
}

// Add or remove one assignee. The database keeps tasks.assignee_id (the first
// assignee) in step.
export async function setTaskAssignee(
  taskId: string,
  orgId: string,
  userId: string,
  attach: boolean,
) {
  const user = await requireUser();
  const supabase = await createClient();
  const before = await snapshotTasks(supabase, [taskId]);
  const { error } = attach
    ? await supabase
        .from("task_assignees")
        .insert({ task_id: taskId, user_id: userId, org_id: orgId })
    : await supabase
        .from("task_assignees")
        .delete()
        .eq("task_id", taskId)
        .eq("user_id", userId);
  // 23505: someone else assigned them first — already the desired state.
  if (error && error.code !== "23505") return { error: error.message };
  if (error) return { error: null };

  await logActivity(supabase, orgId, taskId, user.id, attach ? "assigned" : "unassigned", {
    user_id: userId,
  });
  await emitEvent(supabase, {
    taskId,
    type: "assignee_changed",
    actorId: user.id,
    eventConfig: { assignee_id: attach ? userId : null },
  });
  emailTaskChanges(supabase, user.id, before);
  return { error: null };
}

// Persist a drag: new column + fractional position between neighbours.
export async function moveTask(
  taskId: string,
  orgId: string,
  statusId: string | null,
  position: number,
) {
  const user = await requireUser();
  const supabase = await createClient();
  const before = await snapshotTasks(supabase, [taskId]);
  const { error } = await supabase
    .from("tasks")
    .update({ status_id: statusId, position })
    .eq("id", taskId);
  if (error) return { error: error.message };
  await logActivity(supabase, orgId, taskId, user.id, "status_changed", {
    status_id: statusId,
  });
  await emitEvent(supabase, { taskId, type: "status_changed", actorId: user.id });
  emailTaskChanges(supabase, user.id, before);
  return { error: null };
}

// Soft-delete: move to the archive (kept 30 days, then auto-purged).
export async function archiveTask(taskId: string) {
  const user = await requireUser();
  const supabase = await createClient();
  const before = await snapshotTasks(supabase, [taskId]);
  const { data, error } = await supabase
    .from("tasks")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", taskId)
    .select("org_id")
    .single();
  if (error) return { error: error.message };
  if (data)
    await logActivity(supabase, data.org_id, taskId, user.id, "archived");
  emailTaskChanges(supabase, user.id, before);
  return { error: null };
}

export async function restoreTask(taskId: string) {
  const user = await requireUser();
  const supabase = await createClient();
  const before = await snapshotTasks(supabase, [taskId]);
  const { error } = await supabase
    .from("tasks")
    .update({ archived_at: null })
    .eq("id", taskId);
  if (error) return { error: error.message };
  emailTaskChanges(supabase, user.id, before);
  return { error: null };
}

// Permanent delete (used from the archive's "Delete now").
export async function deleteTask(taskId: string) {
  await requireUser();
  const supabase = await createClient();
  const { error } = await supabase.from("tasks").delete().eq("id", taskId);
  if (error) return { error: error.message };
  return { error: null };
}

export async function setTaskLabel(
  taskId: string,
  orgId: string,
  labelId: string,
  attach: boolean,
) {
  const user = await requireUser();
  const supabase = await createClient();
  const before = await snapshotTasks(supabase, [taskId]);
  if (attach) {
    const { error } = await supabase
      .from("task_labels")
      .insert({ task_id: taskId, label_id: labelId, org_id: orgId });
    if (error) return { error: error.message };
    await emitEvent(supabase, {
      taskId,
      type: "label_added",
      actorId: user.id,
      eventConfig: { label_id: labelId },
    });
  } else {
    const { error } = await supabase
      .from("task_labels")
      .delete()
      .eq("task_id", taskId)
      .eq("label_id", labelId);
    if (error) return { error: error.message };
  }
  emailTaskChanges(supabase, user.id, before);
  return { error: null };
}

/** Follow or unfollow a task: followers are emailed about its changes. */
export async function setTaskFollowing(taskId: string, orgId: string, follow: boolean) {
  const user = await requireUser();
  const supabase = await createClient();
  const { error } = follow
    ? await supabase
        .from("task_followers")
        .insert({ task_id: taskId, user_id: user.id, org_id: orgId })
    : await supabase
        .from("task_followers")
        .delete()
        .eq("task_id", taskId)
        .eq("user_id", user.id);
  // 23505: already following.
  if (error && error.code !== "23505") return { error: error.message };
  return { error: null };
}

export async function createLabel(orgId: string, name: string, color: string) {
  await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("labels")
    .insert({ org_id: orgId, name: name.trim(), color })
    .select("*")
    .single();
  if (error) return { error: error.message };
  return { error: null, label: data };
}
