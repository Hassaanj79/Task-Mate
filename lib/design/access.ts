import "server-only";
import { notFound } from "next/navigation";
import { getActiveOrg } from "@/lib/auth";
import { canWrite } from "@/lib/rbac";

/** Guests don't get the design pages; the database keeps the rest from them too. */
export async function requireWriter(orgSlug: string) {
  if (!canWrite((await getActiveOrg(orgSlug)).role)) notFound();
}
