"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Headset, Zap } from "lucide-react";
import { EmptyState } from "@/components/app/empty-state";
import { PageBody, PageHeader } from "@/components/app/page-header";
import { Chip, listClass } from "@/components/app/section";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { fetchOrgActivity, fetchNotifications } from "@/lib/queries";
import { markNotificationsRead } from "@/lib/actions/notifications";
import { visitorNote } from "@/lib/push/news";
import { workflowNote, notificationTarget, taskHref } from "@/lib/links";
import { actionLabel } from "@/lib/activity-text";
import { initials, displayName, relativeTime } from "@/lib/format";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

export function InboxView({
  orgSlug,
  orgId,
}: {
  orgSlug: string;
  orgId: string;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<"all" | "mentions">("mentions");

  const { data: events = [] } = useQuery({
    queryKey: ["org-activity", orgId, "inbox"],
    queryFn: () => fetchOrgActivity(orgId, 40),
    enabled: filter === "all",
  });

  const { data: notifications = [] } = useQuery({
    queryKey: ["notifications", orgId],
    queryFn: () => fetchNotifications(orgId),
  });

  // Opening the For you tab clears the unread badge.
  useEffect(() => {
    if (filter === "mentions" && notifications.some((n) => !n.read)) {
      markNotificationsRead(orgId).then(() =>
        queryClient.invalidateQueries({ queryKey: ["notifications", orgId] }),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, notifications.length]);

  const mentionRows = notifications.map((n) => ({
    id: n.id,
    actor: n.actor,
    /** Nobody did it themselves. */
    auto: n.type === "workflow",
    visitor: n.type === "support" ? visitorNote(n.body).who : null,
    action: n.type === "mention" ? "mentioned you in" : n.type === "workflow" ? workflowNote(n.body) : (n.body ?? "updated"),
    ...notificationTarget(orgSlug, n),
    ...(n.type === "support" && { action: visitorNote(n.body).text, title: "" }),
    created_at: n.created_at,
    body: n.type === "mention" ? n.body : null,
  }));

  const activityRows = events.map((e) => ({
    id: e.id,
    actor: e.actor,
    auto: false,
    visitor: null as string | null,
    action: actionLabel(e.action),
    title: e.task?.title ?? "a task",
    href: e.task ? taskHref(orgSlug, e.task.project_id, e.task.id) : null,
    created_at: e.created_at,
    body: null as string | null,
  }));

  const shown = filter === "mentions" ? mentionRows : activityRows;

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        nav={(
          [
            ["mentions", "For you"],
            ["all", "All activity"],
          ] as const
        ).map(([id, label]) => (
          <Chip key={id} active={filter === id} onClick={() => setFilter(id)}>
            {label}
          </Chip>
        ))}
      />
      <PageBody>
          {shown.length === 0 ? (
            <EmptyState title="You're all caught up" text="No new notifications." />
          ) : (
            <div className={listClass}>
            {shown.map((e) => (
              <button
                key={e.id}
                onClick={() => e.href && router.push(e.href)}
                className="flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-muted"
              >
                <Avatar className="size-8">
                  <AvatarImage src={e.actor?.avatar_url ?? undefined} />
                  <AvatarFallback person={e.actor?.id} className="text-xs">
                    {e.visitor ? <Headset className="size-3.5" /> : e.auto ? <Zap className="size-3.5" /> : initials(e.actor?.full_name, e.actor?.email)}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] leading-snug text-secondary-foreground">
                    <span className="font-semibold text-foreground">
                      {e.visitor ?? (e.auto ? "" : displayName(e.actor))}
                    </span>{" "}
                    {e.action}{" "}
                    <span className="font-medium text-foreground">{e.title}</span>
                  </p>
                  {e.body && (
                    <p className="truncate text-[12px] text-muted-foreground">
                      “{e.body}”
                    </p>
                  )}
                  <p className="text-[11.5px] text-muted-foreground">
                    {relativeTime(e.created_at)}
                  </p>
                </div>
                <ChevronRight className="mt-1 size-4 text-muted-foreground" />
              </button>
            ))}
            </div>
          )}
      </PageBody>
    </div>
  );
}
