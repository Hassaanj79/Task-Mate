import { redirect } from "next/navigation";
import { getActiveOrg } from "@/lib/auth";
import { apiConfigured } from "@/lib/api/auth";
import { canManageMembers } from "@/lib/rbac";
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
  if (!canManageMembers(org.role)) redirect(`/${orgSlug}`);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("api_keys")
    .select("id, name, prefix, can_write, created_at, last_used_at, creator:profiles(full_name, email)")
    .eq("org_id", org.id)
    .order("created_at", { ascending: false });
  if (error) console.error("integrations: can't load API keys", error.message);

  // What still has to be done on the server before keys work.
  const missing = [
    ...(error ? ["run the database migration 0022_api_keys_and_invite_only.sql"] : []),
    ...(apiConfigured() ? [] : ["set SUPABASE_JWT_SECRET in the app's environment"]),
  ];

  return (
    <SettingsLayout>
      <div className="mx-auto max-w-3xl px-8 py-8">
        <IntegrationsSettings
          orgId={org.id}
          orgSlug={orgSlug}
          appUrl={await siteUrl()}
          keys={error ? null : ((data ?? []) as unknown as ApiKeyRow[])}
          missing={missing}
        />
      </div>
    </SettingsLayout>
  );
}
