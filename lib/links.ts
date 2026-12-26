/** Link that opens a task's panel on its project board. */
export function taskHref(orgSlug: string, projectId: string, taskId?: string | null) {
  const base = `/${orgSlug}/projects/${projectId}/board`;
  return taskId ? `${base}?task=${taskId}` : base;
}

/** What a notification is about, and where it leads. */
export function notificationTarget(
  orgSlug: string,
  n: {
    task: { id: string; title: string; project_id: string } | null;
    doc?: { id: string; title: string } | null;
    form?: { id: string; title: string; project_id: string } | null;
  },
): { title: string; href: string } {
  if (n.task) return { title: n.task.title, href: taskHref(orgSlug, n.task.project_id, n.task.id) };
  if (n.doc) return { title: n.doc.title || "Untitled", href: `/${orgSlug}/docs/${n.doc.id}` };
  if (n.form) return { title: n.form.title, href: `/${orgSlug}/projects/${n.form.project_id}/forms/${n.form.id}` };
  return { title: "a task", href: `/${orgSlug}/inbox` };
}

/** What an automatic notification says, put before the name of what it's about. */
export const workflowNote = (body: string | null) => `${(body ?? "News").replace(/[\s.:]+$/, "")}:`;
