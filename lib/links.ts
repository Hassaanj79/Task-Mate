/** Link that opens a task's panel on its project board. */
export function taskHref(orgSlug: string, projectId: string, taskId?: string | null) {
  const base = `/${orgSlug}/projects/${projectId}/board`;
  return taskId ? `${base}?task=${taskId}` : base;
}
