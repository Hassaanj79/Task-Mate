import { redirect } from "next/navigation";
import { getActiveOrg } from "@/lib/auth";
import { apiConfigured } from "@/lib/api/auth";
import { canManageMembers, canWrite } from "@/lib/rbac";
import { siteUrl } from "@/lib/site-url";
import { createClient } from "@/lib/supabase/server";
import { SettingsLayout } from "@/components/settings/settings-layout";
import {
  IntegrationsSettings,
  type ApiKeyRow,
} from "@/components/settings/integrations-settings";

export default async function IntegrationsPage({
  params,
}: {
  params: Promise<{ orgSlug: string }>;
}) {
  const { orgSlug } = await params;
  const org = await getActiveOrg(orgSlug);
  if (!canWrite(org.role)) redirect(`/${orgSlug}`);
  const isAdmin = canManageMembers(org.role);

  const supabase = await createClient();
  const list = (columns: string) =>
    supabase.from("api_keys").select(columns).eq("org_id", org.id).order("created_at", { ascending: false });
  const columns = "id, name, prefix, can_write, created_at, last_used_at, creator:profiles(full_name, email)";
  let { data, error } = await list(`${columns}, client_id`);
  // Signing in came later (migration 0037).
  const canSignIn = !error;
  if (error?.code === "42703") ({ data, error } = await list(columns));
  if (error) console.error("integrations: can't load API keys", error.message);
  const rows = (data ?? []) as unknown as (ApiKeyRow & { client_id?: string | null })[];

  // What still has to be done on the server before keys and sign-in work.
  const missing = [
    ...(error ? ["run the database migration 0022_api_keys_and_invite_only.sql"] : []),
    ...(!error && !canSignIn ? ["run the database migration 0037_mcp_sign_in.sql"] : []),
    ...(apiConfigured() ? [] : ["set SUPABASE_JWT_SECRET in the app's environment"]),
  ];

  return (
    <SettingsLayout>
      <div className="mx-auto max-w-3xl px-8 py-8">
        <IntegrationsSettings
          orgId={org.id}
          orgSlug={orgSlug}
          appUrl={await siteUrl()}
          keys={error || !isAdmin ? null : rows.filter((r) => !r.client_id)}
          apps={canSignIn ? rows.filter((r) => r.client_id) : null}
          isAdmin={isAdmin}
          missing={missing}
        />
      </div>
    </SettingsLayout>
  );
}
