import "server-only";
import type { ApiContext } from "@/lib/api/auth";
import { log, must, same } from "@/lib/api/service";
import { ApiError, fromDb, invalid } from "@/lib/api/errors";
import type { UpdateTask } from "@/lib/api/schemas";
import { findOpenSprint } from "@/lib/api/sprints";
import { POSITION_STEP } from "@/lib/constants";
import { chosenOptions, hasOptions, parseFieldInput } from "@/lib/fields";
import type {
  ChecklistItem,
  CustomField,
  FieldValue,
  TaskExtras,
  TaskRecurrence,
} from "@/lib/database.types";

// The parts of a task kept in their own tables since migration 0024:
// checklist, dependencies, custom fields and repeating. And its sprint, a column
// that only exists since 0027.

type DbError = { code?: string; message: string } | null;
const notInstalled = (e: DbError) => ["PGRST205", "PGRST200", "42P01"].includes(e?.code ?? "");

/** Rows, or null when the migration hasn't been applied. */
function optional<T>({ data, error }: { data: T[] | null; error: DbError }): T[] | null {
  if (notInstalled(error)) return null;
  if (error) throw fromDb(error);
  return data ?? [];
}

export async function listFields(ctx: ApiContext, projectId: string): Promise<CustomField[]> {
  return (
    optional(
      await ctx.db
        .from("custom_fields")
        .select("*")
        .eq("org_id", ctx.orgId)
        .or(`project_id.is.null,project_id.eq.${projectId}`)
        .order("position")
        .order("created_at"),
    ) ?? []
  );
}

type Linked = { id: string; title: string; archived_at: string | null; status: { category: string } | null };

export async function loadDetails(ctx: ApiContext, task: { id: string; project_id: string }) {
  const side = (mine: "task_id" | "depends_on_id", other: string) =>
    ctx.db
      .from("task_dependencies")
      .select(
        `other:tasks!task_dependencies_${other}_fkey(id, title, archived_at, status:task_statuses(category))`,
      )
      .eq(mine, task.id)
      .order("created_at");
  const [extras, fields, checklist, waiting, blocking, rules, sprints] = await Promise.all([
    ctx.db.from("task_extras").select("*").eq("task_id", task.id),
    listFields(ctx, task.project_id),
    ctx.db.from("checklist_items").select("*").eq("task_id", task.id).order("position").order("created_at"),
    side("task_id", "depends_on_id"),
    side("depends_on_id", "task_id"),
    ctx.db.from("task_recurrences").select("*").eq("task_id", task.id),
    ctx.db.from("tasks").select("sprint:sprints(id, name)").eq("id", task.id),
  ]);
  const extra = optional<TaskExtras>(extras)?.[0];
  if (!extra) return {};
  const links = (r: unknown) =>
    (optional(r as { data: { other: Linked | null }[]; error: DbError }) ?? []).flatMap(({ other }) =>
      other && !other.archived_at
        ? [{ id: other.id, title: other.title, done: other.status?.category === "done" }]
        : [],
    );
  const rule = optional<TaskRecurrence>(rules)?.[0];
  const inSprint = optional(
    sprints as unknown as { data: { sprint: { id: string; name: string } | null }[]; error: DbError },
  );
  return {
    ...(inSprint && { sprint: inSprint[0]?.sprint ?? null }),
    estimate_minutes: extra.estimate_minutes,
    tracked_minutes: Math.round(extra.tracked_seconds / 60),
    checklist: (optional<ChecklistItem>(checklist) ?? []).map(({ title, done }) => ({ title, done })),
    waiting_on: links(waiting),
    blocking: links(blocking),
    custom_fields: Object.fromEntries(
      fields.map((f) => [f.name, publicValue(f, extra.fields[f.id])]),
    ),
    repeat: rule
      ? {
          unit: rule.unit,
          every: rule.every,
          weekdays: rule.weekdays,
          from_completion: rule.from_completion,
          until: rule.until,
        }
      : null,
  };
}

/** Options by name. */
function publicValue(field: CustomField, value: FieldValue | undefined) {
  if (value === undefined) return null;
  if (!hasOptions(field.type)) return value;
  const names = chosenOptions(field, value).map((o) => o.name);
  return field.type === "select" ? (names[0] ?? null) : names;
}

