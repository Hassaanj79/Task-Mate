"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, BellRing } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { setTaskFollowing } from "@/lib/actions/tasks";
import { fetchFollowers } from "@/lib/queries";

export function FollowButton({
  taskId,
  orgId,
  userId,
}: {
  taskId: string;
  orgId: string;
  userId: string;
}) {
  const queryClient = useQueryClient();
  const queryKey = ["followers", taskId];
  const { data: followers } = useQuery({
    queryKey,
    queryFn: () => fetchFollowers(taskId),
    retry: false,
  });
  const following = followers?.includes(userId) ?? false;

  const toggle = useMutation({
    mutationFn: async () => {
      const res = await setTaskFollowing(taskId, orgId, !following);
      if (res.error) throw new Error(res.error);
    },
    onError: (e) => toast.error(e.message),
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });

  // Unknown while loading, or before migration 0023 is applied.
  if (!followers) return null;

  return (
    <Button
      variant="ghost"
      size="sm"
      className="h-8 gap-1.5"
      aria-pressed={following}
      disabled={toggle.isPending}
      onClick={() => toggle.mutate()}
      title={following ? "Stop getting emails about this task" : "Get emails about this task"}
    >
      {following ? <BellRing className="size-4" /> : <Bell className="size-4" />}
      {following ? "Following" : "Follow"}
      {followers.length > 0 && (
        <span className="text-muted-foreground">{followers.length}</span>
      )}
    </Button>
  );
}
