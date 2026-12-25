import "server-only";
import { notFound } from "next/navigation";
import { cache } from "react";
import type { ApiContext } from "@/lib/api/auth";
import { getActiveOrg, requireUser } from "@/lib/auth";
import { canWrite } from "@/lib/rbac";
import { createClient } from "@/lib/supabase/server";

/** The CRM as the signed-in person. Guests don't get it. */
export const crmSession = cache(async (orgSlug: string) => {
  const [user, org] = await Promise.all([requireUser(), getActiveOrg(orgSlug)]);
  if (!canWrite(org.role)) notFound();
  const ctx: ApiContext = {
    db: await createClient(),
    orgId: org.id,
    userId: user.id,
    canWrite: true,
    origin: "",
  };
  return { ctx, org, isAdmin: org.role === "owner" || org.role === "admin" };
});
