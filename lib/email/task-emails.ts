import "server-only";
import { after } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, RichText, TaskPriority, TaskType } from "@/lib/database.types";
import { priorityMeta, taskTypeMeta } from "@/lib/constants";
import { dayKey } from "@/lib/dates";
import { displayName } from "@/lib/format";
import { taskHref } from "@/lib/links";
import { richTextToPlain } from "@/lib/richtext";
import { siteUrl } from "@/lib/site-url";
import { sendAt, wants, type EmailChoices } from "@/lib/email/hours";
import { emailConfigured, sendEmails } from "@/lib/email/send";
import { deliverNewsSoon } from "@/lib/push/deliver";
import {
  taskDigestEmail,
  taskEmail,
  type Change,
  type Email,
  type Reason,
  type TaskDetails,
} from "@/lib/email/task-templates";

// Emails a task's assignees, creator and followers. Take a snapshot before a
// change and hand it to emailTaskChanges afterwards: only what really differs
// is reported, including what automations changed in between.
// Nothing here throws: email must never break the user's action.

type Client = SupabaseClient<Database>;
type Person = { full_name: string | null; email: string } | null;

type Snapshot = {
  id: string;
  project_id: string;
  title: string;
  description: RichText;
  type: TaskType;
  priority: TaskPriority;
  start_date: string | null;
  due_date: string | null;
  archived_at: string | null;
  status_id: string | null;
  status: { name: string } | null;
  project: { name: string } | null;
  org: { name: string; slug: string } | null;
  creator: Person;
  task_assignees: { user_id: string; assigned_at: string; profiles: Person }[];
  task_labels: { labels: { name: string } | null }[];
};
export type Snapshots = Map<string, Snapshot>;

const SNAPSHOT = `id, project_id, title, description, type, priority, start_date, due_date,
  archived_at, status_id, status:task_statuses(name), project:projects(name),
  org:organizations(name, slug), creator:profiles!tasks_created_by_fkey(full_name, email),
  task_assignees(user_id, assigned_at, profiles(full_name, email)), task_labels(labels(name))`;

/** Someone typing a description saves every pause: email once per sitting. */
const DESCRIPTION_QUIET_MS = 15 * 60_000;

export async function snapshotTasks(db: Client, ids: string[]): Promise<Snapshots> {
  if (!emailConfigured() || ids.length === 0) return new Map();
  try {
    const { data, error } = await db.from("tasks").select(SNAPSHOT).in("id", ids);
    if (error) throw new Error(error.message);
    return new Map((data as unknown as Snapshot[]).map((t) => [t.id, t]));
  } catch (e) {
    console.error("task emails: tasks not read", e);
    return new Map();
  }
}

/** `only` limits it to the tasks that a bulk change really touched. */
export function emailTaskChanges(db: Client, actorId: string, before: Snapshots, only?: string[]) {
  const ids = only ? only.filter((id) => before.has(id)) : [...before.keys()];
  if (ids.length === 0) return;
  const current = snapshotTasks(db, ids); // starts now, awaited after the response
  later(async () => {
    const now = await current;
    const changed: { task: Snapshot; changes: Change[]; added: string[] }[] = [];
    for (const id of ids) {
      const was = before.get(id);
      const task = now.get(id);
      if (!was || !task) continue;
      let changes = diff(was, task);
      if (
        changes.some((c) => c.label === "Description") &&
        (await editedDescriptionRecently(db, actorId, id))
      )
        changes = changes.filter((c) => c.label !== "Description");
      if (changes.length === 0) continue;
      const had = new Set(was.task_assignees.map((a) => a.user_id));
      changed.push({
        task,
        changes,
        added: task.task_assignees.map((a) => a.user_id).filter((u) => !had.has(u)),
      });
    }
    if (changed.length === 0) return;

    const byId = new Map(changed.map((c) => [c.task.id, c]));
    const [people, ctx] = await Promise.all([
      recipients(db, [...byId.keys()]),
      context(db, actorId),
    ]);
    const perPerson = new Map<string, Recipient[]>();
    for (const p of people)
      if (wants(p, byId.get(p.task_id)!.added.includes(p.user_id) ? "assigned" : "updates"))
        perPerson.set(p.user_id, [...(perPerson.get(p.user_id) ?? []), p]);

    await deliver(
      [...perPerson.values()].map((rows) => {
        const first = byId.get(rows[0].task_id)!;
        if (rows.length === 1)
          return {
            ...addressed(rows[0]),
            ...taskEmail({
              ...common(ctx, first.task),
              reason: rows[0].reason,
              task: details(ctx, first.task),
              event: { kind: "updated", changes: first.changes },
              assignedYou: first.added.includes(rows[0].user_id),
            }),
          };
        return {
          ...addressed(rows[0]),
          ...taskDigestEmail({
            ...common(ctx, first.task),
            homeUrl: `${ctx.site}/${first.task.org?.slug ?? ""}`,
            items: rows.map((r) => {
              const { task, changes } = byId.get(r.task_id)!;
              return { title: task.title, url: taskUrl(ctx, task), changes };
            }),
          }),
        };
      }),
    );
  });
}

