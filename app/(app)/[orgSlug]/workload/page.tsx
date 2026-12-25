import { WorkloadView } from "@/components/workload/workload-view";
import { getUser } from "@/lib/auth";
import { loadOrgDirectory } from "@/lib/org-directory";

export default async function WorkloadPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const [directory, user] = await Promise.all([
    loadOrgDirectory((await params).orgSlug),
    getUser(),
  ]);
  return <WorkloadView directory={directory} currentUserId={user!.id} />;
}