type FieldInput = NonNullable<UpdateTask["custom_fields"]>[string];

function storedValue(field: CustomField, input: FieldInput): FieldValue | null {
  if (input === null || input === "" || (Array.isArray(input) && input.length === 0)) return null;
  const bad = (what: string) => invalid(`custom_fields.${field.name}: ${what}.`);
  const option = (name: string) => {
    const found = field.options.find((o) => o.id === name || same(o.name, name));
    if (!found) throw bad(`choose from ${field.options.map((o) => o.name).join(", ")}`);
    return found.id;
  };
  switch (field.type) {
    case "number":
      if (typeof input !== "number") throw bad("must be a number");
      return input;
    case "checkbox":
      if (typeof input !== "boolean") throw bad("must be true or false");
      // Unticked is the same as empty, as in the app.
      return input || null;
    case "select":
      if (typeof input !== "string") throw bad("must be one option");
      return option(input);
    case "multi_select":
      if (typeof input !== "string" && !Array.isArray(input)) throw bad("must be a list of options");
      return [...new Set([input].flat().map(option))];
    case "date":
      if (typeof input !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input)) throw bad("must be YYYY-MM-DD");
      return input;
    case "url": {
      const url = typeof input === "string" ? parseFieldInput("url", input) : undefined;
      if (typeof url !== "string") throw bad("must be a web address");
      return url;
    }
    default:
      if (typeof input !== "string") throw bad("must be text");
      return input;
  }
}

type Plan = {
  checklist?: { title: string; done: boolean }[];
  waitingAdd: string[];
  waitingRemove: string[];
  set: { field_id: string; value: FieldValue }[];
  clear: string[];
  repeat?: UpdateTask["repeat"];
  sprintId?: string | null;
};

/** Works out what to change, refusing mistakes before anything is saved. */
export async function planDetails(
  ctx: ApiContext,
  task: { id?: string; projectId: string; parentId: string | null },
  input: Pick<UpdateTask, "checklist" | "waiting_on" | "custom_fields" | "repeat" | "sprint">,
): Promise<Plan> {
  const plan: Plan = { waitingAdd: [], waitingRemove: [], set: [], clear: [] };

  if (input.checklist) {
    const wanted = input.checklist.map((i) => ({ title: i.title, done: i.done ?? false }));
    const now = task.id
      ? must(
          await ctx.db
            .from("checklist_items")
            .select("title, done")
            .eq("task_id", task.id)
            .order("position")
            .order("created_at"),
        )
      : [];
    const text = (l: { title: string; done: boolean }[]) => JSON.stringify(l.map((i) => [i.title, i.done]));
    if (text(now) !== text(wanted)) plan.checklist = wanted;
  }

  if (input.waiting_on) {
    const wanted = [...new Set(input.waiting_on.map((x) => x.toLowerCase()))];
    if (task.id && wanted.includes(task.id)) throw invalid("A task can't wait for itself.");
    if (wanted.length > 0) {
      const found = must(
        await ctx.db.from("tasks").select("id").eq("org_id", ctx.orgId).in("id", wanted),
      );
      const missing = wanted.find((x) => !found.some((t) => t.id === x));
      if (missing) throw invalid(`waiting_on: there is no task ${missing}.`);
    }
    const now = task.id
      ? must(
          await ctx.db.from("task_dependencies").select("depends_on_id").eq("task_id", task.id),
        ).map((d) => d.depends_on_id)
      : [];
    plan.waitingAdd = wanted.filter((x) => !now.includes(x));
    plan.waitingRemove = now.filter((x) => !wanted.includes(x));
  }

  const entries = Object.entries(input.custom_fields ?? {});
  if (entries.length > 0) {
    const fields = await listFields(ctx, task.projectId);
    const now = task.id
      ? new Map(
          must(
            await ctx.db.from("custom_field_values").select("field_id, value").eq("task_id", task.id),
          ).map((v) => [v.field_id, v.value]),
        )
      : new Map<string, FieldValue>();
    for (const [key, given] of entries) {
      const field = fields.find((f) => f.id === key.toLowerCase()) ?? fields.find((f) => same(f.name, key));
      if (!field)
        throw invalid(
          `No custom field "${key}" in this project. It has: ${fields.map((f) => f.name).join(", ") || "none"}.`,
        );
      const value = storedValue(field, given);
      if (JSON.stringify(value) === JSON.stringify(now.get(field.id) ?? null)) continue;
      if (value === null) plan.clear.push(field.id);
      else plan.set.push({ field_id: field.id, value });
    }
  }

  if (input.sprint !== undefined) {
    if (task.parentId) throw invalid("sprint: a subtask is always in its task's sprint.");
    const now = task.id
      ? must(await ctx.db.from("tasks").select("sprint_id").eq("id", task.id).single()).sprint_id
      : null;
    const wanted = input.sprint === null ? null : await findOpenSprint(ctx, input.sprint);
    if (wanted !== (now ?? null)) plan.sprintId = wanted;
  }

  if (input.repeat !== undefined) {
    if (input.repeat && task.parentId) throw invalid("Subtasks can't repeat; repeat the parent task.");
    plan.repeat = input.repeat && {
      ...input.repeat,
      weekdays: input.repeat.unit === "week" ? [...new Set(input.repeat.weekdays)] : [],
    };
  }
  return plan;
}

