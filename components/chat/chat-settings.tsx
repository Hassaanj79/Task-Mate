"use client";

import { PageTitle } from "@/components/app/page-header";
import Link from "next/link";
import { useShell } from "@/components/app/shell-context";
import { useChat } from "@/components/chat/chat-context";
import { NotReady } from "@/components/crm/not-ready";
import { DeviceNotifications } from "@/components/settings/push-settings";

export function ChatSettings() {
  const { setUp } = useChat();
  const { activeSlug } = useShell();
  if (!setUp) return <NotReady what="Team chat" migration="0044" />;
  return (
    <div className="space-y-6">
      <PageTitle text="What a channel notifies you about is set per channel, with the bell at the top of it." />
      <DeviceNotifications />
      <p className="text-[13px] text-muted-foreground">
        What to push and email, for chat and the rest of the app, is under{" "}
        <Link href={`/${activeSlug}/settings/notifications`} className="font-medium text-primary hover:underline">Notifications</Link>.
      </p>
    </div>
  );
}
