"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Pin, PinOff } from "lucide-react";
import { toast } from "sonner";
import { ChatLink, useChat } from "@/components/chat/chat-context";
import { AuthorFace, ICON_BUTTON } from "@/components/chat/parts";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { callChat, chatKeys, fetchPins } from "@/lib/chat/api";
import { whenOf } from "@/lib/chat/show";
import { decode } from "@/lib/chat/text";
import { cn } from "@/lib/utils";

/** What was pinned in a channel, behind a button that is there once something is. */
export function Pins({ channelId, canWrite }: { channelId: string; canWrite: boolean }) {
  const { base, nameOf, scheduled } = useChat();
  const [open, setOpen] = useState(false);
  const { data: pins = [] } = useQuery({ queryKey: chatKeys.pins(channelId), queryFn: () => fetchPins(channelId), enabled: scheduled !== null });
  if (pins.length === 0) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`${pins.length} pinned`} title="Pinned messages" className={cn(ICON_BUTTON, "w-auto gap-1 bg-accent px-2 text-xs font-semibold text-accent-foreground tabular-nums hover:bg-accent hover:text-accent-foreground")}>
          <Pin className="size-3.5" /> {pins.length}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96 max-w-[calc(100vw-1rem)] gap-0 p-0">
        <h2 className="border-b px-4 py-3 text-sm font-semibold">Pinned messages</h2>
        <ul className="max-h-96 divide-y overflow-y-auto">
          {pins.map((m) => (
            <li key={m.id} className="group/pin relative">
              <ChatLink
                href={`${base}/${channelId}?${m.thread_id ? `thread=${m.thread_id}&` : ""}m=${m.id}`}
                onClick={() => setOpen(false)}
                className="flex gap-3 py-3 pr-11 pl-4 hover:bg-muted"
              >
                <AuthorFace m={m} dot={false} className="mt-0.5 size-7 text-[11px]" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="truncate text-[13px] font-semibold">{m.sender ?? nameOf(m.author_id)}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{whenOf(m.created_at)}</span>
                  </span>
                  <span className="line-clamp-3 text-[13px] break-words text-secondary-foreground">
                    {decode(m.body, nameOf) || (m.files[0]?.seconds ? "Voice message" : m.files[0]?.name) || "A file"}
                  </span>
                </span>
              </ChatLink>
              {canWrite && (
                <button
                  type="button"
                  aria-label="Unpin"
                  title="Unpin"
                  onClick={async () => {
                    const { error } = await callChat("pin_chat_message", { p_message: m.id, p_on: false });
                    if (error) toast.error(error);
                  }}
                  className={cn(ICON_BUTTON, "absolute top-2.5 right-2.5")}
                >
                  <PinOff className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
