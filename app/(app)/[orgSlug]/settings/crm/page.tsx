import { redirect } from "next/navigation";
import { CrmGate } from "@/components/crm/crm-gate";
import { PipelineSettings } from "@/components/crm/pipeline-settings";
import { SettingsLayout } from "@/components/settings/settings-layout";
import { getActiveOrg } from "@/lib/auth";
import { canManageMembers } from "@/lib/rbac";

export default async function CrmSettingsPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params;
  if (!canManageMembers((await getActiveOrg(orgSlug)).role)) redirect(`/${orgSlug}`);
  return (
    <SettingsLayout>
      <CrmGate orgSlug={orgSlug}>
        <PipelineSettings />
      </CrmGate>
    </SettingsLayout>
  );
}
