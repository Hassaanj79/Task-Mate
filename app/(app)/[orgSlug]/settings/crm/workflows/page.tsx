import { redirect } from "next/navigation";
import { CrmGate } from "@/components/crm/crm-gate";
import { NotReady } from "@/components/crm/not-ready";
import { WorkflowList } from "@/components/crm/workflow-list";
import { SettingsLayout } from "@/components/settings/settings-layout";
import { ifReady, listWorkflows } from "@/lib/crm/automation";
import { crmSession } from "@/lib/crm/session";

export default async function WorkflowsPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params;
  const { ctx, isAdmin } = await crmSession(orgSlug);
  if (!isAdmin) redirect(`/${orgSlug}`);
  const found = await ifReady(listWorkflows(ctx));
  return (
    <SettingsLayout>
      <div className="mx-auto max-w-3xl px-4 py-8 md:px-8">
        <CrmGate orgSlug={orgSlug}>
          {found ? <WorkflowList workflows={found.data} /> : <NotReady what="Workflows" />}
        </CrmGate>
      </div>
    </SettingsLayout>
  );
}
