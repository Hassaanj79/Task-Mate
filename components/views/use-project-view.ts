"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useProject } from "@/components/project/project-context";
import { useSprints } from "@/components/sprints/use-sprints";
import { useExtras, useFields } from "@/components/views/use-extras";
import {
  fetchLabels,
  fetchStatuses,
  fetchTasks,
  qk,
  type TaskWithLabels,
} from "@/lib/queries";
import { doneStatusIds } from "@/lib/status";
import { todayKey } from "@/lib/dates";
import {
  filterTasks,
  parseView,
  writeView,
  type ViewConfig,
  type ViewContext,
} from "@/lib/view-config";
import type { TaskStatus } from "@/lib/database.types";

export type ProjectViewProps = {
  initialStatuses: TaskStatus[];
  initialTasks: TaskWithLabels[];
};

function subscribeToday(onChange: () => void) {
  const timer = setInterval(onChange, 60_000);
  return () => clearInterval(timer);
}

/** Today in the viewer's timezone. The server can only offer its UTC day. */
export function useToday(): string {
  return useSyncExternalStore(subscribeToday, todayKey, () =>
    new Date().toISOString().slice(0, 10),
  );
}

/** Filters, grouping and sorting, kept in the URL. */
export function useView(): [ViewConfig, (next: Partial<ViewConfig>) => void] {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const view = useMemo(() => parseView(searchParams), [searchParams]);
  const setView = useCallback(
    (next: Partial<ViewConfig>) => {
      // Read the live URL: two changes in one tick must not undo each other.
      const params = new URLSearchParams(window.location.search);
      writeView(params, { ...parseView(params), ...next });
      const query = params.toString();
      window.history.replaceState(null, "", query ? `${pathname}?${query}` : pathname);
    },
    [pathname],
  );
  return [view, setView];
}

/** Everything a project view needs: live data plus the active view. */
export function useProjectView({ initialStatuses, initialTasks }: ProjectViewProps) {
  const { orgId, projectId, members, currentUserId } = useProject();
  const [view, setView] = useView();
  const today = useToday();

  const { data: statuses = [] } = useQuery({
    queryKey: qk.statuses(projectId),
    queryFn: () => fetchStatuses(projectId),
    initialData: initialStatuses,
  });
  const { data: tasks = [] } = useQuery({
    queryKey: qk.tasks(projectId),
    queryFn: () => fetchTasks(projectId),
    initialData: initialTasks,
  });
  const { data: labels = [] } = useQuery({
    queryKey: ["labels", orgId],
    queryFn: () => fetchLabels(orgId),
  });

  const { extras } = useExtras();
  const { fields } = useFields();
  const { sprints } = useSprints(orgId);

  const doneIds = useMemo(() => doneStatusIds(statuses), [statuses]);
  const ctx: ViewContext = useMemo(
    () => ({ statuses, members, labels, doneIds, currentUserId, today, fields, extras, sprints }),
    [statuses, members, labels, doneIds, currentUserId, today, fields, extras, sprints],
  );
  const filtered = useMemo(() => filterTasks(tasks, view, ctx), [tasks, view, ctx]);

  return { view, setView, tasks, filtered, ctx, statuses, labels, members, doneIds, today };
}
