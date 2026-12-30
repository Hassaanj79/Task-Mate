import { BrandView } from "@/components/design/brand-view";
import { requireModule } from "@/lib/auth";

export default async function BrandPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  await requireModule((await params).orgSlug, "design");
  return <BrandView />;
}
