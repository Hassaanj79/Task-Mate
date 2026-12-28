"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useShell } from "@/components/app/shell-context";
import { chatKeys, fetchChatPeople, fetchMessage, fetchMyChat, fetchScheduled, fetchThreads, type Person } from "@/lib/chat/api";
import { listen } from "@/lib/chat/live";
import { retryAll } from "@/lib/chat/outbox";
import { decode } from "@/lib/chat/text";
import type { MyChannel, MyThread, Scheduled } from "@/lib/chat/types";
import { displayName } from "@/lib/format";
import { showHere } from "@/lib/push/device";
import { chatNews, type PushKind } from "@/lib/push/news";

type ChatValue = {
  me: string;
  orgId: string;
  /** The address of chat in this workspace. */
  base: string;
  /** Before migration 0044, false. */
  setUp: boolean;
  loading: boolean;
  problem: boolean;
  channels: MyChannel[];
  threads: MyThread[];
  /** One's own messages for later. null before migration 0045, with what else it brings. */
  scheduled: Scheduled[] | null;
  people: Person[];
  online: Set<string>;
  nameOf: (id: string | null) => string;
  /** A channel's name, or the names of the others in a direct message. */
  titleOf: (c: Pick<MyChannel, "kind" | "name" | "people">) => string;
  /** Goes to a place in chat; within chat that's immediate. */
  go: (href: string, replace?: boolean) => void;
  refresh: () => void;
};

const Ctx = createContext<ChatValue | null>(null);
export function useChat() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useChat must be used within ChatProvider");
  return v;
}

