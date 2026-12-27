import { redirect } from "next/navigation";
import { CrmGate } from "@/components/crm/crm-gate";
import { FieldSettings } from "@/components/crm/field-settings";
import { SettingsLayout } from "@/components/settings/settings-layout";
import { propertyCounts } from "@/lib/crm/service";
import { crmSession } from "@/lib/crm/session";

export default async function CrmFieldsPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params;
  const { ctx, isAdmin } = await crmSession(orgSlug);
  if (!isAdmin) redirect(`/${orgSlug}`);
  return (
    <SettingsLayout>
      <div className="mx-auto max-w-3xl px-4 py-8 md:px-8">
        <CrmGate orgSlug={orgSlug}>
          <FieldSettings counts={await propertyCounts(ctx)} />
        </CrmGate>
      </div>
    </SettingsLayout>
  );
}
