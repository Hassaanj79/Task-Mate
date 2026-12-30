"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useChat } from "@/components/chat/chat-context";
import { Composer } from "@/components/chat/composer";
import { Files } from "@/components/chat/files";
import { MessageItem, type MessageActions } from "@/components/chat/message";
import { MessageText } from "@/components/chat/message-text";
import { TaskFromMessage } from "@/components/chat/task-from-message";
import { ConfirmDelete } from "@/components/crm/confirm";
import { Skeleton } from "@/components/ui/skeleton";
import { deliverNews } from "@/lib/push/ping";
import { callChat, chatKeys, fetchMessage, removeChatFiles } from "@/lib/chat/api";
import { backToLatest, loadAround, loadLatest, loadMore, put, type Stretch } from "@/lib/chat/cache";
import { discard, retry, useOutbox } from "@/lib/chat/outbox";
import { dayOf } from "@/lib/chat/show";
import type { Message } from "@/lib/chat/types";
import { canWrite as canMakeTasks } from "@/lib/rbac";
import { useRole } from "@/components/app/shell-context";
import { cn } from "@/lib/utils";

/** Close enough to the end to be reading along. */
const NEAR = 80;
const SAME_TIME = 5 * 60_000;

/** The messages of a channel or a thread, and the box to write one. */
export function Conversation({
  channelId,
  threadId = null,
  lastRead,
  newest,
  target,
  canWrite,
  manages,
  taggable,
  placeholder,
  typing,
  onTyping,
  onReply,
  intro,
  footer,
}: {
  channelId: string;
  threadId?: string | null;
  /** The last message read; undefined for someone who isn't in the channel. */
  lastRead: number | undefined;
  /** The last message there is, on arrival. */
  newest?: number;
  /** A message to show, from a link. */
  target: string | null;
  canWrite: boolean;
  /** Looks after the channel, and may delete what others wrote. */
  manages: boolean;
  taggable: string[];
  placeholder: string;
  typing: string[];
  onTyping?: () => void;
  onReply?: (m: Message) => void;
  intro?: React.ReactNode;
  /** Instead of the text box. */
  footer?: React.ReactNode;
}) {
  const { me, refresh, scheduled } = useChat();
  const more = scheduled !== null;
  const role = useRole("tasks");
  const qc = useQueryClient();
  const place = useMemo(() => ({ channelId, threadId }), [channelId, threadId]);
  const query = useQuery({
    queryKey: chatKeys.messages(channelId, threadId),
    queryFn: () => loadLatest(qc, place),
    staleTime: 0,
  });
  const outbox = useOutbox().filter((o) => o.channelId === channelId && o.threadId === threadId);

  const area = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const [away, setAway] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Message | null>(null);
  const [taskOf, setTaskOf] = useState<Message | null>(null);
  const [marked, setMarked] = useState<string | null>(null);
  // Where the line "New" goes: what was unread on arrival. What comes in after
  // that is seen coming in.
  const [unread, setUnread] = useState(threadId || lastRead === undefined ? null : { after: lastRead, to: newest ?? 0 });
  /** Set by "Mark as unread", until the person leaves. */
  const keepUnread = useRef(false);

  const data = query.data;
  const rows = useMemo(
    () => (data?.rows ?? []).filter((m) => !m.deleted_at || m.reply_count > 0 || m.id === threadId),
    [data, threadId],
  );
  const lastSeq = data && !data.newer ? (data.rows.at(-1)?.seq ?? 0) : 0;

  // -- Where a link points -----------------------------------------------------
  const goneTo = useRef<string | null>(null);
  const loaded = !!data;
  useEffect(() => {
    if (!target || !loaded || goneTo.current === target) return;
    goneTo.current = target;
    let timer: ReturnType<typeof setTimeout>;
    void (async () => {
      const m = await fetchMessage(target).catch(() => null);
      if (!m || m.deleted_at) return void toast("That message isn't there anymore.");
      if (m.thread_id !== threadId && m.id !== threadId) return;
      atEnd.current = false;
      await loadAround(qc, place, m.seq);
      setMarked(m.id);
      // Once it's drawn.
      setTimeout(() => scroller.current?.querySelector(`[data-message="${m.id}"]`)?.scrollIntoView({ block: "center" }), 60);
      timer = setTimeout(() => setMarked(null), 3_000);
    })();
    return () => clearTimeout(timer);
  }, [target, loaded, threadId, qc, place]);

  // -- Scrolling ---------------------------------------------------------------
  // The list is upside down for the browser (column-reverse), so it starts and
  // stays at the end, and older messages don't push what's being read. Only what
  // comes in at the end while someone reads further up has to be made up for.
  const end = `${rows.at(-1)?.id}:${outbox.at(-1)?.id}`;
  const before = useRef({ end, height: 0 });
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (before.current.height && before.current.end !== end && !atEnd.current)
      el.scrollTop -= el.scrollHeight - before.current.height;
    before.current = { end, height: el.scrollHeight };
  });

  const loading = useRef(false);
  const fill = useCallback(() => {
    const el = scroller.current;
    const s = qc.getQueryData<Stretch>(chatKeys.messages(channelId, threadId));
    if (!el || !s || loading.current) return;
    const fromEnd = -el.scrollTop;
    const way = s.older && el.scrollHeight - el.clientHeight - fromEnd < 600 ? "older" : s.newer && fromEnd < 300 ? "newer" : null;
    if (!way) return;
    loading.current = true;
    loadMore(qc, place, way)
      .catch(() => {})
      .finally(() => (loading.current = false));
  }, [qc, channelId, threadId, place]);
  useEffect(fill, [fill, rows.length]);

  function onScroll() {
    const el = scroller.current;
    if (!el) return;
    atEnd.current = -el.scrollTop < NEAR;
    setAway(-el.scrollTop > 600);
    if (atEnd.current) read();
    fill();
  }
  async function toEnd() {
    if (data?.newer) await backToLatest(qc, place).catch(() => {});
    atEnd.current = true;
    scroller.current?.scrollTo({ top: 0 });
    setAway(false);
  }

  // -- Reading -----------------------------------------------------------------
  const readUpTo = useRef(lastRead ?? 0);
  const read = useCallback(() => {
    if (lastRead === undefined || !lastSeq || lastSeq <= readUpTo.current || keepUnread.current) return;
    if (!atEnd.current || document.hidden || !document.hasFocus()) return;
    readUpTo.current = lastSeq;
    void callChat("read_chat", { p_channel: channelId, p_seq: lastSeq, p_thread: threadId })
      .then(refresh)
      .catch(() => (readUpTo.current = 0));
  }, [lastRead, lastSeq, channelId, threadId, refresh]);
  useEffect(() => {
    read();
    window.addEventListener("focus", read);
    document.addEventListener("visibilitychange", read);
    return () => {
      window.removeEventListener("focus", read);
      document.removeEventListener("visibilitychange", read);
    };
  }, [read]);

  // -- What can be done with a message -------------------------------------------
  const onReact = useCallback(
    async (m: Message, emoji: string) => {
      const on = !m.reactions.some((r) => r.user_id === me && r.emoji === emoji);
      const reactions = on
        ? [...m.reactions, { user_id: me, emoji }]
        : m.reactions.filter((r) => r.user_id !== me || r.emoji !== emoji);
      put(qc, [{ ...m, reactions }]);
      const res = await callChat("react_to_chat_message", { p_message: m.id, p_emoji: emoji, p_on: on });
      if (!res.error) return on ? deliverNews() : undefined;
      toast.error(res.error);
      put(qc, [m]);
    },
    [me, qc],
  );
  const makesTasks = canMakeTasks(role);
  const isMember = lastRead !== undefined;
  const actions = useMemo<MessageActions>(
    () => ({
      onReply: onReply ?? null,
      onReact,
      onDelete: setDeleting,
      onTask: makesTasks ? setTaskOf : null,
      onUnread:
        isMember && !threadId
          ? async (m) => {
              keepUnread.current = true;
              setUnread({ after: m.seq - 1, to: Infinity });
              const { error } = await callChat("read_chat", { p_channel: channelId, p_seq: m.seq - 1, p_back: true });
              if (error) toast.error(error);
              refresh();
            }
          : null,
      onEdit: setEditing,
      onPin: more
        ? async (m) => {
            const { error } = await callChat("pin_chat_message", { p_message: m.id, p_on: !m.pinned_at });
            if (error) toast.error(error);
          }
        : null,
    }),
    [more, onReply, onReact, makesTasks, isMember, threadId, channelId, refresh, setDeleting, setTaskOf, setEditing, setUnread],
  );
  async function remove(m: Message) {
    setDeleting(null);
    const res = await callChat("delete_chat_message", { p_message: m.id });
    if (res.error !== null) return void toast.error(res.error);
    put(qc, [{ ...m, body: "", files: [], reactions: [], deleted_at: new Date().toISOString() }]);
    void removeChatFiles(res.data);
  }

  const firstNew = unread && rows.find((m) => m.seq > unread.after && m.seq <= unread.to && m.author_id !== me && m.kind === "text" && m.id !== threadId);

  return (
    <div ref={area} className="flex min-h-0 flex-1 flex-col">
      <div className="relative min-h-0 flex-1">
        <div
          ref={scroller}
          onScroll={onScroll}
          role="log"
          aria-label={threadId ? "Thread" : "Messages"}
          tabIndex={0}
          className="flex h-full flex-col-reverse overflow-y-auto overscroll-contain outline-none [overflow-anchor:none]"
        >
          <div className="pt-4 pb-3">
            {data && !data.older && intro}
            {data?.older && <Loader2 aria-label="Loading older messages" className="mx-auto my-3 size-4 animate-spin text-muted-foreground" />}
            {query.isPending && <Waiting />}
            {query.isError && !data && (
              <p className="p-6 text-center text-sm text-muted-foreground">
                Couldn&apos;t load the messages.{" "}
                <button type="button" onClick={() => query.refetch()} className="font-medium text-primary">Try again</button>
              </p>
            )}
            {rows.map((m, i) => {
              const last = rows[i - 1];
              const day = !last || dayOf(last.created_at) !== dayOf(m.created_at);
              const isNew = m === firstNew;
              return (
                <div key={m.id}>
                  {day && !threadId && <Divider>{dayOf(m.created_at)}</Divider>}
                  {isNew && <Divider strong>New</Divider>}
                  <MessageItem
                    m={m}
                    first={
                      day || isNew || last.kind !== "text" || last.author_id !== m.author_id || last.sender !== m.sender || last.id === threadId ||
                      Date.parse(m.created_at) - Date.parse(last.created_at) > SAME_TIME
                    }
                    marked={marked === m.id}
                    editing={editing === m.id}
                    canWrite={canWrite}
                    canDelete={manages}
                    taggable={taggable}
                    actions={actions}
                  />
                  {m.id === threadId && (
                    <Divider>{m.reply_count ? `${m.reply_count} ${m.reply_count === 1 ? "reply" : "replies"}` : "No replies yet"}</Divider>
                  )}
                </div>
              );
            })}
            {/* One that has arrived is above already. */}
            {outbox
              .filter((o) => !data?.rows.some((m) => m.id === o.id))
              .map((o) => (
                <div key={o.id} className="mt-1.5 flex justify-end px-3 md:px-5">
                  <div className="flex max-w-[min(38rem,88%)] min-w-0 flex-col items-end">
                    <div className={cn("max-w-full space-y-1.5 rounded-2xl rounded-tr-md border border-brand/20 bg-accent px-3.5 py-2 [&_.tm-mention]:bg-card", !o.problem && "opacity-60")}>
                      {o.body && <MessageText body={o.body} />}
                      {o.poll && <p className="text-[13px] text-secondary-foreground">{o.poll.options.join(", ")}</p>}
                      {o.files.length > 0 && <Files files={o.files} />}
                    </div>
                    {o.problem && (
                      <p role="alert" className="mt-1 flex flex-wrap justify-end gap-x-3 text-xs text-destructive">
                        {o.problem}
                        <button type="button" className="font-semibold underline" onClick={() => retry(qc, o.id)}>Try again</button>
                        <button type="button" className="font-semibold underline" onClick={() => { discard(o.id); void removeChatFiles(o.files.map((f) => f.path)); }}>
                          Delete
                        </button>
                      </p>
                    )}
                  </div>
                </div>
              ))}
          </div>
        </div>
        {(away || data?.newer) && (
          <button
            type="button"
            onClick={toEnd}
            className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full border bg-card px-3 py-1.5 text-xs font-semibold shadow-md hover:bg-muted"
          >
            <ArrowDown className="size-3.5" /> Latest messages
          </button>
        )}
      </div>

      {footer ?? (
        <>
          <Composer
            channelId={channelId}
            threadId={threadId}
            placeholder={placeholder}
            taggable={taggable}
            onTyping={onTyping}
            onSent={() => {
              keepUnread.current = false;
              void toEnd();
            }}
            onEditLast={() => {
              const own = rows.findLast((m) => m.author_id === me && m.kind === "text" && !m.deleted_at);
              if (own) setEditing(own.id);
            }}
            dropRef={area}
          />
          <Typing people={typing} />
        </>
      )}

      {deleting && (
        <ConfirmDelete
          title="Delete this message?"
          text="Its text and files will be gone for everyone. This can't be undone."
          onConfirm={() => remove(deleting)}
          onClose={() => setDeleting(null)}
        />
      )}
      {taskOf && <TaskFromMessage message={taskOf} canReply={canWrite} onClose={() => setTaskOf(null)} />}
    </div>
  );
}

