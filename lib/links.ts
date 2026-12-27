/** Link that opens a task's panel on its project board. */
export function taskHref(orgSlug: string, projectId: string, taskId?: string | null) {
  const base = `/${orgSlug}/projects/${projectId}/board`;
  return taskId ? `${base}?task=${taskId}` : base;
}

type Named = { id: string; name: string } | null | undefined;

export type ChatNote = { id: string; thread_id: string | null; channel: { id: string; name: string; kind: "channel" | "dm" } };

/** A conversation with a visitor of a website. */
export type SupportNote = { id: string; visitor: { name: string | null; email: string | null } | null };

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
    chat_message_id?: string | null;
    /** Gone for someone who left the channel. */
    chat?: ChatNote | null;
    support?: SupportNote | null;
    type: string;
  },
): { title: string; href: string } {
  if (n.task) return { title: n.task.title, href: taskHref(orgSlug, n.task.project_id, n.task.id) };
  for (const [section, record] of [["deals", n.deal], ["contacts", n.contact], ["companies", n.company]] as const)
    if (record) return { title: record.name, href: `/${orgSlug}/crm/${section}/${record.id}` };
  if (n.doc) return { title: n.doc.title || "Untitled", href: `/${orgSlug}/docs/${n.doc.id}` };
  if (n.form) return { title: n.form.title, href: `/${orgSlug}/projects/${n.form.project_id}/forms/${n.form.id}` };
  if (n.support)
    return { title: n.support.visitor?.name || n.support.visitor?.email || "a visitor", href: `/${orgSlug}/support?c=${n.support.id}` };
  if (n.chat)
    return {
      title: n.chat.channel.kind === "dm" ? "a direct message" : `#${n.chat.channel.name}`,
      href: `/${orgSlug}/chat/${n.chat.channel.id}?${n.chat.thread_id ? `thread=${n.chat.thread_id}&` : ""}m=${n.chat.id}`,
    };
  if (n.chat_message_id) return { title: "a chat you've left", href: `/${orgSlug}/chat` };
  // A follow-up that isn't about a record.
  if (n.type === "assigned") return { title: "", href: `/${orgSlug}/crm/activities` };
  if (n.type === "mention") return { title: "a follow-up", href: `/${orgSlug}/crm/activities` };
  return { title: "a task", href: `/${orgSlug}/inbox` };
}

/** What a workflow or routing rule says, put before the name of the record. */
export const workflowNote = (body: string | null) => `${(body ?? "News").replace(/[\s.:]+$/, "")}:`;
