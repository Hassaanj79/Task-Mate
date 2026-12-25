import { SprintsView } from "@/components/sprints/sprints-view";
import { loadOrgDirectory } from "@/lib/org-directory";

export default async function SprintsPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgId, orgSlug } = await loadOrgDirectory((await params).orgSlug);
  return <SprintsView orgId={orgId} orgSlug={orgSlug} />;
}
