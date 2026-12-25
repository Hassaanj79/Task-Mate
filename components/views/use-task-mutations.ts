"use client";

import { useCallback, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useProject } from "@/components/project/project-context";
import { qk, type TaskWithLabels } from "@/lib/queries";
import { setTaskAssignee, updateTaskFields } from "@/lib/actions/tasks";

type Fields = Pick<
  Parameters<typeof updateTaskFields>[2],
  "title" | "priority" | "status_id" | "start_date" | "due_date"
>;

/** Edits shown immediately and corrected from the server if they fail. */
export function useTaskMutations() {
  const { orgId, projectId } = useProject();
  const queryClient = useQueryClient();

  const refresh = useCallback(
    (taskId?: string) => {
      queryClient.invalidateQueries({ queryKey: qk.tasks(projectId) });
      if (!taskId) return;
      queryClient.invalidateQueries({ queryKey: qk.task(taskId) });
      queryClient.invalidateQueries({ queryKey: qk.activity(taskId) });
    },
    [queryClient, projectId],
  );

  const optimistic = useCallback(
    async (
      taskId: string,
      change: (t: TaskWithLabels) => TaskWithLabels,
      save: () => Promise<{ error: string | null }>,
    ) => {
      // A refetch already under way would bring the old value back.
      await queryClient.cancelQueries({ queryKey: qk.tasks(projectId) });
      queryClient.setQueryData<TaskWithLabels[]>(qk.tasks(projectId), (old) =>
        old?.map((t) => (t.id === taskId ? change(t) : t)),
      );
      try {
        const res = await save();
        if (res.error) toast.error(res.error);
      } catch {
        toast.error("Couldn't save the change. Check your connection.");
      }
      refresh(taskId);
    },
    [queryClient, projectId, refresh],
  );

  return useMemo(
    () => ({
      refresh,
      patch: (taskId: string, fields: Fields) =>
        optimistic(
          taskId,
          (t) => ({ ...t, ...fields }),
          () => updateTaskFields(taskId, orgId, fields),
        ),
      toggleAssignee: (taskId: string, userId: string, attach: boolean) =>
        optimistic(
          taskId,
          (t) => ({
            ...t,
            assignee_ids: attach
              ? [...t.assignee_ids.filter((a) => a !== userId), userId]
              : t.assignee_ids.filter((a) => a !== userId),
          }),
          () => setTaskAssignee(taskId, orgId, userId, attach),
        ),
    }),
    [optimistic, refresh, orgId],
  );
}
