import { notFound } from "next/navigation";
import { PipelineSettings } from "@/components/crm/pipeline-settings";
import { crmSession } from "@/lib/crm/session";

export default async function CrmSettingsPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { isAdmin } = await crmSession((await params).orgSlug);
  if (!isAdmin) notFound();
  return <PipelineSettings />;
}
