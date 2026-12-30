import "server-only";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { canSee, type Who } from "@/lib/rbac";
import { createClient } from "@/lib/supabase/server";
import type { AccessModule, ModuleAccess, Organization, OrgRole, Profile } from "@/lib/database.types";

// Current authenticated user (or null). Cached per request.
export const getUser = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
});

// Require a session; redirect to /login otherwise. Returns the user.
export async function requireUser() {
  const user = await getUser();
  if (!user) redirect("/login");
  return user;
}

export const getProfile = cache(async (): Promise<Profile | null> => {
  const user = await getUser();
  if (!user) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();
  return data;
});

export type MembershipOrg = Organization & { role: OrgRole; access?: ModuleAccess };

// All orgs the current user belongs to, with their role in each.
export const getUserOrgs = cache(async (): Promise<MembershipOrg[]> => {
  const user = await getUser();
  if (!user) return [];
  const supabase = await createClient();
  // RLS lets you read co-members' rows too, so filter to your own memberships.
  const { data, error } = await supabase
    .from("organization_members")
    .select("*, organizations(*)")
    .eq("user_id", user.id)
    .order("created_at", { ascending: true });

  if (error || !data) return [];

  // Dedupe by org id (a user could have more than one membership row).
  const byId = new Map<string, MembershipOrg>();
  for (const row of data) {
    if (!row.organizations) continue;
    const org = row.organizations as unknown as Organization;
    if (!byId.has(org.id)) byId.set(org.id, { ...org, role: row.role as OrgRole, access: row.access });
  }
  return [...byId.values()];
});

// Resolve the active org by slug from the URL. Redirects if the user
// isn't a member (RLS would hide it anyway, this is the friendly path).
export async function getActiveOrg(slug: string): Promise<MembershipOrg> {
  const orgs = await getUserOrgs();
  const org = orgs.find((o) => o.slug === slug);
  if (!org) redirect("/");
  return org;
}

/** The workspace, for a page of a module. Who doesn't have the module gets "not found". */
export async function requireModule(slug: string, module: AccessModule): Promise<MembershipOrg> {
  const org = await getActiveOrg(slug);
  if (!canSee(org, module)) notFound();
  return org;
}

/** Where someone starts in a workspace: Tasks, or else the first module they have. */
export function startOf(slug: string, who: Who): string {
  if (canSee(who, "tasks")) return `/${slug}`;
  const first = (["crm", "chat", "support", "design"] as const).find((m) => canSee(who, m));
  return `/${slug}/${first ?? "settings/profile"}`;
}
