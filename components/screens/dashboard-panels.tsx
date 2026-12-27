"use client";

import Link from "next/link";
import { CalendarClock, Circle, History } from "lucide-react";
import { ToneIcon } from "@/components/app/tone-icon";
import { Card } from "@/components/reports/parts";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { DueDateBadge } from "@/components/task/task-bits";
import { ProjectIcon } from "@/components/project/project-icon";
import { taskHref } from "@/lib/links";
import { actionLabel } from "@/lib/activity-text";
import { initials, displayName, relativeTime } from "@/lib/format";
import type { Profile } from "@/lib/database.types";

type Upcoming = {
  id: string;
  title: string;
  due: string | null;
  projectId: string;
  projectName: string;
  projectColor: string | null;
  projectIcon: string | null;
  statusColor: string | null;
};

type Activity = {
  id: string;
  action: string;
  created_at: string;
  actor: Profile | null;
  taskId: string | null;
  taskTitle: string;
  projectId: string | null;
};

export function DashboardPanels({
  orgSlug,
  upcoming,
  activity,
}: {
  orgSlug: string;
  upcoming: Upcoming[];
  activity: Activity[];
}) {
  return (
    <div className="grid grid-cols-1 gap-3 md:gap-4 lg:grid-cols-[1.3fr_1fr]">
      {/* My upcoming tasks */}
      <Card
        title="My upcoming tasks"
        icon={<ToneIcon icon={CalendarClock} tone="blue" />}
        action={
          <Link
            href={`/${orgSlug}/my-tasks`}
            className="shrink-0 text-xs font-medium whitespace-nowrap text-muted-foreground hover:text-foreground"
          >
            Show all
          </Link>
        }
      >
        {upcoming.length === 0 ? (
          <Empty text="Nothing assigned to you right now." />
        ) : (
          <div className="flex flex-col">
            {upcoming.map((t, i) => (
              <Link
                key={t.id}
                href={taskHref(orgSlug, t.projectId, t.id)}
                className={`flex items-center gap-2.5 px-1.5 py-2.5 transition hover:bg-muted ${
                  i < upcoming.length - 1 ? "border-b" : ""
                }`}
              >
                <Circle
                  className="size-[15px] shrink-0"
                  style={{ color: t.statusColor ?? "#94a3b8" }}
                />
                <span className="grow truncate text-[13px] font-medium">
                  {t.title}
                </span>
                {t.due && <DueDateBadge due={t.due} />}
                <span className="flex items-center gap-1 text-[11px] font-semibold text-muted-foreground">
                  <ProjectIcon
                    icon={t.projectIcon}
                    className="size-3"
                    style={{ color: t.projectColor ?? undefined }}
                  />
                  {t.projectName.split(" ")[0]}
                </span>
              </Link>
            ))}
          </div>
        )}
      </Card>

      {/* Recent activity */}
      <Card title="Recent activity" icon={<ToneIcon icon={History} tone="slate" />}>
        {activity.length === 0 ? (
          <Empty text="No activity yet." />
        ) : (
          <div className="flex flex-col gap-0.5">
            {activity.map((a) => (
              <div key={a.id} className="flex items-start gap-2.5 px-1 py-2">
                <Avatar className="size-[26px]">
                  <AvatarImage src={a.actor?.avatar_url ?? undefined} />
                  <AvatarFallback person={a.actor?.id} className="text-[9px]">
                    {initials(a.actor?.full_name, a.actor?.email)}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] leading-snug text-secondary-foreground">
                    <span className="font-semibold text-foreground">
                      {displayName(a.actor).split(" ")[0]}
                    </span>{" "}
                    {actionLabel(a.action)}{" "}
                    {a.projectId && a.taskId ? (
                      <Link
                        href={taskHref(orgSlug, a.projectId, a.taskId)}
                        className="font-medium text-foreground hover:underline"
                      >
                        {a.taskTitle}
                      </Link>
                    ) : (
                      <span className="font-medium text-foreground">{a.taskTitle}</span>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground" suppressHydrationWarning>
                    {relativeTime(a.created_at)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

const Empty = ({ text }: { text: string }) => (
  <p className="py-8 text-center text-[13px] text-muted-foreground">{text}</p>
);
