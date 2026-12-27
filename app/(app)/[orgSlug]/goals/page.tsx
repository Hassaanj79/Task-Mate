import { GoalsView } from "@/components/goals/goals-view";
import { getUser } from "@/lib/auth";
import { loadOrgDirectory } from "@/lib/org-directory";

export default async function GoalsPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const [directory, user] = await Promise.all([
    loadOrgDirectory((await params).orgSlug),
    getUser(),
  ]);
  return <GoalsView directory={directory} currentUserId={user!.id} />;
}
