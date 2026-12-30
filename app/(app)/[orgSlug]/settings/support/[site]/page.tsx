import { redirect } from "next/navigation";
import { SettingsLayout } from "@/components/settings/settings-layout";
import { SiteSettings } from "@/components/support/site-settings";
import { getActiveOrg } from "@/lib/auth";
import { canManageMembers } from "@/lib/rbac";

export default async function SupportSitePage({ params }: { params: Promise<{ orgSlug: string; site: string }> }) {
  const { orgSlug, site } = await params;
  if (!canManageMembers((await getActiveOrg(orgSlug)).role)) redirect(`/${orgSlug}`);
  return <SettingsLayout wide><SiteSettings key={site} id={site} /></SettingsLayout>;
}