/** What chat needs everywhere in the app: what's unread, who is online, and news. */
export function ChatProvider({ children }: { children: React.ReactNode }) {
  const { activeOrg, activeSlug, currentUserId: me, profile } = useShell();
  const orgId = activeOrg.id;
  const base = `/${activeSlug}/chat`;
  const qc = useQueryClient();
  const router = useRouter();
  const [joined, setJoined] = useState(false);
  const [onlineIds, setOnline] = useState<string[]>([]);

  const mine = useQuery({
    queryKey: chatKeys.mine(orgId),
    queryFn: () => fetchMyChat(orgId),
    // In case an announcement got lost.
    refetchInterval: (q) => (q.state.data === null ? false : joined ? 120_000 : 15_000),
    refetchOnWindowFocus: true,
  });
  const setUp = mine.data !== null;
  const on = !!mine.data;
  const threads = useQuery({ queryKey: chatKeys.threads(orgId), queryFn: () => fetchThreads(orgId), enabled: on });
  const people = useQuery({
    queryKey: chatKeys.people(orgId),
    queryFn: () => fetchChatPeople(orgId),
    enabled: on,
    staleTime: 300_000,
  });

  const later = useQuery({
    queryKey: chatKeys.scheduled(orgId),
    queryFn: () => fetchScheduled(orgId),
    enabled: on,
    // They leave the list by themselves when their time comes.
    refetchInterval: (q) => (q.state.data?.length ? 60_000 : false),
  });
  const scheduled = later.data ?? null;

  const refresh = useCallback(() => {
    void qc.invalidateQueries({ queryKey: chatKeys.mine(orgId) });
    void qc.invalidateQueries({ queryKey: chatKeys.threads(orgId) });
  }, [qc, orgId]);

  const go = useCallback(
    (href: string, replace = false) => {
      // The chat page finds its place in the address by itself, so there's
      // nothing to ask the server for.
      const path = window.location.pathname;
      if (path !== base && !path.startsWith(`${base}/`)) return replace ? router.replace(href) : router.push(href);
      if (href === path + window.location.search) return;
      window.history[replace ? "replaceState" : "pushState"](null, "", href);
    },
    [base, router],
  );

  const names = useMemo(() => new Map(people.data?.map((p) => [p.id, displayName(p)])), [people.data]);
  const known = !!people.data;
  const nameOf = useCallback(
    (id: string | null) => (id && names.get(id)) || (known ? "Former member" : "…"),
    [names, known],
  );
  const titleOf = useCallback<ChatValue["titleOf"]>(
    (c) => {
      if (c.kind === "channel") return c.name;
      const others = (c.people ?? []).filter((id) => id !== me);
      return others.length ? others.map(nameOf).join(", ") : `${nameOf(me)} (you)`;
    },
    [me, nameOf],
  );

  // What a message needs to be announced, without connecting again when it changes.
  const latest = useRef({ channels: mine.data, nameOf, titleOf, off: profile?.push_off });
  useEffect(() => {
    latest.current = { channels: mine.data, nameOf, titleOf, off: profile?.push_off };
  });

  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 200);
    };

    // Mentions are in the bell and the inbox as well.
    const bell = () => void qc.invalidateQueries({ queryKey: ["notifications", orgId] });

    async function announce(p: Record<string, unknown>) {
      const channelId = String(p.channel);
      const threadId = typeof p.thread === "string" ? p.thread : null;
      // Not for what's on screen already.
      const here = new URL(window.location.href);
      if (
        document.hasFocus() &&
        here.pathname === `${base}/${channelId}` &&
        (!threadId || here.searchParams.get("thread") === threadId)
      )
        return;
      const m = await fetchMessage(String(p.id)).catch(() => null);
      const { channels, nameOf, titleOf, off } = latest.current;
      const channel = channels?.find((c) => c.id === channelId);
      // Of another workspace, or a conversation that started this moment.
      if (!m || m.deleted_at || (channels && !channel && p.why !== "dm")) return;
      const from = m.sender ?? nameOf(m.author_id);
      const title = !channel || channel.kind === "dm" ? from : `${from} in #${titleOf(channel)}`;
      const said = decode(m.body, nameOf).slice(0, 160);
      const text = m.poll ? `Poll: ${said}` : said || (m.files[0]?.seconds ? "Sent a voice message" : "Sent a file");
      const href = `${base}/${channelId}${threadId ? `?thread=${threadId}` : ""}`;
      toast(title, { id: m.id, description: text, action: { label: "Open", onClick: () => go(href) } });
      const why = String(p.why);
      const kind: PushKind = why === "mention" ? "mentions" : "messages";
      if (off?.includes(kind)) return;
      const at = { id: channelId, name: channel ? titleOf(channel) : "", kind: channel?.kind ?? "dm" };
      showHere(chatNews(base.slice(1, -"/chat".length), { actor: from, why, body: text, chat: { id: m.id, thread_id: threadId, channel: at } }), go);
    }

    const live = listen(`chat-user:${me}`, {
      on: {
        message: (p) => {
          soon();
          if (p.why === "mention") bell();
          if (p.why) void announce(p);
        },
        channels: (p) => {
          soon();
          void qc.invalidateQueries({ queryKey: chatKeys.browse(orgId) });
          void qc.invalidateQueries({ queryKey: chatKeys.channel(String(p.channel)) });
          void qc.invalidateQueries({ queryKey: chatKeys.members(String(p.channel)) });
        },
        scheduled: () => void qc.invalidateQueries({ queryKey: chatKeys.scheduled(orgId) }),
        read: () => {
          soon();
          bell();
        },
      },
      onState: (is) => {
        setJoined(is);
        if (is) soon();
      },
    });
    const here = listen(`chat-org:${orgId}`, { presence: { me, onChange: setOnline } });
    const back = () => retryAll(qc);
    window.addEventListener("online", back);
    return () => {
      clearTimeout(timer);
      live.stop();
      here.stop();
      window.removeEventListener("online", back);
    };
  }, [on, me, orgId, base, qc, refresh, go]);

  const value = useMemo<ChatValue>(
    () => ({
      me,
      orgId,
      base,
      setUp,
      loading: mine.isPending,
      problem: mine.isError,
      channels: mine.data ?? [],
      threads: threads.data ?? [],
      scheduled,
      people: people.data ?? [],
      online: new Set([...onlineIds, me]),
      nameOf,
      titleOf,
      go,
      refresh,
    }),
    [me, orgId, base, setUp, mine.isPending, mine.isError, mine.data, threads.data, scheduled, people.data, onlineIds, nameOf, titleOf, go, refresh],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** What needs an answer: direct messages, mentions and replies. */
export function useChatCount() {
  const { channels, threads } = useChat();
  const count =
    channels.reduce((n, c) => n + (c.notify === "none" ? 0 : c.mentions), 0) + threads.filter((t) => t.unread > 0).length;
  return Math.min(count, 99);
}

/** A link within chat, which opens without a trip to the server. */
export function ChatLink({ href, onClick, ...props }: React.ComponentProps<typeof Link> & { href: string }) {
  const { go } = useChat();
  return (
    <Link
      {...props}
      href={href}
      prefetch={false}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        go(href);
      }}
    />
  );
}
