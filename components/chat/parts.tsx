"use client";

import { ChevronLeft, Hash, Lock, Zap } from "lucide-react";
import { ChatLink, useChat } from "@/components/chat/chat-context";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import type { Message, MyChannel } from "@/lib/chat/types";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Someone's picture, with a dot when they have the app open. */
export function Face({ id, className, dot = true }: { id: string | null; className?: string; dot?: boolean }) {
  const { people, online, nameOf } = useChat();
  const person = people.find((p) => p.id === id);
  return (
    <span className={cn("relative inline-flex size-5 shrink-0 text-[9px]", className)}>
      <Avatar className="size-full rounded-[28%] after:rounded-[28%]">
        <AvatarImage src={person?.avatar_url ?? undefined} className="rounded-[28%]" />
        <AvatarFallback person={id} className="rounded-[28%] text-[length:inherit] font-semibold">
          {initials(person ? nameOf(person.id) : "?")}
        </AvatarFallback>
      </Avatar>
      {dot && id && online.has(id) && (
        <span
          role="img"
          aria-label="Online"
          className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-card bg-success"
        />
      )}
    </span>
  );
}

/** Who wrote a message, or a sign that it came by itself. */
export function AuthorFace({ m, className, dot }: { m: Pick<Message, "author_id" | "sender">; className?: string; dot?: boolean }) {
  if (!m.sender) return <Face id={m.author_id} className={className} dot={dot} />;
  return (
    <span className={cn("inline-flex size-5 shrink-0 items-center justify-center rounded-[28%] bg-accent text-accent-foreground", className)}>
      <Zap aria-hidden className="size-1/2" />
    </span>
  );
}

/** # for a channel, a lock for a private one, a face or a number for direct messages. */
export function ChannelIcon({ channel, className }: { channel: Pick<MyChannel, "kind" | "is_private" | "people">; className?: string }) {
  const { me } = useChat();
  if (channel.kind === "dm") {
    const others = (channel.people ?? []).filter((id) => id !== me);
    if (others.length > 1)
      return (
        <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-[28%] bg-secondary text-[10px] font-semibold text-secondary-foreground", className)}>
          {others.length}
        </span>
      );
    return <Face id={others[0] ?? me} className={className} />;
  }
  const Icon = channel.is_private ? Lock : Hash;
  return <Icon aria-label={channel.is_private ? "Private channel" : undefined} className={cn("size-4 shrink-0", className)} />;
}

export const ICON_BUTTON =
  "inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-40";

export const count = (n: number) => (n > 99 ? "99+" : String(n));

export function UnreadBadge({ n, strong = true }: { n: number; strong?: boolean }) {
  if (!n) return null;
  return (
    <span
      className={cn(
        "rounded-full px-1.5 text-[11px] leading-[18px] font-semibold tabular-nums",
        strong ? "bg-primary-solid text-white" : "bg-secondary text-secondary-foreground",
      )}
    >
      {count(n)}
    </span>
  );
}

export const Centered = ({ children }: { children: React.ReactNode }) => (
  <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-sm text-muted-foreground">{children}</div>
);

/** Back to the list, on a phone. */
export const Back = ({ href }: { href: string }) => (
  <ChatLink href={href} aria-label="All conversations" className="-ml-1 rounded-md p-1 text-muted-foreground md:hidden">
    <ChevronLeft className="size-5" />
  </ChatLink>
);

/** Where this browser keeps which conversation was open last. */
export const lastChannelKey = (orgId: string) => `chat-last:${orgId}`;