const Divider = ({ strong = false, children }: { strong?: boolean; children: React.ReactNode }) => (
  <div role="separator" className={cn("flex items-center gap-3 px-3 pt-4 pb-1 text-xs font-medium md:px-5", strong ? "text-accent-foreground" : "text-secondary-foreground")}>
    <span className={cn("h-px flex-1", strong ? "bg-primary/50" : "bg-border")} />
    <span className={cn("rounded-full px-2.5 py-0.5", strong ? "bg-primary-solid font-semibold text-white" : "border bg-card")}>{children}</span>
    <span className={cn("h-px flex-1", strong ? "bg-primary/50" : "bg-border")} />
  </div>
);

export const Waiting = () => (
  <div role="status" aria-label="Loading" className="space-y-5 px-3 py-2 md:px-5">
    {["w-2/3", "w-1/2", "w-3/5", "w-2/5", "w-3/4", "w-1/3"].map((w, i) => (
      <div key={i} className="flex gap-3">
        <Skeleton className="size-8 shrink-0 rounded-[28%]" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-3 w-28" />
          <Skeleton className={cn("h-3.5", w)} />
        </div>
      </div>
    ))}
  </div>
);

function Typing({ people }: { people: string[] }) {
  const { nameOf } = useChat();
  const names = people.map((id) => nameOf(id).split(" ")[0]);
  return (
    <p aria-live="polite" className="flex h-5 shrink-0 items-center gap-1.5 truncate px-4 text-[11px] text-muted-foreground md:px-6">
      {names.length > 0 && (
        <span aria-hidden className="flex gap-0.5">
          {[0, 150, 300].map((d) => <span key={d} className="size-1 animate-bounce rounded-full bg-brand motion-reduce:animate-none" style={{ animationDelay: `${d}ms` }} />)}
        </span>
      )}
      {names.length === 1 && `${names[0]} is typing…`}
      {names.length === 2 && `${names[0]} and ${names[1]} are typing…`}
      {names.length > 2 && "Several people are typing…"}
    </p>
  );
}
