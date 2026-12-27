import "server-only";
import type { ApiContext } from "@/lib/api/auth";
import { fromDb } from "@/lib/api/errors";
import { listTasks } from "@/lib/api/service";
import { ifReady } from "@/lib/crm/automation";
import type { RecordRefs } from "@/lib/crm/links";
import { richTextToPlain } from "@/lib/richtext";

/**
 * The tasks of a company, contact or deal with the start of their text: open
 * bugs first, then what's due soonest. null until migration 0035 is applied.
 */
export async function tasksOf(ctx: ApiContext, ref: RecordRefs) {
  const [bugs, open, done] = await Promise.all([
    ifReady(listTasks(ctx, { ...ref, status: "open", type: "bug", sort: "priority", limit: 10 })),
    ifReady(listTasks(ctx, { ...ref, status: "open", sort: "due", limit: 20 })),
    ifReady(listTasks(ctx, { ...ref, status: "done", sort: "updated", limit: 5 })),
  ]);
  if (!bugs || !open || !done) return null;
  const first = new Set(bugs.data.map((t) => t.id));
  const all = [...bugs.data, ...open.data.filter((t) => !first.has(t.id))];

  const texts = new Map<string, string>();
  if (all.length > 0) {
    const { data, error } = await ctx.db.from("tasks").select("id, description").in("id", all.map((t) => t.id));
    if (error) throw fromDb(error);
    for (const t of data) {
      const text = richTextToPlain(t.description).replace(/\s+/g, " ");
      texts.set(t.id, text.length > 240 ? `${text.slice(0, 239).trimEnd()}…` : text);
    }
  }
  return {
    open: all.map((t): CrmTask => ({ ...t, text: texts.get(t.id) })),
    done: done.data as CrmTask[],
    open_total: open.total ?? 0,
    open_bugs: bugs.total ?? 0,
    done_total: done.total ?? 0,
  };
}
export type RecordTasks = NonNullable<Awaited<ReturnType<typeof tasksOf>>>;
export type CrmTask = Awaited<ReturnType<typeof listTasks>>["data"][number] & { text?: string };
