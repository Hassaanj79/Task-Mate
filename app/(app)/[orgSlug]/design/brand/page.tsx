import { BrandView } from "@/components/design/brand-view";
import { requireWriter } from "@/lib/design/access";

export default async function BrandPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  await requireWriter((await params).orgSlug);
  return <BrandView />;
}
