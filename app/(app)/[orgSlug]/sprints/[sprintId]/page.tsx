import { SprintView } from "@/components/sprints/sprint-view";
import { loadOrgDirectory } from "@/lib/org-directory";

export default async function SprintPage({
  params,
}: {
  params: Promise<{ orgSlug: string; sprintId: string }>;
}) {
  const { orgSlug, sprintId } = await params;
  return <SprintView sprintId={sprintId} directory={await loadOrgDirectory(orgSlug)} />;
}
