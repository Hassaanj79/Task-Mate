import { redirect } from "next/navigation";
import { getActiveOrg, getUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { emailConfigured } from "@/lib/email/send";
import { canManageMembers } from "@/lib/rbac";
import { MembersManager } from "@/components/org/members-manager";
import { SettingsLayout } from "@/components/settings/settings-layout";
import type { Profile } from "@/lib/database.types";

export default async function MembersPage({
  params,
}: {
  params: Promise<{ orgSlug: string }>;
}) {
  const { orgSlug } = await params;
  const [org, user] = await Promise.all([getActiveOrg(orgSlug), getUser()]);
  if (!canManageMembers(org.role)) redirect(`/${orgSlug}`);

  const supabase = await createClient();
  const [{ data: members }, { data: invites }, { data: teams }] = await Promise.all([
    supabase
      .from("organization_members")
      .select("*, profiles(*)")
      .eq("org_id", org.id)
      .order("created_at", { ascending: true }),
    supabase
      .from("invitations")
      .select("*")
      .eq("org_id", org.id)
      .eq("status", "pending")
      .order("created_at", { ascending: false }),
    // Not there before migration 0076.
    supabase.from("teams").select("id, name, access").eq("org_id", org.id).order("name"),
  ]);

  return (
    <SettingsLayout wide>
      <MembersManager
        orgId={org.id}
        orgSlug={orgSlug}
        currentUserId={user!.id}
        currentRole={org.role}
        members={(members ?? []).map((m) => ({
          id: m.id,
          role: m.role,
          access: m.access,
          team_id: m.team_id,
          own_access: m.own_access,
          user_id: m.user_id,
          profile: m.profiles as unknown as Profile,
        }))}
        invites={invites ?? []}
        teams={teams}
        sendsEmail={emailConfigured()}
      />
    </SettingsLayout>
  );
}
