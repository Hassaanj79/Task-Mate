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
      <div className="mx-auto max-w-3xl px-4 py-8 md:px-8">
        <CrmGate orgSlug={orgSlug}>
          <PipelineSettings />
        </CrmGate>
      </div>
    </SettingsLayout>
  );
}
