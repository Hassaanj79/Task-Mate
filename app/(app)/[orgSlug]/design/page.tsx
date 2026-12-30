import { DesignsView } from "@/components/design/designs-view";
import { requireModule } from "@/lib/auth";

export default async function DesignsPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  await requireModule((await params).orgSlug, "design");
  return <DesignsView />;
}
