import { DesignView } from "@/components/design/design-view";
import { requireWriter } from "@/lib/design/access";

export default async function DesignPage({ params }: { params: Promise<{ orgSlug: string; designId: string }> }) {
  const { orgSlug, designId } = await params;
  await requireWriter(orgSlug);
  return <DesignView key={designId} id={designId} />;
}
