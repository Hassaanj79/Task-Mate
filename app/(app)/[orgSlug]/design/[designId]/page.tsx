import { DesignView } from "@/components/design/design-view";
import { requireModule } from "@/lib/auth";

export default async function DesignPage({ params }: { params: Promise<{ orgSlug: string; designId: string }> }) {
  const { orgSlug, designId } = await params;
  await requireModule(orgSlug, "design");
  return <DesignView key={designId} id={designId} />;
}