function check({ error }: { error: DbError }) {
  if (error) throw fromDb(error);
}

export async function applyDetails(ctx: ApiContext, taskId: string, plan: Plan) {
  const row = { task_id: taskId, org_id: ctx.orgId };

  // The one the database may refuse goes first.
  if (plan.waitingAdd.length > 0) {
    check(
      await ctx.db
        .from("task_dependencies")
        .upsert(
          plan.waitingAdd.map((depends_on_id) => ({ ...row, depends_on_id })),
          { onConflict: "task_id,depends_on_id", ignoreDuplicates: true },
        ),
    );
    await log(ctx, taskId, "added_dependency", { depends_on_ids: plan.waitingAdd });
  }
  if (plan.sprintId !== undefined) {
    const saved = await ctx.db
      .from("tasks")
      .update({ sprint_id: plan.sprintId })
      .eq("id", taskId)
      .select("id");
    check(saved);
    if (!saved.data?.length)
      throw new ApiError(403, "forbidden", "The key's owner can't edit this project.");
    await log(ctx, taskId, "updated_sprint_id", { sprint_id: plan.sprintId });
  }
  if (plan.set.length > 0)
    check(await ctx.db.from("custom_field_values").upsert(plan.set.map((v) => ({ ...row, ...v }))));
  if (plan.clear.length > 0)
    check(
      await ctx.db.from("custom_field_values").delete().eq("task_id", taskId).in("field_id", plan.clear),
    );
  if (plan.set.length + plan.clear.length > 0)
    await log(ctx, taskId, "updated_field", {
      field_ids: [...plan.set.map((v) => v.field_id), ...plan.clear],
    });
  if (plan.waitingRemove.length > 0) {
    check(
      await ctx.db
        .from("task_dependencies")
        .delete()
        .eq("task_id", taskId)
        .in("depends_on_id", plan.waitingRemove),
    );
    await log(ctx, taskId, "removed_dependency", { depends_on_ids: plan.waitingRemove });
  }

  if (plan.checklist) {
    const old = must(await ctx.db.from("checklist_items").select("id").eq("task_id", taskId));
    // New ones first: a failure in between leaves duplicates, not a lost list.
    if (plan.checklist.length > 0)
      check(
        await ctx.db.from("checklist_items").insert(
          plan.checklist.map((item, i) => ({ ...row, ...item, position: (i + 1) * POSITION_STEP })),
        ),
      );
    if (old.length > 0)
      check(
        await ctx.db
          .from("checklist_items")
          .delete()
          .in("id", old.map((i) => i.id)),
      );
  }

  if (plan.repeat === null) {
    const gone = await ctx.db.from("task_recurrences").delete().eq("task_id", taskId).select("task_id");
    check(gone);
    if (gone.data?.length) await log(ctx, taskId, "updated_recurrence");
  } else if (plan.repeat) {
    const saved = await ctx.db
      .from("task_recurrences")
      .update(plan.repeat)
      .eq("task_id", taskId)
      .select("task_id");
    check(saved);
    if (!saved.data?.length)
      check(await ctx.db.from("task_recurrences").insert({ ...row, ...plan.repeat }));
    await log(ctx, taskId, "updated_recurrence", { ...plan.repeat });
  }
}

