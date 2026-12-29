import { DesignsView } from "@/components/design/designs-view";
import { requireWriter } from "@/lib/design/access";

export default async function DesignsPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  await requireWriter((await params).orgSlug);
  return <DesignsView />;
}
