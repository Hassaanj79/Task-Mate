import { SprintsView } from "@/components/sprints/sprints-view";
import { loadOrgDirectory } from "@/lib/org-directory";
import { canWrite } from "@/lib/rbac";

export default async function SprintsPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgId, orgSlug, role } = await loadOrgDirectory((await params).orgSlug);
  return <SprintsView orgId={orgId} orgSlug={orgSlug} writable={canWrite(role)} />;
}
