import { requireModule } from "@/lib/auth";
import { DocPage } from "@/components/docs/doc-page";

export default async function Page({ params }: { params: Promise<{ orgSlug: string; docId: string }> }) {
  const { orgSlug, docId } = await params;
  await requireModule(orgSlug, "tasks");
  return <DocPage key={docId} docId={docId} />;
}
