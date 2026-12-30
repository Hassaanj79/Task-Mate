"use client";

import { createContext, useContext } from "react";
import type { Pipeline } from "@/lib/crm/service";
import type { CrmField, Product } from "@/lib/crm/types";

export type CrmData = {
  orgSlug: string;
  me: string;
  isAdmin: boolean;
  /** Whether this person may change records, or only look at them. */
  canEdit: boolean;
  /** Everyone who can own a record. */
  people: { id: string; name: string }[];
  pipelines: Pipeline[];
  /** For allFields and shownFields. */
  fields: CrmField[];
  /** What can be sold; null before migration 0064. */
  products: Product[] | null;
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
