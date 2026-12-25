"use server";

import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth";
import { emitEvent } from "@/lib/automation/engine";
import { emailTaskCreated } from "@/lib/email/task-emails";
import { hasOptions } from "@/lib/fields";
import { POSITION_STEP } from "@/lib/constants";
import type { FieldOption, FieldType, FieldValue } from "@/lib/database.types";
import type { RepeatRule } from "@/lib/recurrence";

// Checklists, dependencies, time, custom fields, templates and repeating
// tasks (migration 0024). RLS decides who may do what; it skips rows someone
// may not change, so updates check that something was changed.

type Result = { error: string | null };
const OK: Result = { error: null };
const DENIED: Result = { error: "You can't change this." };

async function session() {
  const user = await requireUser();
  return { user, db: await createClient() };
}
type Db = Awaited<ReturnType<typeof createClient>>;

const log = (
  db: Db,
  orgId: string,
  taskId: string,
  actorId: string,
  action: string,
  meta: Record<string, unknown> | null = null,
) =>
  db.from("activity_log").insert({ org_id: orgId, task_id: taskId, actor_id: actorId, action, meta });

const changed = (r: { data: unknown[] | null; error: { message: string } | null }): Result =>
  r.error ? { error: r.error.message } : r.data?.length ? OK : DENIED;

// ---- Checklist ----

export async function addChecklistItems(
  taskId: string,
  orgId: string,
  titles: string[],
): Promise<Result> {
  const { db } = await session();
  const clean = titles.map((t) => String(t).trim().slice(0, 500)).filter(Boolean).slice(0, 100);
  if (clean.length === 0) return { error: "Write something first." };
  const { data: last } = await db
    .from("checklist_items")
    .select("position")
    .eq("task_id", taskId)
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle();
  const from = last ? Number(last.position) : 0;
  const { error } = await db.from("checklist_items").insert(
    clean.map((title, i) => ({
      org_id: orgId,
      task_id: taskId,
      title,
      position: from + (i + 1) * POSITION_STEP,
    })),
  );
  return { error: error?.message ?? null };
}

export async function updateChecklistItem(
  id: string,
  input: { title?: string; done?: boolean; position?: number },
): Promise<Result> {
  const { db } = await session();
  const patch: typeof input = {};
  if (input.title !== undefined) {
    patch.title = String(input.title).trim().slice(0, 500);
    if (!patch.title) return { error: "Write something first." };
  }
  if (input.done !== undefined) patch.done = input.done === true;
  if (Number.isFinite(input.position)) patch.position = input.position;
  return changed(await db.from("checklist_items").update(patch).eq("id", id).select("id"));
}

export async function deleteChecklistItem(id: string): Promise<Result> {
  const { db } = await session();
  return changed(await db.from("checklist_items").delete().eq("id", id).select("id"));
}

// ---- Dependencies ----

export async function setDependency(
  taskId: string,
  dependsOnId: string,
  orgId: string,
  on: boolean,
): Promise<Result> {
  const { user, db } = await session();
  const res = on
    ? await db
        .from("task_dependencies")
        .insert({ task_id: taskId, depends_on_id: dependsOnId, org_id: orgId })
    : await db
        .from("task_dependencies")
        .delete()
        .eq("task_id", taskId)
        .eq("depends_on_id", dependsOnId);
  if (res.error?.code === "23505") return OK; // already linked
  if (res.error) return { error: res.error.message };
  await log(db, orgId, taskId, user.id, on ? "added_dependency" : "removed_dependency", {
    depends_on_id: dependsOnId,
  });
  return OK;
}

// ---- Time ----

/** Starts a timer here, stopping any other one the person has running. */
export async function startTimer(taskId: string): Promise<Result> {
  const { db } = await session();
  const { error } = await db.rpc("start_timer", { p_task: taskId });
  return { error: error?.message ?? null };
}

export async function stopTimer(): Promise<Result> {
  const { user, db } = await session();
  const { data, error } = await db
    .from("time_entries")
    .update({ ended_at: new Date().toISOString() })
    .eq("user_id", user.id)
    .is("ended_at", null)
    .select("org_id, task_id");
  if (error) return { error: error.message };
  for (const e of data ?? []) await log(db, e.org_id, e.task_id, user.id, "logged_time");
  return OK;
}

const logTimeInput = z.object({
  minutes: z.number().int().min(1).max(60 * 24 * 31),
  startedAt: z.iso.datetime({ offset: true }),
  note: z.string().trim().max(500),
});

export async function logTime(
  taskId: string,
  orgId: string,
  input: z.input<typeof logTimeInput>,
): Promise<Result> {
  const { user, db } = await session();
  const parsed = logTimeInput.safeParse(input);
  if (!parsed.success) return { error: "Check the time and date." };
  const { minutes, startedAt, note } = parsed.data;
  const { error } = await db.from("time_entries").insert({
    org_id: orgId,
    task_id: taskId,
    started_at: startedAt,
    ended_at: new Date(Date.parse(startedAt) + minutes * 60_000).toISOString(),
    note: note || null,
  });
  if (error) return { error: error.message };
  await log(db, orgId, taskId, user.id, "logged_time", { minutes });
  return OK;
}

export async function deleteTimeEntry(id: string): Promise<Result> {
  const { db } = await session();
  return changed(await db.from("time_entries").delete().eq("id", id).select("id"));
}

// ---- Custom fields ----

const optionsInput = z
  .array(
    z.object({
      id: z.string().regex(/^[a-z0-9]{1,16}$/),
      name: z.string().trim().min(1).max(60),
      color: z.string().max(60),
    }),
  )
  .max(100);

