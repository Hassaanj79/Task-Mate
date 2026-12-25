import "server-only";
import { requireWrite, type ApiContext } from "@/lib/api/auth";
import { fromDb, invalid, notFound } from "@/lib/api/errors";
import { findMembers, listMembers, must, UUID } from "@/lib/api/service";
import { findSprints, ownersToday } from "@/lib/api/sprints";
import type { CreateGoal, UpdateTarget } from "@/lib/api/schemas";
import { goalProgress, goalState, percent, targetProgress, type TaskCounts } from "@/lib/goals";
import type { Goal, GoalTarget } from "@/lib/database.types";

// Goals (migration 0028). Without it, these answer "needs a database update".

async function load(ctx: ApiContext, goalId?: string) {
  let goals = ctx.db.from("goals").select("*").eq("org_id", ctx.orgId);
  let targets = ctx.db.from("goal_targets").select("*").eq("org_id", ctx.orgId);
  if (goalId) {
    goals = goals.eq("id", goalId);
    targets = targets.eq("goal_id", goalId);
  } else goals = goals.is("archived_at", null);
  const [g, t, counts, members, today] = await Promise.all([
    goals.order("due_date", { nullsFirst: false }).order("created_at").then(must),
    targets.order("created_at").order("id").then(must),
    ctx.db.rpc("goal_task_counts", { p_org: ctx.orgId }).then(must),
    listMembers(ctx),
    ownersToday(ctx),
  ]);
  const people = new Map(members.data.map((m) => [m.id, m.name]));
  const byTarget = new Map(counts.map((c) => [c.target_id, c]));
  return g.map((goal) =>
    shape(goal, t.filter((x) => x.goal_id === goal.id), byTarget, people, today),
  );
}

function shape(
  g: Goal,
  targets: GoalTarget[],
  counts: Map<string, TaskCounts>,
  people: Map<string, string>,
  today: string,
) {
  const progress = goalProgress(targets, counts);
  return {
    id: g.id,
    name: g.name,
    description: g.description,
    owner: g.owner_id && { id: g.owner_id, name: people.get(g.owner_id) ?? "Former member" },
    start_date: g.start_date,
    due_date: g.due_date,
    archived: g.archived_at !== null,
    state: goalState(g, progress, today),
    progress: progress === null ? null : percent(progress),
    targets: targets.map((t) => {
      const tasks = counts.get(t.id);
      return {
        id: t.id,
        name: t.name,
        kind: t.kind,
        progress: percent(targetProgress(t, tasks)),
        ...(t.kind === "number" && {
          start: t.start_value,
          target: t.target_value,
          current: t.current_value,
          unit: t.unit,
        }),
        ...(t.kind === "check" && { done: t.current_value === 1 }),
        ...(t.kind === "tasks" && {
          project_id: t.project_id,
          sprint_id: t.sprint_id,
          tasks_done: tasks?.done ?? 0,
          tasks: tasks?.total ?? 0,
        }),
      };
    }),
  };
}

export const listGoals = async (ctx: ApiContext) => ({ data: await load(ctx) });

export async function getGoal(ctx: ApiContext, goalId: string) {
  const [goal] = UUID.test(goalId) ? await load(ctx, goalId) : [];
  if (!goal) throw notFound("Goal");
  return goal;
}

export async function createGoal(ctx: ApiContext, input: CreateGoal) {
  requireWrite(ctx);
  const start_date = input.start_date ?? (await ownersToday(ctx));
  if (input.due_date && input.due_date < start_date)
    throw invalid("due_date can't be before start_date.");
  const [owner] = await findMembers(ctx, [input.owner ?? "me"]);
  const rows: Partial<GoalTarget>[] = [];
  for (const [i, t] of (input.targets ?? []).entries()) {
    const bad = (what: string) => invalid(`targets.${i}: ${what}.`);
    if (t.target !== undefined && (t.project_id || t.sprint))
      throw bad("give either a target number, a project_id or a sprint");
    if (t.project_id && t.sprint) throw bad("give either project_id or sprint");
    if (t.target === undefined && (t.start !== undefined || t.unit)) throw bad("target is missing");
    if (t.target !== undefined && t.target === (t.start ?? 0)) throw bad("target has to differ from start");
    let sprint_id: string | undefined;
    if (t.sprint) {
      const found = await findSprints(ctx, t.sprint);
      if (found.length !== 1) throw bad("give the name or id of one sprint");
      sprint_id = found[0].id;
    }
    if (t.project_id) {
      const { data, error } = await ctx.db
        .from("projects")
        .select("id")
        .eq("org_id", ctx.orgId)
        .eq("id", t.project_id)
        .maybeSingle();
      if (error) throw fromDb(error);
      if (!data) throw bad("there is no such project");
    }
    rows.push({
      name: t.name,
      kind: t.target !== undefined ? "number" : t.project_id || sprint_id ? "tasks" : "check",
      // Every row needs the same columns.
      unit: t.unit || null,
      start_value: t.start ?? 0,
      target_value: t.target ?? 1,
      project_id: t.project_id ?? null,
      sprint_id: sprint_id ?? null,
    });
  }

  const { id } = must(
    await ctx.db
      .from("goals")
      .insert({
        org_id: ctx.orgId,
        name: input.name,
        description: input.description || null,
        owner_id: owner,
        start_date,
        due_date: input.due_date ?? null,
      })
      .select("id")
      .single(),
  );
  if (rows.length > 0) {
    const { error } = await ctx.db
      .from("goal_targets")
      .insert(rows.map((r) => ({ ...r, org_id: ctx.orgId, goal_id: id })) as never);
    if (error) {
      await ctx.db.from("goals").delete().eq("id", id);
      throw fromDb(error);
    }
  }
  return getGoal(ctx, id);
}

/** Records a target's new value. Answers with the whole goal. */
export async function updateTarget(ctx: ApiContext, targetId: string, input: UpdateTarget) {
  requireWrite(ctx);
  const target = UUID.test(targetId)
    ? must(
        await ctx.db
          .from("goal_targets")
          .select("goal_id")
          .eq("org_id", ctx.orgId)
          .eq("id", targetId),
      )[0]
    : undefined;
  if (!target) throw notFound("Target");
  const { error } = await ctx.db.rpc("update_goal_target", {
    p_target: targetId,
    p_value: Number(input.value),
    p_note: input.note ?? null,
  });
  if (error) throw fromDb(error);
  return getGoal(ctx, target.goal_id);
}
