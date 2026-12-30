import "server-only";
import { cache } from "react";
import type { ApiContext } from "@/lib/api/auth";
import { requireModule, requireUser } from "@/lib/auth";
import { canEdit, canManageMembers } from "@/lib/rbac";
import { createClient } from "@/lib/supabase/server";

/** The CRM as the signed-in person, who has to have it. */
export const crmSession = cache(async (orgSlug: string) => {
  const [user, org] = await Promise.all([requireUser(), requireModule(orgSlug, "crm")]);
  const ctx: ApiContext = {
    db: await createClient(),
    orgId: org.id,
    userId: user.id,
    canWrite: canEdit(org, "crm"),
    origin: "",
  };
  return { ctx, org, isAdmin: canManageMembers(org.role) };
});
