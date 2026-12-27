import { redirect } from "next/navigation";
import { CrmGate } from "@/components/crm/crm-gate";
import { NotReady } from "@/components/crm/not-ready";
import { RoutingSettings } from "@/components/crm/routing-settings";
import { SettingsLayout } from "@/components/settings/settings-layout";
import { ifReady, listAvailability, listRoutes } from "@/lib/crm/automation";
import { crmSession } from "@/lib/crm/session";

export default async function RoutingPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params;
  const { ctx, isAdmin } = await crmSession(orgSlug);
  if (!isAdmin) redirect(`/${orgSlug}`);
  const data = await ifReady(Promise.all([listRoutes(ctx), listAvailability(ctx)]));
  return (
    <SettingsLayout>
      <div className="mx-auto max-w-3xl px-4 py-8 md:px-8">
        <CrmGate orgSlug={orgSlug}>
          {data ? <RoutingSettings routes={data[0]} availability={data[1]} /> : <NotReady what="Lead routing" />}
        </CrmGate>
      </div>
    </SettingsLayout>
  );
}
