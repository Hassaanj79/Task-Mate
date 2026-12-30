"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Clock, Hash, MessageSquareReply, MessagesSquare, Plus, Search, X } from "lucide-react";
import { toast } from "sonner";
import { useRole } from "@/components/app/shell-context";
import { ChatLink, useChat } from "@/components/chat/chat-context";
import { NewChannel, NewDirectMessage } from "@/components/chat/new-dialogs";
import { ChannelIcon, UnreadBadge } from "@/components/chat/parts";
import { callChat, chatKeys } from "@/lib/chat/api";
import type { MyChannel } from "@/lib/chat/types";
import { useScreenPath } from "@/lib/navigating";
import { canWrite } from "@/lib/rbac";
import { cn } from "@/lib/utils";

/** The left panel of chat: threads, channels and direct messages. */
export function ChatNav({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const { channels, threads, scheduled, titleOf, base, setUp, orgId, go } = useChat();
  const qc = useQueryClient();
  const role = useRole("chat");
  const path = useScreenPath();
  const search = useSearchParams();
  const [making, setMaking] = useState<"channel" | "dm" | null>(null);
  if (!setUp) return null;

  const byName = (a: MyChannel, b: MyChannel) => titleOf(a).localeCompare(titleOf(b));
  const starred = channels.filter((c) => c.starred).sort(byName);
  const plain = channels.filter((c) => c.kind === "channel" && !c.starred).sort(byName);
  // Closed ones come back with a new message; the open one is always listed.
  const direct = channels
    .filter((c) => c.kind === "dm" && !c.starred && (!c.hidden || path === `${base}/${c.id}`))
    .sort((a, b) => (b.last_message_at ?? "").localeCompare(a.last_message_at ?? ""));
  const unreadThreads = threads.filter((t) => t.unread > 0).length;

  async function close(c: MyChannel) {
    const { error } = await callChat("set_chat_prefs", { p_channel: c.id, p_hidden: true });
    if (error) return void toast.error(error);
    await qc.invalidateQueries({ queryKey: chatKeys.mine(orgId) });
    if (path === `${base}/${c.id}`) go(base);
  }

  const row = (href: string, label: string, icon: React.ReactNode, o: { count?: number; strong?: boolean; bold?: boolean; muted?: boolean; onClose?: () => void } = {}) => {
    const active = path === href && !(href === `${base}/search` && search.has("in"));
    return (
      <div key={href} className="group/row relative">
        <ChatLink
          href={href}
          onClick={onNavigate}
          title={collapsed ? label : undefined}
          aria-label={collapsed ? label : undefined}
          aria-current={active ? "page" : undefined}
          className={cn(
            "relative flex items-center rounded-md py-1.5 text-[13.5px]",
            collapsed ? "justify-center" : "gap-2.5 px-2.5",
            active ? "tone-soft font-semibold" : "hover:bg-secondary/70 hover:text-foreground",
            !active && (o.bold ? "font-semibold text-foreground" : "font-medium text-muted-foreground"),
            o.muted && !active && "opacity-60",
          )}
        >
          <span className="flex w-5 shrink-0 justify-center">{icon}</span>
          {!collapsed && <span className="grow truncate">{label}</span>}
          {!!o.count &&
            (collapsed ? (
              <span className="absolute top-1 right-1.5 size-[7px] rounded-full bg-primary" />
            ) : (
              <UnreadBadge n={o.count} strong={o.strong} />
            ))}
        </ChatLink>
        {o.onClose && !collapsed && !o.count && (
          <button
            type="button"
            aria-label={`Close the conversation with ${label}`}
            title="Close"
            onClick={o.onClose}
            className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-muted-foreground opacity-0 group-hover/row:opacity-100 hover:text-foreground focus-visible:opacity-100"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>
    );
  };
  const channelRow = (c: MyChannel) => {
    const quiet = c.notify === "none";
    return row(`${base}/${c.id}`, titleOf(c), <ChannelIcon channel={c} />, {
      bold: c.unread > 0 && !quiet,
      count: quiet ? 0 : c.mentions || c.unread,
      strong: c.mentions > 0,
      muted: quiet,
      ...(c.kind === "dm" && !c.starred && { onClose: () => void close(c) }),
    });
  };
  const group = (title: string, rows: React.ReactNode, add?: { label: string; onClick: () => void }) => (
    <div role="group" aria-label={title} className="flex flex-col gap-px">
      {collapsed ? (
        <span className="mx-1.5 mb-2 border-t" />
      ) : (
        <div className="flex items-center justify-between pr-1 pb-0.5 pl-2.5">
          <span className="text-[11px] font-medium tracking-[0.1em] text-muted-foreground uppercase">{title}</span>
          {add && (
            <button type="button" aria-label={add.label} title={add.label} onClick={add.onClick} className="rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground">
              <Plus className="size-3.5" />
            </button>
          )}
        </div>
      )}
      {rows}
    </div>
  );

  return (
    <>
      <div className="flex flex-col gap-px">
        {row(`${base}/threads`, "Threads", <MessageSquareReply className="size-[17px]" />, { count: unreadThreads, strong: true, bold: unreadThreads > 0 })}
        {!!scheduled?.length && row(`${base}/scheduled`, "Scheduled", <Clock className="size-[17px]" />, { count: scheduled.length })}
        {row(`${base}/search`, "Search messages", <Search className="size-[17px]" />)}
        {canWrite(role) && row(`${base}/browse`, "Browse channels", <MessagesSquare className="size-[17px]" />)}
      </div>
      {starred.length > 0 && group("Starred", starred.map(channelRow))}
      {(plain.length > 0 || canWrite(role)) &&
        group(
          "Channels",
          plain.length || collapsed ? plain.map(channelRow) : (
            <button type="button" onClick={() => setMaking("channel")} className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-[13px] text-muted-foreground hover:bg-secondary/70 hover:text-foreground">
              <Hash className="size-4" /> Create a channel
            </button>
          ),
          canWrite(role) ? { label: "New channel", onClick: () => setMaking("channel") } : undefined,
        )}
      {group("Direct messages", direct.map(channelRow), canWrite(role) ? { label: "New direct message", onClick: () => setMaking("dm") } : undefined)}
      {making === "channel" && <NewChannel onClose={() => { setMaking(null); onNavigate?.(); }} />}
      {making === "dm" && <NewDirectMessage onClose={() => { setMaking(null); onNavigate?.(); }} />}
    </>
  );
}
