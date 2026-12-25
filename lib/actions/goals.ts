"use server";

import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth";
import type { GoalTarget } from "@/lib/database.types";

// Goals and their targets (migration 0028). RLS decides who may do what.

type Result = { error: string | null };

export type GoalInput = {
  name: string;
  description: string;
  owner_id: string | null;
  start_date: string;
  due_date: string | null;
};
export type TargetInput = {
  name: string;
  kind: GoalTarget["kind"];
  unit: string;
  start_value: number;
  target_value: number;
  project_id: string | null;
  sprint_id: string | null;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function message(error: { code?: string; message: string }): string {
  if (error.code === "42501") return "You can't change goals in this workspace.";
  if (error.code === "23514") return "Check the values and try again.";
  return error.message;
}

const cleanGoal = (input: GoalInput) => ({
  name: String(input.name).trim(),
  description: String(input.description ?? "").trim() || null,
  owner_id: input.owner_id,
  start_date: input.start_date,
  due_date: input.due_date || null,
});

function goalProblem(g: ReturnType<typeof cleanGoal>): string | null {
  if (!g.name || g.name.length > 200) return "Give the goal a name of at most 200 characters.";
  if (g.description && g.description.length > 5000)
    return "The description can have at most 5,000 characters.";
  if (!DAY.test(g.start_date) || (g.due_date && !DAY.test(g.due_date))) return "Check the dates.";
  if (g.due_date && g.due_date < g.start_date) return "The due date can't be before the start.";
  return null;
}

export async function createGoal(
  orgId: string,
  input: GoalInput,
): Promise<{ error: string } | { error: null; id: string }> {
  await requireUser();
  const goal = cleanGoal(input);
  const wrong = goalProblem(goal);
  if (wrong) return { error: wrong };
  const db = await createClient();
  const { data, error } = await db
    .from("goals")
    .insert({ org_id: orgId, ...goal })
    .select("id")
    .single();
  return error ? { error: message(error) } : { error: null, id: data.id };
}

export async function updateGoal(id: string, input: GoalInput): Promise<Result> {
  await requireUser();
  const goal = cleanGoal(input);
  const wrong = goalProblem(goal);
  if (wrong) return { error: wrong };
  const db = await createClient();
  const { data, error } = await db.from("goals").update(goal).eq("id", id).select("id");
  if (error) return { error: message(error) };
  return { error: data.length ? null : "This goal no longer exists." };
}

export async function archiveGoal(id: string, archived: boolean): Promise<Result> {
  await requireUser();
  const db = await createClient();
  const { data, error } = await db
    .from("goals")
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq("id", id)
    .select("id");
  if (error) return { error: message(error) };
  return { error: data.length ? null : "This goal no longer exists." };
}

export async function deleteGoal(id: string): Promise<Result> {
  await requireUser();
  const db = await createClient();
  const { data, error } = await db.from("goals").delete().eq("id", id).select("id");
  if (error) return { error: message(error) };
  return { error: data.length ? null : "This goal no longer exists." };
}

function targetProblem(t: TargetInput): string | null {
  const name = String(t.name).trim();
  if (!name || name.length > 200) return "Give the target a name of at most 200 characters.";
  if (t.kind === "number") {
    if (!Number.isFinite(t.start_value) || !Number.isFinite(t.target_value))
      return "Enter numbers for the start and the target.";
    if (Math.abs(t.start_value) >= 1e15 || Math.abs(t.target_value) >= 1e15)
      return "That number is too large.";
    if (t.start_value === t.target_value) return "The target has to differ from the start.";
    if (String(t.unit ?? "").trim().length > 20) return "The unit can have at most 20 characters.";
  }
  if (t.kind === "tasks" && Boolean(t.project_id) === Boolean(t.sprint_id))
    return "Choose a project or a sprint.";
  return null;
}

export async function addTarget(orgId: string, goalId: string, input: TargetInput): Promise<Result> {
  await requireUser();
  const wrong = targetProblem(input);
  if (wrong) return { error: wrong };
  const db = await createClient();
  const { error } = await db.from("goal_targets").insert({
    org_id: orgId,
    goal_id: goalId,
    name: input.name.trim(),
    kind: input.kind,
    ...(input.kind === "number" && {
      unit: input.unit.trim() || null,
      start_value: input.start_value,
      target_value: input.target_value,
    }),
    ...(input.kind === "tasks" && { project_id: input.project_id, sprint_id: input.sprint_id }),
  });
  return { error: error && message(error) };
}

/** Its kind, project and sprint stay as they are. */
export async function updateTarget(id: string, input: TargetInput): Promise<Result> {
  await requireUser();
  const wrong = input.kind === "tasks" ? targetProblem({ ...input, kind: "check" }) : targetProblem(input);
  if (wrong) return { error: wrong };
  const db = await createClient();
  const { data, error } = await db
    .from("goal_targets")
    .update({
      name: input.name.trim(),
      ...(input.kind === "number" && {
        unit: input.unit.trim() || null,
        start_value: input.start_value,
        target_value: input.target_value,
      }),
    })
    .eq("id", id)
    .select("id");
  if (error) return { error: message(error) };
  return { error: data.length ? null : "This target no longer exists." };
}

export async function deleteTarget(id: string): Promise<Result> {
  await requireUser();
  const db = await createClient();
  const { data, error } = await db.from("goal_targets").delete().eq("id", id).select("id");
  if (error) return { error: message(error) };
  return { error: data.length ? null : "This target no longer exists." };
}

export async function recordProgress(id: string, value: number, note: string): Promise<Result> {
  await requireUser();
  if (!Number.isFinite(value) || Math.abs(value) >= 1e15) return { error: "Enter a number." };
  if (note.length > 2000) return { error: "The note can have at most 2,000 characters." };
  const db = await createClient();
  const { error } = await db.rpc("update_goal_target", {
    p_target: id,
    p_value: value,
    p_note: note.trim() || null,
  });
  return { error: error && message(error) };
}

export async function addGoalNote(orgId: string, goalId: string, note: string): Promise<Result> {
  await requireUser();
  const text = note.trim();
  if (!text || text.length > 2000) return { error: "Write a note of at most 2,000 characters." };
  const db = await createClient();
  const { error } = await db
    .from("goal_updates")
    .insert({ org_id: orgId, goal_id: goalId, note: text });
  return { error: error && message(error) };
}

export async function deleteGoalNote(id: string): Promise<Result> {
  await requireUser();
  const db = await createClient();
  const { data, error } = await db.from("goal_updates").delete().eq("id", id).select("id");
  if (error) return { error: message(error) };
  return { error: data.length ? null : "You can only delete your own notes." };
}
