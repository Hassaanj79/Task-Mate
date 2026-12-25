import { notFound } from "next/navigation";
import { getActiveOrg } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ReportsView } from "@/components/reports/reports-view";
import { canWrite } from "@/lib/rbac";
import type { Profile } from "@/lib/database.types";

export default async function ReportsPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params;
  const org = await getActiveOrg(orgSlug);
  if (!canWrite(org.role)) notFound();

  const supabase = await createClient();
  const [{ data: projects }, { data: members }] = await Promise.all([
    supabase
      .from("projects")
      .select("id, name, color, icon, archived")
      .eq("org_id", org.id)
      .order("name"),
    supabase.from("organization_members").select("profiles(*)").eq("org_id", org.id),
  ]);

  return (
    <ReportsView
      orgId={org.id}
      orgSlug={orgSlug}
      projects={projects ?? []}
      members={(members ?? []).map((m) => m.profiles as unknown as Profile).filter(Boolean)}
    />
  );
}
