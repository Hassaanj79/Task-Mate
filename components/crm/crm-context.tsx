"use client";

import { createContext, useContext } from "react";
import type { Pipeline } from "@/lib/crm/service";

export type CrmData = {
  orgSlug: string;
  me: string;
  isAdmin: boolean;
  /** Everyone who can own a record. */
  people: { id: string; name: string }[];
  pipelines: Pipeline[];
};

const Ctx = createContext<CrmData | null>(null);

export function CrmProvider({ value, children }: { value: CrmData; children: React.ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCrm() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useCrm must be used within CrmProvider");
  return v;
}
