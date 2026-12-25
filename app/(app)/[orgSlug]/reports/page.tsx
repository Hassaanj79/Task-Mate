import { ReportsView } from "@/components/reports/reports-view";
import { loadOrgDirectory } from "@/lib/org-directory";

export default async function ReportsPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgId, orgSlug, projects, members } = await loadOrgDirectory((await params).orgSlug);
  return <ReportsView orgId={orgId} orgSlug={orgSlug} projects={projects} members={members} />;
}
