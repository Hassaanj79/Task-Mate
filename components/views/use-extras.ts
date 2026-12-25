"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useProject } from "@/components/project/project-context";
import { fetchExtras, fetchFields, qk, type ExtrasByTask } from "@/lib/queries";
import { doneStatusIds } from "@/lib/status";
import type { CustomField, TaskStatus } from "@/lib/database.types";

const NO_EXTRAS: ExtrasByTask = new Map();
const NO_FIELDS: CustomField[] = [];

/** `available` is false until migration 0024 is applied. */
export function useExtras() {
  const { projectId } = useProject();
  const { data } = useQuery({
    queryKey: qk.extras(projectId),
    queryFn: () => fetchExtras(projectId),
  });
  return { extras: data ?? NO_EXTRAS, available: Boolean(data) };
}

export function useFields() {
  const { orgId, projectId } = useProject();
  const { data } = useQuery({
    queryKey: qk.fields(projectId),
    queryFn: () => fetchFields(orgId, projectId),
  });
  return { fields: data ?? NO_FIELDS, available: Boolean(data) };
}

/** Finishing a task that waits for others is allowed, but worth a warning. */
export function warnIfWaiting(
  queryClient: QueryClient,
  projectId: string,
  taskId: string,
  statusId: string | null | undefined,
) {
  if (!statusId) return;
  const statuses = queryClient.getQueryData<TaskStatus[]>(qk.statuses(projectId)) ?? [];
  const extras = queryClient.getQueryData<ExtrasByTask | null>(qk.extras(projectId));
  const n = extras?.get(taskId)?.waiting_on ?? 0;
  if (n > 0 && doneStatusIds(statuses).has(statusId))
    toast.warning(`Done, but it was still waiting on ${n === 1 ? "another task" : `${n} other tasks`}.`);
}
