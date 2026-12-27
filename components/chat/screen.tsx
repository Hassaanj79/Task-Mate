"use client";

import { usePathname } from "next/navigation";
import { ChannelView } from "@/components/chat/channel-view";
import { useChat } from "@/components/chat/chat-context";
import { Waiting } from "@/components/chat/conversation";
import { Browse, ChatHome, ScheduledMessages, SearchMessages, Threads } from "@/components/chat/places";
import { NotReady } from "@/components/crm/not-ready";

/** All of chat. It follows the address itself, so moving around needs no server. */
export function ChatScreen() {
  const { setUp, loading, base } = useChat();
  const path = usePathname();
  if (!setUp) return <div className="p-3 md:p-5"><NotReady what="Team chat" migration="0044" /></div>;
  if (loading) return <Waiting />;
  const place = path.slice(base.length + 1).split("/")[0];
  if (!place) return <ChatHome />;
  if (place === "browse") return <Browse />;
  if (place === "threads") return <Threads />;
  if (place === "scheduled") return <ScheduledMessages />;
  if (place === "search") return <SearchMessages />;
  return <ChannelView key={place} id={place} />;
}
