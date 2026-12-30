"use client";

import { createContext, useContext, useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLevel, useShell } from "@/components/app/shell-context";
import { listen } from "@/lib/chat/live";
import { fetchCounts, fetchNewMentions, supportKeys } from "@/lib/support/api";
import { stayOnline } from "@/lib/support/here";
import type { Counts } from "@/lib/support/types";

type SupportValue = { orgId: string; base: string; /** Whether this person may answer and change things, or only look. */ canAnswer: boolean; /** Before migration 0046, false. */ setUp: boolean; loading: boolean; counts: Counts | null; /** New mentions and reactions. */ mentions: number; refresh: () => void };
const Ctx = createContext<SupportValue | null>(null);
export function useSupport() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSupport must be used within SupportProvider");
  return v;
}

/** What support needs everywhere in the app: how many wait, and news. */
export function SupportProvider({ children }: { children: React.ReactNode }) {
  const { activeOrg, activeSlug } = useShell();
  const level = useLevel("support");
  const orgId = activeOrg.id;
  const qc = useQueryClient();
  const may = level > 0;
  const canAnswer = level === 2;
  const counts = useQuery({
    queryKey: supportKeys.counts(orgId),
    queryFn: () => fetchCounts(orgId),
    enabled: may,
    refetchInterval: (q) => (q.state.data === null ? false : 60_000),
    refetchOnWindowFocus: true,
  });
  const on = !!counts.data;
  const mentions = useQuery({
    queryKey: supportKeys.mentions(orgId, "new"),
    queryFn: () => fetchNewMentions(orgId),
    enabled: on,
    refetchInterval: (q) => (q.state.data === null ? false : 60_000),
    refetchOnWindowFocus: true,
  }).data ?? 0;

  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void qc.invalidateQueries({ queryKey: supportKeys.all(orgId) }), 150);
    };
    const live = listen(`support-org:${orgId}`, { on: { change: soon }, onState: (joined) => joined && soon() });
    return () => {
      clearTimeout(timer);
      live.stop();
    };
  }, [on, orgId, qc]);

  // Only who can answer counts as there for visitors.
  useEffect(() => (on && canAnswer ? stayOnline(orgId) : undefined), [on, canAnswer, orgId]);

  const value = useMemo(
    () => ({
      orgId,
      base: `/${activeSlug}/support`,
      canAnswer,
      setUp: counts.data !== null,
      loading: may && counts.isPending,
      counts: counts.data ?? null,
      mentions,
      refresh: () => void qc.invalidateQueries({ queryKey: supportKeys.all(orgId) }),
    }),
    [orgId, activeSlug, counts.data, counts.isPending, mentions, may, canAnswer, qc],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