export function emailTaskCreated(
  db: Client,
  actorId: string,
  taskId: string,
  { repeat = false } = {},
) {
  later(async () => {
    const task = (await snapshotTasks(db, [taskId])).get(taskId);
    if (!task) return;
    const [people, ctx] = await Promise.all([recipients(db, [taskId]), context(db, actorId)]);
    await deliver(
      people.filter((p) => wants(p, p.reason === "assignee" ? "assigned" : "updates")).map((p) => ({
        ...addressed(p),
        ...taskEmail({
          ...common(ctx, task),
          reason: p.reason,
          task: details(ctx, task),
          event: { kind: "created", repeat, description: richTextToPlain(task.description) },
          assignedYou: p.reason === "assignee",
        }),
      })),
    );
  });
}

/**
 * To the people mentioned, and to those the task concerns. The database drops
 * anyone who can't open it.
 */
export function emailTaskComment(
  db: Client,
  actorId: string,
  taskId: string,
  mentioned: string[],
  comment: string,
) {
  later(async () => {
    const task = (await snapshotTasks(db, [taskId])).get(taskId);
    if (!task) return;
    const [people, ctx] = await Promise.all([
      recipients(db, [taskId], mentioned),
      context(db, actorId),
    ]);
    await deliver(
      people
        .map((p) => ({ p, you: mentioned.includes(p.user_id) }))
        .filter(({ p, you }) => wants(p, you ? "mentions" : "comments"))
        .map(({ p, you }) => ({
          ...addressed(p),
          ...taskEmail({
            ...common(ctx, task),
            reason: you ? "mentioned" : p.reason,
            task: details(ctx, task),
            event: { kind: you ? "mention" : "comment", comment },
            assignedYou: false,
          }),
        })),
    );
  });
}

// ---- Helpers ----

function later(work: () => Promise<void>) {
  // The same change may have put something in people's bells.
  deliverNewsSoon();
  if (!emailConfigured()) return;
  try {
    after(async () => {
      try {
        await work();
      } catch (e) {
        console.error("task emails:", e);
      }
    });
  } catch (e) {
    console.error("task emails: not scheduled", e);
  }
}

type Recipient = { task_id: string; user_id: string; email: string; reason: Reason } & EmailChoices;

const addressed = (r: Recipient) => ({ to: r.email, at: sendAt(r) });

async function recipients(db: Client, taskIds: string[], also: string[] = []) {
  const { data, error } = await db.rpc("task_email_recipients", {
    p_tasks: taskIds,
    p_also: also,
  });
  if (error) throw new Error(`recipients not read: ${error.message}`);
  return (data ?? []) as Recipient[];
}

type Context = { actor: string; site: string };

