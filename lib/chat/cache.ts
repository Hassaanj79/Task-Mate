import type { QueryClient } from "@tanstack/react-query";
import { chatKeys, fetchMessages, fetchMessagesById } from "@/lib/chat/api";
import type { Message } from "@/lib/chat/types";

// The messages this browser has of a channel or thread: one unbroken stretch.

export type Stretch = {
  rows: Message[];
  /** There is more before, or after, what's here. */
  older: boolean;
  newer: boolean;
};
const PAGE = 50;
const THREAD = 1000;

type Place = { channelId: string; threadId: string | null };
const keyOf = (p: Place) => chatKeys.messages(p.channelId, p.threadId);

/** The latest messages, keeping older ones already here when nothing is missing in between. */
export async function loadLatest(qc: QueryClient, p: Place): Promise<Stretch> {
  const limit = p.threadId ? THREAD : PAGE;
  const rows = await fetchMessages(p.channelId, p.threadId, { limit });
  const old = qc.getQueryData<Stretch>(keyOf(p));
  // Someone is reading further back.
  if (old?.newer) return old;
  const full = rows.length === limit;
  if (full && old && old.rows.length && old.rows.at(-1)!.seq >= rows[0].seq)
    return { rows: [...old.rows.filter((m) => m.seq < rows[0].seq), ...rows], older: old.older, newer: false };
  return { rows, older: full, newer: false };
}

export async function loadMore(qc: QueryClient, p: Place, way: "older" | "newer") {
  const now = qc.getQueryData<Stretch>(keyOf(p));
  if (!now?.[way] || now.rows.length === 0) return;
  const edge = way === "older" ? { before: now.rows[0].seq } : { after: now.rows.at(-1)!.seq };
  const more = await fetchMessages(p.channelId, p.threadId, { ...edge, limit: PAGE });
  qc.setQueryData<Stretch>(keyOf(p), (s) => {
    if (!s) return s;
    const known = new Set(s.rows.map((m) => m.id));
    const fresh = more.filter((m) => !known.has(m.id));
    const rows = way === "older" ? [...fresh, ...s.rows] : [...s.rows, ...fresh];
    return { ...s, rows, [way]: more.length === PAGE };
  });
}

/** The messages around one, to show it where it was said. */
export async function loadAround(qc: QueryClient, p: Place, seq: number) {
  const has = qc.getQueryData<Stretch>(keyOf(p))?.rows;
  if (has?.length && has[0].seq <= seq && has.at(-1)!.seq >= seq) return;
  const [before, after] = await Promise.all([
    fetchMessages(p.channelId, p.threadId, { before: seq + 1, limit: 30 }),
    fetchMessages(p.channelId, p.threadId, { after: seq, limit: 30 }),
  ]);
  await qc.cancelQueries({ queryKey: keyOf(p) });
  qc.setQueryData<Stretch>(keyOf(p), {
    rows: [...before, ...after],
    older: before.length === 30,
    newer: after.length === 30,
  });
}

export async function backToLatest(qc: QueryClient, p: Place) {
  const rows = await fetchMessages(p.channelId, p.threadId, { limit: PAGE });
  qc.setQueryData<Stretch>(keyOf(p), { rows, older: rows.length === PAGE, newer: false });
}

/** Puts messages where they belong: the channel, or the thread if that's been opened. */
export function put(qc: QueryClient, messages: Message[]) {
  for (const m of messages) {
    const places = m.thread_id ? [m.thread_id] : [null, m.id];
    for (const threadId of places)
      qc.setQueryData<Stretch>(chatKeys.messages(m.channel_id, threadId), (s) => {
        if (!s) return s;
        const at = s.rows.findIndex((x) => x.id === m.id);
        if (at >= 0) return { ...s, rows: s.rows.with(at, m) };
        if (s.newer || (s.older && s.rows.length && m.seq < s.rows[0].seq)) return s;
        const next = s.rows.findIndex((x) => x.seq > m.seq);
        return { ...s, rows: next < 0 ? [...s.rows, m] : s.rows.toSpliced(next, 0, m) };
      });
  }
}

/** Reads again what was announced; a burst of announcements makes one request. */
export function reader(qc: QueryClient) {
  let ids = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (...changed: (string | null | undefined)[]) => {
    changed.forEach((id) => id && ids.add(id));
    timer ??= setTimeout(() => {
      timer = undefined;
      const now = [...ids];
      ids = new Set();
      // Missed ones come with the next refresh.
      fetchMessagesById(now).then((rows) => put(qc, rows), () => {});
    }, 40);
  };
}
