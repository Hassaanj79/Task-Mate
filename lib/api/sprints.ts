import "server-only";
import { requireWrite, type ApiContext } from "@/lib/api/auth";
import { invalid } from "@/lib/api/errors";
import { must, same } from "@/lib/api/service";
import type { CreateSprint } from "@/lib/api/schemas";
import { todayKey } from "@/lib/dates";
import { sprintState } from "@/lib/sprints";
import type { Sprint, SprintCounts } from "@/lib/database.types";

// Sprints (migration 0027). Without it, these answer "needs a database update".

const EMPTY: SprintCounts = { tasks: 0, done: 0, minutes: 0, done_minutes: 0 };

const load = async (ctx: ApiContext): Promise<Sprint[]> =>
  must(
    await ctx.db.from("sprints").select("*").eq("org_id", ctx.orgId).order("start_date").order("created_at"),
  );

/** Today where the key's owner is. */
export async function ownersToday(ctx: ApiContext): Promise<string> {
  const { timezone } = must(
    await ctx.db.from("profiles").select("timezone").eq("id", ctx.userId).single(),
  );
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timezone || "UTC" }).format(new Date());
  } catch {
    return todayKey();
  }
}

const shape = (s: Sprint, today: string, counts: SprintCounts) => ({
  id: s.id,
  name: s.name,
  goal: s.goal,
  start_date: s.start_date,
  end_date: s.end_date,
  state: sprintState(s, today),
  tasks: counts.tasks,
  done: counts.done,
  estimate_minutes: counts.minutes,
  done_estimate_minutes: counts.done_minutes,
});

export async function listSprints(ctx: ApiContext) {
  const [sprints, totals, today] = await Promise.all([
    load(ctx),
    ctx.db.rpc("sprint_totals", { p_org: ctx.orgId }).then(must),
    ownersToday(ctx),
  ]);
  const byId = new Map(totals.map((t) => [t.sprint_id, t]));
  return { data: sprints.map((s) => shape(s, today, s.result ?? byId.get(s.id) ?? EMPTY)) };
}

export async function createSprint(ctx: ApiContext, input: CreateSprint) {
  requireWrite(ctx);
  if (input.end_date < input.start_date) throw invalid("end_date can't be before start_date.");
  const { data, error } = await ctx.db
    .from("sprints")
    .insert({
      org_id: ctx.orgId,
      name: input.name,
      goal: input.goal || null,
      start_date: input.start_date,
      end_date: input.end_date,
    })
    .select("*")
    .single();
  if (error?.code === "23505") throw invalid(`There is already a sprint called "${input.name}".`);
  if (error?.code === "23514") throw invalid("A sprint can last at most 13 weeks.");
  return shape(must({ data, error }), await ownersToday(ctx), EMPTY);
}

/** Sprints meant by a name, an id or "current", which can be several. */
export async function findSprints(ctx: ApiContext, value: string): Promise<Sprint[]> {
  const sprints = await load(ctx);
  const named = sprints.filter((s) => same(s.id, value) || same(s.name, value));
  if (named.length > 0) return named;
  if (same(value, "current")) {
    const today = await ownersToday(ctx);
    return sprints.filter((s) => sprintState(s, today) === "current");
  }
  throw invalid(`There is no sprint "${value}" in this workspace.`);
}

/** The one sprint a task should go into. */
export async function findOpenSprint(ctx: ApiContext, value: string): Promise<string> {
  const found = await findSprints(ctx, value);
  if (found.length === 0) throw invalid("sprint: no sprint is running now.");
  if (found.length > 1)
    throw invalid(`sprint: several are running now. Choose from ${found.map((s) => s.name).join(", ")}.`);
  if (found[0].completed_at) throw invalid(`sprint: ${found[0].name} is already finished.`);
  return found[0].id;
}
