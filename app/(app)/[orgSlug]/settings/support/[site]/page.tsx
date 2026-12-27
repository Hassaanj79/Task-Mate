import { redirect } from "next/navigation";
import { SettingsLayout } from "@/components/settings/settings-layout";
import { SiteSettings } from "@/components/support/site-settings";
import { crmSession } from "@/lib/crm/session";

export default async function SupportSitePage({ params }: { params: Promise<{ orgSlug: string; site: string }> }) {
  const { orgSlug, site } = await params;
  if (!(await crmSession(orgSlug)).isAdmin) redirect(`/${orgSlug}`);
  return <SettingsLayout wide><SiteSettings key={site} id={site} /></SettingsLayout>;
}
