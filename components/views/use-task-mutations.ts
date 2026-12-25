"use client";

import { useCallback, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useProject } from "@/components/project/project-context";
import { qk, type ExtrasByTask, type TaskWithLabels } from "@/lib/queries";
import { setFieldValue } from "@/lib/actions/power";
import { setTaskAssignee, updateTaskFields } from "@/lib/actions/tasks";
import { warnIfWaiting } from "@/components/views/use-extras";
import type { FieldValue } from "@/lib/database.types";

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
      patch: async (taskId: string, fields: Fields) => {
        warnIfWaiting(queryClient, projectId, taskId, fields.status_id);
        await optimistic(
          taskId,
          (t) => ({ ...t, ...fields }),
          () => updateTaskFields(taskId, orgId, fields),
        );
      },
      setField: async (taskId: string, fieldId: string, value: FieldValue | null) => {
        const key = qk.extras(projectId);
        await queryClient.cancelQueries({ queryKey: key });
        queryClient.setQueryData<ExtrasByTask | null>(key, (old) => {
          const row = old?.get(taskId);
          if (!old || !row) return old;
          const fields = { ...row.fields };
          if (value === null) delete fields[fieldId];
          else fields[fieldId] = value;
          return new Map(old).set(taskId, { ...row, fields });
        });
        try {
          const res = await setFieldValue(taskId, orgId, fieldId, value);
          if (res.error) toast.error(res.error);
        } catch {
          toast.error("Couldn't save the change. Check your connection.");
        }
        refresh(taskId);
      },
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
    [optimistic, refresh, orgId, projectId, queryClient],
  );
}
