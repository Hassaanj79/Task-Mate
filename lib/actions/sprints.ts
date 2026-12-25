"use server";

import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth";

// Sprints and working hours (migration 0027). RLS decides who may do what.

type Result = { error: string | null };
type Input = { name: string; goal: string; start_date: string; end_date: string };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function clean(input: Input) {
  return {
    name: String(input.name).trim(),
    goal: String(input.goal ?? "").trim() || null,
    start_date: input.start_date,
    end_date: input.end_date,
  };
}

function problem(s: ReturnType<typeof clean>): string | null {
  if (!s.name || s.name.length > 80) return "Give the sprint a name of at most 80 characters.";
  if (s.goal && s.goal.length > 1000) return "The goal can have at most 1,000 characters.";
  if (!DAY.test(s.start_date) || !DAY.test(s.end_date)) return "Choose a first and a last day.";
  if (s.end_date < s.start_date) return "The last day can't be before the first.";
  return null;
}

function message(error: { code?: string; message: string }): string {
  if (error.code === "23505") return "There's already a sprint with that name.";
  if (error.code === "23514") return "A sprint can last at most 13 weeks.";
  if (error.code === "42501") return "You can't change sprints in this workspace.";
  return error.message;
}

export async function createSprint(
  orgId: string,
  input: Input,
): Promise<{ error: string } | { error: null; id: string }> {
  await requireUser();
  const sprint = clean(input);
  const wrong = problem(sprint);
  if (wrong) return { error: wrong };
  const db = await createClient();
  const { data, error } = await db
    .from("sprints")
    .insert({ org_id: orgId, ...sprint })
    .select("id")
    .single();
  return error ? { error: message(error) } : { error: null, id: data.id };
}

export async function updateSprint(id: string, input: Input): Promise<Result> {
  await requireUser();
  const sprint = clean(input);
  const wrong = problem(sprint);
  if (wrong) return { error: wrong };
  const db = await createClient();
  const { data, error } = await db.from("sprints").update(sprint).eq("id", id).select("id");
  if (error) return { error: message(error) };
  return { error: data.length ? null : "You can't change this sprint." };
}

export async function deleteSprint(id: string): Promise<Result> {
  await requireUser();
  const db = await createClient();
  const { data, error } = await db.from("sprints").delete().eq("id", id).select("id");
  if (error) return { error: message(error) };
  return { error: data.length ? null : "You can't delete this sprint." };
}

/** Unfinished tasks go to `nextId`, or out of any sprint. */
export async function completeSprint(
  id: string,
  nextId: string | null,
): Promise<{ error: string } | { error: null; moved: number }> {
  await requireUser();
  const db = await createClient();
  const { data, error } = await db.rpc("complete_sprint", { p_sprint: id, p_next: nextId });
  return error ? { error: message(error) } : { error: null, moved: data };
}

export async function setCapacity(
  orgId: string,
  userId: string,
  input: { minutes_per_day: number; weekdays: number[] },
): Promise<Result> {
  await requireUser();
  const minutes_per_day = Math.round(Number(input.minutes_per_day));
  if (!(minutes_per_day >= 0 && minutes_per_day <= 1440))
    return { error: "Hours per day must be between 0 and 24." };
  const weekdays = [...new Set(input.weekdays)].filter((d) => d >= 1 && d <= 7).sort();
  const db = await createClient();
  const row = { minutes_per_day, weekdays };
  // Not an upsert: that would need the right to change whose row it is.
  const saved = await db
    .from("work_capacity")
    .update(row)
    .eq("org_id", orgId)
    .eq("user_id", userId)
    .select("user_id");
  if (saved.error) return { error: message(saved.error) };
  if (saved.data.length > 0) return { error: null };
  const { error } = await db.from("work_capacity").insert({ org_id: orgId, user_id: userId, ...row });
  if (error?.code === "42501") return { error: "Only admins can change someone else's hours." };
  return { error: error?.message ?? null };
}
