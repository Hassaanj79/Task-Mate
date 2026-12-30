import { requireModule } from "@/lib/auth";
import { DocsList } from "@/components/docs/docs-list";

export default async function DocsPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  await requireModule((await params).orgSlug, "tasks");
  return <DocsList />;
}
