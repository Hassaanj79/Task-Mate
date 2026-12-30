import { redirect } from "next/navigation";
import { SettingsLayout } from "@/components/settings/settings-layout";
import { Sites } from "@/components/support/sites";
import { getActiveOrg } from "@/lib/auth";
import { canManageMembers } from "@/lib/rbac";

export default async function SupportSitesPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params;
  if (!canManageMembers((await getActiveOrg(orgSlug)).role)) redirect(`/${orgSlug}`);
  return <SettingsLayout><Sites /></SettingsLayout>;
}
