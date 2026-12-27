/** Link that opens a task's panel on its project board. */
export function taskHref(orgSlug: string, projectId: string, taskId?: string | null) {
  const base = `/${orgSlug}/projects/${projectId}/board`;
  return taskId ? `${base}?task=${taskId}` : base;
}

type Named = { id: string; name: string } | null | undefined;

/** What a notification is about, and where it leads. */
export function notificationTarget(
  orgSlug: string,
  n: {
    task: { id: string; title: string; project_id: string } | null;
    company?: Named;
    contact?: Named;
    deal?: Named;
    doc?: { id: string; title: string } | null;
    form?: { id: string; title: string; project_id: string } | null;
    type: string;
  },
): { title: string; href: string } {
  if (n.task) return { title: n.task.title, href: taskHref(orgSlug, n.task.project_id, n.task.id) };
  for (const [section, record] of [["deals", n.deal], ["contacts", n.contact], ["companies", n.company]] as const)
    if (record) return { title: record.name, href: `/${orgSlug}/crm/${section}/${record.id}` };
  if (n.doc) return { title: n.doc.title || "Untitled", href: `/${orgSlug}/docs/${n.doc.id}` };
  if (n.form) return { title: n.form.title, href: `/${orgSlug}/projects/${n.form.project_id}/forms/${n.form.id}` };
  // A follow-up that isn't about a record.
  if (n.type === "assigned") return { title: "", href: `/${orgSlug}/crm/activities` };
  if (n.type === "mention") return { title: "a follow-up", href: `/${orgSlug}/crm/activities` };
  return { title: "a task", href: `/${orgSlug}/inbox` };
}

/** What a workflow or routing rule says, put before the name of the record. */
export const workflowNote = (body: string | null) => `${(body ?? "News").replace(/[\s.:]+$/, "")}:`;