function cleanOptions(options: FieldOption[]): FieldOption[] | null {
  const parsed = optionsInput.safeParse(options);
  if (!parsed.success) return null;
  const unique = (list: string[]) => new Set(list).size === list.length;
  return unique(parsed.data.map((o) => o.id)) &&
    unique(parsed.data.map((o) => o.name.toLowerCase()))
    ? parsed.data
    : null;
}

const fieldError = (e: { code?: string; message: string }): Result => ({
  error: e.code === "23505" ? "There is already a field with that name." : e.message,
});

export async function createField(input: {
  orgId: string;
  projectId: string | null;
  name: string;
  type: FieldType;
  options: FieldOption[];
}): Promise<Result> {
  const { db } = await session();
  const name = String(input.name).trim();
  if (!name || name.length > 60) return { error: "Give the field a name of up to 60 characters." };
  const options = hasOptions(input.type) ? cleanOptions(input.options) : [];
  if (!options || (hasOptions(input.type) && options.length === 0))
    return { error: "Add at least one option. Each needs its own name." };
  const { error } = await db.from("custom_fields").insert({
    org_id: input.orgId,
    project_id: input.projectId,
    name,
    type: input.type,
    options,
    // After the existing ones; creation time is unique enough.
    position: Date.now(),
  });
  return error ? fieldError(error) : OK;
}

export async function updateField(
  id: string,
  input: { name?: string; options?: FieldOption[]; position?: number },
): Promise<Result> {
  const { db } = await session();
  const patch: typeof input = {};
  if (input.name !== undefined) {
    patch.name = String(input.name).trim();
    if (!patch.name || patch.name.length > 60)
      return { error: "Give the field a name of up to 60 characters." };
  }
  if (input.options !== undefined) {
    const options = cleanOptions(input.options);
    if (!options) return { error: "Each option needs its own name." };
    patch.options = options;
  }
  if (Number.isFinite(input.position)) patch.position = input.position;
  const res = await db.from("custom_fields").update(patch).eq("id", id).select("id");
  return res.error ? fieldError(res.error) : changed(res);
}

export async function deleteField(id: string): Promise<Result> {
  const { db } = await session();
  return changed(await db.from("custom_fields").delete().eq("id", id).select("id"));
}

/** null clears the value. The database checks that it suits the field. */
export async function setFieldValue(
  taskId: string,
  orgId: string,
  fieldId: string,
  value: FieldValue | null,
): Promise<Result> {
  const { user, db } = await session();
  const { error } =
    value === null
      ? await db.from("custom_field_values").delete().eq("task_id", taskId).eq("field_id", fieldId)
      : await db
          .from("custom_field_values")
          .upsert({ task_id: taskId, field_id: fieldId, org_id: orgId, value });
  if (error) return { error: error.message };
  await log(db, orgId, taskId, user.id, "updated_field", { field_id: fieldId, value });
  return OK;
}

// ---- Repeating ----

const ruleInput = z.object({
  unit: z.enum(["day", "week", "month", "year"]),
  every: z.number().int().min(1).max(365),
  weekdays: z.array(z.number().int().min(1).max(7)).max(7),
  from_completion: z.boolean(),
  until: z.iso.date().nullable(),
});

export async function setRecurrence(
  taskId: string,
  orgId: string,
  rule: RepeatRule | null,
): Promise<Result> {
  const { user, db } = await session();
  if (rule === null) {
    const { error } = await db.from("task_recurrences").delete().eq("task_id", taskId);
    if (error) return { error: error.message };
  } else {
    const parsed = ruleInput.safeParse(rule);
    if (!parsed.success) return { error: "Repeat every 1 to 365 days, weeks, months or years." };
    const fields = {
      ...parsed.data,
      weekdays: parsed.data.unit === "week" ? [...new Set(parsed.data.weekdays)] : [],
    };
    // Not an upsert: the task of a rule can't be changed.
    const saved = await db.from("task_recurrences").update(fields).eq("task_id", taskId).select("task_id");
    if (saved.error) return { error: saved.error.message };
    if (saved.data.length === 0) {
      const { error } = await db
        .from("task_recurrences")
        .insert({ task_id: taskId, org_id: orgId, ...fields });
      if (error) return { error: error.message };
    }
  }
  await log(db, orgId, taskId, user.id, "updated_recurrence", rule && { ...rule });
  return OK;
}

// ---- Templates ----

export async function saveTemplate(
  taskId: string,
  name: string,
  everywhere: boolean,
): Promise<Result> {
  const { db } = await session();
  const clean = String(name).trim();
  if (!clean || clean.length > 80) return { error: "Give it a name of up to 80 characters." };
  const { error } = await db.rpc("save_task_template", {
    p_task: taskId,
    p_name: clean,
    p_everywhere: everywhere === true,
  });
  return { error: error?.message ?? null };
}

export async function deleteTemplate(id: string): Promise<Result> {
  const { db } = await session();
  return changed(await db.from("task_templates").delete().eq("id", id).select("id"));
}

export async function createFromTemplate(input: {
  templateId: string;
  orgId: string;
  projectId: string;
  statusId: string | null;
  /** Empty = the template's own title. */
  title: string;
  /** First day of the template's dates; null leaves them out. */
  start: string | null;
}): Promise<{ error: string } | { error: null; id: string }> {
  const { user, db } = await session();
  const { data: id, error } = await db.rpc("create_task_from_template", {
    p_template: input.templateId,
    p_project: input.projectId,
    p_status: input.statusId,
    p_title: input.title.trim() || null,
    p_start: input.start,
  });
  if (error || !id) return { error: error?.message ?? "Could not create the task." };
  await log(db, input.orgId, id, user.id, "created");
  await emitEvent(db, { taskId: id, type: "task_created", actorId: user.id });
  emailTaskCreated(db, user.id, id);
  return { error: null, id };
}
