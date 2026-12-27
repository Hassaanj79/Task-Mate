import { redirect } from "next/navigation";
import { SettingsLayout } from "@/components/settings/settings-layout";
import { Sites } from "@/components/support/sites";
import { crmSession } from "@/lib/crm/session";

export default async function SupportSitesPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params;
  if (!(await crmSession(orgSlug)).isAdmin) redirect(`/${orgSlug}`);
  return <SettingsLayout><Sites /></SettingsLayout>;
}
