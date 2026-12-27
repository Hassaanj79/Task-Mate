import { GoalView } from "@/components/goals/goal-view";
import { getUser } from "@/lib/auth";
import { loadOrgDirectory } from "@/lib/org-directory";

export default async function GoalPage({
  params,
}: {
  params: Promise<{ orgSlug: string; goalId: string }>;
}) {
  const { orgSlug, goalId } = await params;
  const [directory, user] = await Promise.all([loadOrgDirectory(orgSlug), getUser()]);
  return <GoalView goalId={goalId} directory={directory} currentUserId={user!.id} />;
}
