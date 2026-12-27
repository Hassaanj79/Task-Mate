import { useSyncExternalStore } from "react";
import type { QueryClient } from "@tanstack/react-query";
import { callChat, fetchMessagesById } from "@/lib/chat/api";
import { put } from "@/lib/chat/cache";
import type { ChatFile, NewPoll } from "@/lib/chat/types";
import { deliverNews } from "@/lib/push/ping";

// Messages on their way. They show at once, go out in order, and stay with a
// "Try again" when they couldn't be sent. The id is made here, so sending twice
// after a lost answer saves a message once.

export type Outgoing = {
  id: string;
  channelId: string;
  threadId: string | null;
  body: string;
  mentions: string[];
  all: boolean;
  files: ChatFile[];
  poll?: NewPoll;
  created_at: string;
  problem: string | null;
  /** The server said no, so trying again by itself is no use. */
  refused?: boolean;
};

let items: Outgoing[] = [];
const listeners = new Set<() => void>();
const queues = new Map<string, Promise<void>>();
const EMPTY: Outgoing[] = [];

function set(next: Outgoing[]) {
  items = next;
  listeners.forEach((l) => l());
}

export function useOutbox(): Outgoing[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => items,
    () => EMPTY,
  );
}

export function sendMessage(qc: QueryClient, m: Omit<Outgoing, "id" | "created_at" | "problem">) {
  const item = { ...m, id: crypto.randomUUID(), created_at: new Date().toISOString(), problem: null };
  set([...items, item]);
  queue(qc, item);
}

function queue(qc: QueryClient, item: Outgoing) {
  const before = queues.get(item.channelId) ?? Promise.resolve();
  queues.set(item.channelId, before.then(() => deliver(qc, item)));
}

async function deliver(qc: QueryClient, m: Outgoing) {
  let result: Awaited<ReturnType<typeof callChat<"send_chat_message">>>;
  try {
    result = await callChat("send_chat_message", {
      p_channel: m.channelId,
      p_id: m.id,
      p_body: m.body,
      p_thread: m.threadId,
      p_mentions: m.mentions,
      p_all: m.all,
      p_files: m.files,
      // Named only when there is one: databases before migration 0045 don't know it.
      ...(m.poll && { p_poll: m.poll }),
    });
  } catch {
    result = { data: null, error: "Not sent. Check your connection.", refused: false };
  }
  if (result.error !== null) {
    const { error: problem, refused } = result;
    return set(items.map((x) => (x.id === m.id ? { ...x, problem, refused } : x)));
  }
  deliverNews();
  const rows = await fetchMessagesById(m.threadId ? [m.id, m.threadId] : [m.id]).catch(() => []);
  put(qc, rows);
  if (rows.length === 0) void qc.invalidateQueries({ queryKey: ["chat", "messages", m.channelId] });
  set(items.filter((x) => x.id !== m.id));
}

export function retry(qc: QueryClient, id: string) {
  const item = items.find((x) => x.id === id && x.problem);
  if (!item) return;
  set(items.map((x) => (x.id === id ? { ...x, problem: null } : x)));
  queue(qc, item);
}
export const discard = (id: string) => set(items.filter((x) => x.id !== id));

/** Once the connection is back. */
export const retryAll = (qc: QueryClient) =>
  items.filter((x) => x.problem && !x.refused).forEach((x) => retry(qc, x.id));
