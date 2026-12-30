import "server-only";
import { notFound } from "next/navigation";
import type { ApiContext } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/errors";
import type { Filter, Preset } from "@/components/crm/toolbar";
import { listMembers } from "@/lib/api/service";
import { addDays, todayKey } from "@/lib/dates";
import { listPipelines, type Change } from "@/lib/crm/service";
import type { CrmView, ViewSection } from "@/lib/crm/types";

// Helpers for the CRM's pages.

export type Search = Promise<Record<string, string | string[] | undefined>>;

/** The address parameters as plain text. */
export async function readSearch(search: Search): Promise<Record<string, string>> {
  return Object.fromEntries(
    Object.entries(await search).flatMap(([k, v]) => {
      const value = Array.isArray(v) ? v[0] : v;
      return value ? [[k, value]] : [];
    }),
  );
}

/** Parameters the schema accepts; made-up ones in an address are ignored. */
export function accepted<T extends object>(
  schema: { shape: Record<string, { safeParse: (v: unknown) => { success: boolean; data?: unknown } }> },
  search: Record<string, string>,
): T {
  return Object.fromEntries(
    Object.entries(search).flatMap(([k, v]) => {
      const parsed = schema.shape[k]?.safeParse(v);
      return parsed?.success ? [[k, parsed.data]] : [];
    }),
  ) as T;
}

export const pageNumber = (search: Record<string, string>) =>
  Math.min(10_000, Math.max(1, Math.trunc(Number(search.page)) || 1));

/** A filter for something that no longer exists finds nothing, rather than failing the page. */
export async function orEmpty<T extends { data: unknown[]; total: number }>(work: Promise<T>) {
  try {
    return await work;
  } catch (e) {
    if (e instanceof ApiError && e.status === 400) return { data: [] as T["data"], total: 0 };
    throw e;
  }
}

export async function or404<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }
}

export async function loadViews(ctx: ApiContext, section: ViewSection): Promise<CrmView[]> {
  const { data } = await ctx.db
    .from("crm_views")
    .select("*")
    .eq("org_id", ctx.orgId)
    .eq("section", section)
    .order("name");
  return data ?? [];
}

export async function ownerFilter(ctx: ApiContext, label = "Owner"): Promise<Filter> {
  const { data } = await listMembers(ctx);
  return {
    key: "owner",
    label,
    options: [
      { value: "me", label: "Me" },
      { value: "none", label: "Nobody" },
      ...data
        .filter((m) => m.access.crm === "edit" && m.id !== ctx.userId)
        .map((m) => ({ value: m.id, label: m.name })),
    ],
  };
}

/** Names of the people, stages and records that changes mention, by id. */
export async function namesIn(ctx: ApiContext, changes: Change[]): Promise<Map<string, string>> {
  const mentioned = (field: string) => [
    ...new Set(
      changes.flatMap((c) => (c.changes[field] ?? []).filter((v): v is string => typeof v === "string")),
    ),
  ];
  const [members, pipelines, ...linked] = await Promise.all([
    listMembers(ctx),
    listPipelines(ctx),
    ...(
      [
        ["crm_companies", "company_id"],
        ["crm_contacts", "contact_id"],
        ["crm_deals", "deal_id"],
      ] as const
    ).map(async ([table, field]) => {
      const ids = mentioned(field);
      if (ids.length === 0) return [];
      const { data } = await ctx.db.from(table).select("id, name").eq("org_id", ctx.orgId).in("id", ids);
      return data ?? [];
    }),
  ]);
  return new Map(
    [...members.data, ...pipelines.data, ...pipelines.data.flatMap((p) => p.stages), ...linked.flat()].map(
      (r) => [r.id, r.name],
    ),
  );
}

export const OWNER_PRESETS: Preset[] = [
  { label: "All", params: {} },
  { label: "Mine", params: { owner: "me" } },
  { label: "No owner", params: { owner: "none" } },
];

export function addedFilter(): Filter {
  const today = todayKey();
  return {
    key: "created_from",
    label: "Added",
    options: [
      { value: today, label: "Today" },
      ...[7, 30, 90].map((n) => ({ value: addDays(today, -n), label: `Last ${n} days` })),
    ],
  };
}
