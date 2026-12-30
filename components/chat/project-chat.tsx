"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { MessagesSquare } from "lucide-react";
import { toast } from "sonner";
import { useRole } from "@/components/app/shell-context";
import { useChat } from "@/components/chat/chat-context";
import { NewChannel } from "@/components/chat/new-dialogs";
import { Button } from "@/components/ui/button";
import { chatKeys, fetchChannels } from "@/lib/chat/api";
import { canWrite } from "@/lib/rbac";

/** Opens the project's channel, or starts one. */
export function ProjectChat({ id, name }: { id: string; name: string }) {
  const { setUp, loading, orgId, base, channels, go } = useChat();
  const role = useRole("chat");
  const qc = useQueryClient();
  const [making, setMaking] = useState(false);
  if (!setUp || loading) return null;
  const mine = channels.find((c) => c.project_id === id && !c.archived_at);
  if (!mine && !canWrite(role)) return null;
  async function open() {
    if (mine) return go(`${base}/${mine.id}`);
    try {
      const all = await qc.fetchQuery({ queryKey: chatKeys.browse(orgId), queryFn: () => fetchChannels(orgId) });
      const other = all.find((c) => c.project_id === id && !c.archived_at);
      if (other) go(`${base}/${other.id}`);
      else setMaking(true);
    } catch {
      toast.error("That didn't work. Check your connection and try again.");
    }
  }
  return (
    <>
      <Button size="sm" variant="outline" onClick={open} aria-label="Project chat" title="The project's channel">
        <MessagesSquare className="size-4" />
        <span className="max-sm:hidden">Chat</span>
      </Button>
      {making && <NewChannel project={{ id, name }} onClose={() => setMaking(false)} />}
    </>
  );
}
