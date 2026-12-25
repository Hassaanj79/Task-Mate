"use client";

import { useQuery } from "@tanstack/react-query";
import { fetchSprints, qk } from "@/lib/queries";
import type { Sprint } from "@/lib/database.types";

const NONE: Sprint[] = [];

/** `available` is false while loading and until migration 0027 is applied. */
export function useSprints(orgId: string) {
  const { data, error } = useQuery({
    queryKey: qk.sprints(orgId),
    queryFn: () => fetchSprints(orgId),
  });
  return { sprints: data ?? NONE, available: Boolean(data), missing: data === null, error };
}