async function context(db: Client, actorId: string): Promise<Context> {
  const [{ data }, site] = await Promise.all([
    db.from("profiles").select("full_name, email").eq("id", actorId).maybeSingle(),
    siteUrl(),
  ]);
  return { actor: displayName(data), site };
}

const taskUrl = (ctx: Context, t: Snapshot) =>
  ctx.site + taskHref(t.org?.slug ?? "", t.project_id, t.id);

const common = (ctx: Context, t: Snapshot) => ({
  actor: ctx.actor,
  workspace: t.org?.name ?? "",
  settingsUrl: `${ctx.site}/${t.org?.slug ?? ""}/settings/notifications`,
});

const NO_STATUS = "No status";
const day = (value: string | null) =>
  value &&
  new Date(`${dayKey(value)}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const assigneeNames = (t: Snapshot) =>
  [...t.task_assignees]
    .sort((a, b) => a.assigned_at.localeCompare(b.assigned_at))
    .map((a) => displayName(a.profiles))
    .join(", ");
const labelNames = (t: Snapshot) =>
  t.task_labels
    .flatMap((l) => (l.labels ? [l.labels.name] : []))
    .sort()
    .join(", ");
const ids = (t: Snapshot) => t.task_assignees.map((a) => a.user_id).sort().join();

const details = (ctx: Context, t: Snapshot): TaskDetails => ({
  title: t.title,
  url: taskUrl(ctx, t),
  project: t.project?.name ?? "",
  status: t.status?.name ?? NO_STATUS,
  priority: priorityMeta(t.priority).label,
  assignees: assigneeNames(t),
  start: day(t.start_date),
  due: day(t.due_date),
  labels: labelNames(t),
  createdBy: displayName(t.creator),
});

function diff(a: Snapshot, b: Snapshot): Change[] {
  const changes: Change[] = [];
  const add = (changed: boolean, label: string, from: string | undefined, to: string) => {
    if (changed) changes.push({ label, from, to });
  };
  add(
    a.status_id !== b.status_id,
    "Status",
    a.status?.name ?? NO_STATUS,
    b.status?.name ?? NO_STATUS,
  );
  add(a.title !== b.title, "Title", a.title, b.title);
  add(ids(a) !== ids(b), "Assignees", assigneeNames(a) || "Unassigned", assigneeNames(b) || "Unassigned");
  add(
    a.priority !== b.priority,
    "Priority",
    priorityMeta(a.priority).label,
    priorityMeta(b.priority).label,
  );
  add(day(a.start_date) !== day(b.start_date), "Start date", day(a.start_date) ?? "Not set", day(b.start_date) ?? "Not set");
  add(day(a.due_date) !== day(b.due_date), "Due date", day(a.due_date) ?? "Not set", day(b.due_date) ?? "Not set");
  // The app calls labels "Type".
  add(labelNames(a) !== labelNames(b), "Type", labelNames(a) || "None", labelNames(b) || "None");
  add(a.type !== b.type, "Issue type", taskTypeMeta(a.type).label, taskTypeMeta(b.type).label);
  add(
    JSON.stringify(a.description) !== JSON.stringify(b.description),
    "Description",
    undefined,
    "Edited",
  );
  add(
    Boolean(a.archived_at) !== Boolean(b.archived_at),
    "Archive",
    undefined,
    b.archived_at ? "Moved to the archive" : "Restored from the archive",
  );
  return changes;
}

/** True when an earlier save in the same sitting already sent an email. */
async function editedDescriptionRecently(db: Client, actorId: string, taskId: string) {
  const { count } = await db
    .from("activity_log")
    .select("id", { count: "exact", head: true })
    .eq("task_id", taskId)
    .eq("actor_id", actorId)
    .eq("action", "updated_description")
    .gte("created_at", new Date(Date.now() - DESCRIPTION_QUIET_MS).toISOString());
  return (count ?? 0) > 1; // the first is the save we're reporting
}

async function deliver(messages: ({ to: string; at: Date | null } & Email)[]) {
  if (messages.length > 0) await sendEmails(messages);
}
