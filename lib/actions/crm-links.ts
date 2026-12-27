"use server";

import { refresh } from "next/cache";
import { createTaskInput, id } from "@/lib/api/schemas";
import { createTask, listProjects, listTasks } from "@/lib/api/service";
import { check, run, type Result } from "@/lib/crm/action";
import { linkTask as link, recordsOfTask, unlink } from "@/lib/crm/links";
import { linkTaskInput } from "@/lib/crm/schemas";

// Linking tasks to the CRM, from a record's page and from the task's window.

export async function taskRecords(orgSlug: string, taskId: string) {
  return run(orgSlug, (ctx) => recordsOfTask(ctx, check(id, taskId)));
}

export async function linkTask(orgSlug: string, input: unknown): Promise<Result<unknown>> {
  const result = await run(orgSlug, (ctx) => link(ctx, check(linkTaskInput, input)));
  refresh();
  return result;
}

export async function unlinkTask(orgSlug: string, linkId: string): Promise<Result<unknown>> {
  const result = await run(orgSlug, (ctx) => unlink(ctx, check(id, linkId)));
  refresh();
  return result;
}

/** Open tasks to link, by the text typed; the latest changed ones when there's none. */
export async function findTasks(orgSlug: string, q: string) {
  return run(orgSlug, async (ctx) => {
    const { data } = await listTasks(ctx, {
      q: q.trim().slice(0, 200) || undefined,
      status: "open",
      sort: "updated",
      limit: 8,
    });
    return data.map((t) => ({ id: t.id, name: t.title, note: t.project.name }));
  });
}

export async function taskProjects(orgSlug: string) {
  return run(orgSlug, async (ctx) =>
    (await listProjects(ctx)).data.map((p) => ({ id: p.id, name: p.name })),
  );
}

export async function addTask(orgSlug: string, input: unknown): Promise<Result<{ id: string }>> {
  const result = await run(orgSlug, async (ctx) => {
    const { id } = await createTask(ctx, check(createTaskInput, input));
    return { id };
  });
  refresh();
  return result;
}
