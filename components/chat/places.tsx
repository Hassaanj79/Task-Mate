"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Hash, Lock, MessagesSquare, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { useRole } from "@/components/app/shell-context";
import { ChatLink, useChat } from "@/components/chat/chat-context";
import { ChatNav } from "@/components/chat/chat-nav";
import { Waiting } from "@/components/chat/conversation";
import { NewChannel, NewDirectMessage } from "@/components/chat/new-dialogs";
import { ScheduledList } from "@/components/chat/scheduled";
import { AuthorFace, Back, Centered, lastChannelKey, UnreadBadge } from "@/components/chat/parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { callChat, chatKeys, fetchChannels, fetchMessagesById } from "@/lib/chat/api";
import { whenOf } from "@/lib/chat/show";
import { decode } from "@/lib/chat/text";
import { canWrite } from "@/lib/rbac";

/** On a computer, the conversation that was open last. On a phone, the list. */
export function ChatHome() {
  const { channels, orgId, base, go } = useChat();
  const role = useRole("chat");
  const [making, setMaking] = useState<"channel" | "dm" | null>(null);
  const open = channels.filter((c) => !c.hidden && !c.archived_at);
  const last = typeof window === "undefined" ? null : localStorage.getItem(lastChannelKey(orgId));
  const first = (open.find((c) => c.id === last) ?? open[0])?.id;
  useEffect(() => {
    if (!first) return;
    const wide = window.matchMedia("(min-width: 768px)");
    const show = () => wide.matches && go(`${base}/${first}`, true);
    show();
    wide.addEventListener("change", show);
    return () => wide.removeEventListener("change", show);
  }, [first, base, go]);

  return (
    <>
      <nav aria-label="Conversations" className="flex-1 space-y-4 overflow-y-auto p-3 md:hidden">
        <ChatNav />
      </nav>
      {!first && (
        <div className="flex flex-1 max-md:hidden">
          <Centered>
            <span className="flex size-14 items-center justify-center rounded-2xl tone-fill"><MessagesSquare className="size-7" /></span>
            <p className="text-xl font-semibold text-foreground">Talk with your team</p>
            <p className="max-w-sm">
              Channels are for a subject, a team or a project. Direct messages are between the people in them.
            </p>
            <div className="flex gap-2">
              {canWrite(role) && <Button onClick={() => setMaking("channel")}>Create a channel</Button>}
              {canWrite(role) && <Button variant="outline" onClick={() => setMaking("dm")}>Write to someone</Button>}
            </div>
          </Centered>
        </div>
      )}
      {making === "channel" && <NewChannel onClose={() => setMaking(null)} />}
      {making === "dm" && <NewDirectMessage onClose={() => setMaking(null)} />}
    </>
  );
}

function Page({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  const { base } = useChat();
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-14 shrink-0 items-center gap-2 tone-wash border-b px-3 md:px-5">
        <Back href={base} />
        <h1 className="text-lg font-semibold tracking-[-0.02em]">{title}</h1>
        {action && <div className="ml-auto">{action}</div>}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl space-y-4 p-3 md:p-5">{children}</div>
      </div>
    </div>
  );
}

/** Names of the channels someone can find but isn't in, too. */
function useFindable() {
  const { orgId } = useChat();
  return useQuery({ queryKey: chatKeys.browse(orgId), queryFn: () => fetchChannels(orgId) });
}

export function Browse() {
  const { channels, orgId, base, go } = useChat();
  const role = useRole("chat");
  const qc = useQueryClient();
  const { data: all, isPending, isError, refetch } = useFindable();
  const [q, setQ] = useState("");
  const [archived, setArchived] = useState(false);
  const [making, setMaking] = useState(false);
  const wanted = q.trim().toLowerCase();
  const matching = (all ?? []).filter((c) => `${c.name} ${c.topic}`.toLowerCase().includes(wanted));
  const shown = matching.filter((c) => !!c.archived_at === archived);
  const others = matching.length - shown.length;

  async function join(id: string) {
    const { error } = await callChat("join_chat_channel", { p_channel: id });
    if (error) return void toast.error(error);
    await qc.invalidateQueries({ queryKey: chatKeys.mine(orgId) });
    go(`${base}/${id}`);
  }

  return (
    <Page
      title={archived ? "Archived channels" : "Channels"}
      action={canWrite(role) && <Button size="sm" onClick={() => setMaking(true)}><Plus /> New channel</Button>}
    >
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a channel" aria-label="Find a channel" />
      {isPending ? (
        <Waiting />
      ) : isError ? (
        <Failed again={refetch} />
      ) : shown.length === 0 ? (
        <Centered>{wanted ? "No channel matches that." : archived ? "No archived channels." : "There are no channels yet."}</Centered>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {shown.map((c) => {
            const Icon = c.is_private ? Lock : Hash;
            const isIn = channels.some((m) => m.id === c.id);
            return (
              <li key={c.id} className="flex items-center gap-3 px-4 py-3">
                <Icon className="size-4 shrink-0 text-muted-foreground" />
                <ChatLink href={`${base}/${c.id}`} className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{c.name}</span>
                  {c.topic && <span className="block truncate text-[13px] text-muted-foreground">{c.topic}</span>}
                </ChatLink>
                {isIn ? (
                  <span className="text-xs text-muted-foreground">Joined</span>
                ) : (
                  !archived && <Button size="sm" variant="outline" aria-label={`Join ${c.name}`} onClick={() => join(c.id)}>Join</Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {(archived || others > 0) && (
        <Button variant="link" size="sm" className="px-0" onClick={() => setArchived(!archived)}>
          {archived ? "Back to open channels" : `Show archived (${others})`}
        </Button>
      )}
      {making && <NewChannel onClose={() => setMaking(false)} />}
    </Page>
  );
}

export function Threads() {
  const { threads, channels, base, nameOf, titleOf } = useChat();
  const ids = threads.map((t) => t.thread_id);
  const { data: roots, isPending, isError, refetch } = useQuery({
    queryKey: ["chat", "roots", threads.map((t) => `${t.thread_id}:${t.last_reply_at}`).join()],
    queryFn: () => fetchMessagesById(ids),
    enabled: ids.length > 0,
    placeholderData: (d) => d,
  });
  return (
    <Page title="Threads">
      {ids.length === 0 ? (
        <Centered>Threads you started, replied to or were mentioned in show up here.</Centered>
      ) : isError ? (
        <Failed again={refetch} />
      ) : isPending ? (
        <Waiting />
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {threads.map((t) => {
            const m = roots.find((r) => r.id === t.thread_id);
            const channel = channels.find((c) => c.id === t.channel_id);
            if (!m) return null;
            return (
              <li key={t.thread_id}>
                <ChatLink href={`${base}/${t.channel_id}?thread=${t.thread_id}`} className="flex gap-3 px-4 py-3 hover:bg-secondary/50">
                  <AuthorFace m={m} className="mt-0.5 size-8 text-xs" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2 text-[13px]">
                      <span className="truncate font-semibold">{m.sender ?? nameOf(m.author_id)}</span>
                      {channel && <span className="truncate text-xs text-muted-foreground">{channel.kind === "dm" ? "Direct message" : `#${titleOf(channel)}`}</span>}
                      <span className="ml-auto shrink-0 text-xs text-muted-foreground">{whenOf(t.last_reply_at)}</span>
                    </span>
                    <span className="line-clamp-2 text-[13.5px] text-secondary-foreground">
                      {m.deleted_at ? "This message was deleted." : decode(m.body, nameOf) || (m.files[0]?.seconds ? "Voice message" : m.files[0]?.name) || "A file"}
                    </span>
                    <span className="mt-1 flex items-center gap-2 text-xs font-medium text-primary">
                      {m.reply_count} {m.reply_count === 1 ? "reply" : "replies"} <UnreadBadge n={t.unread} />
                    </span>
                  </span>
                </ChatLink>
              </li>
            );
          })}
        </ul>
      )}
    </Page>
  );
}

export function SearchMessages() {
  const { orgId, base, channels, nameOf, titleOf, go } = useChat();
  const params = useSearchParams();
  const within = params.get("in");
  const asked = params.get("q") ?? "";
  const [q, setQ] = useState(asked);
  const { data: findable = [] } = useFindable();
  // Kept in the address, so Back from a message returns to what was found.
  useEffect(() => {
    if (q.trim() === asked) return;
    const t = setTimeout(() => {
      const p = new URLSearchParams();
      if (within) p.set("in", within);
      if (q.trim()) p.set("q", q.trim());
      go(`${base}/search${p.size ? `?${p}` : ""}`, true);
    }, 250);
    return () => clearTimeout(t);
  }, [q, asked, within, base, go]);
  const { data: found, isFetching, isError, refetch } = useQuery({
    queryKey: ["chat", "search", orgId, asked, within],
    queryFn: async () => {
      const res = await callChat("search_chat", { p_org: orgId, p_query: asked, p_channel: within });
      if (res.error !== null) throw new Error(res.error);
      return res.data;
    },
    enabled: !!asked,
    placeholderData: (d) => d,
  });
  const whereOf = (id: string) => {
    const mine = channels.find((c) => c.id === id);
    if (mine) return mine.kind === "dm" ? titleOf(mine) : `#${mine.name}`;
    const other = findable.find((c) => c.id === id);
    return other ? `#${other.name}` : "";
  };
  return (
    <Page title="Search messages">
      <Input autoFocus type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search for words in messages" aria-label="Search messages" />
      {within && (
        <p className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
          Only in <span className="font-medium text-foreground">{whereOf(within)}</span>
          <button type="button" aria-label="Search everywhere" onClick={() => go(`${base}/search${asked ? `?q=${encodeURIComponent(asked)}` : ""}`, true)} className="rounded p-0.5 hover:bg-secondary">
            <X className="size-3.5" />
          </button>
        </p>
      )}
      {!asked ? (
        <Centered>Finds messages in the channels and direct messages you can read.</Centered>
      ) : isError ? (
        <Failed again={refetch} />
      ) : !found ? (
        <Waiting />
      ) : found.length === 0 ? (
        !isFetching && <Centered>No messages found for “{asked}”.</Centered>
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {found.map((m) => (
            <li key={m.id}>
              <ChatLink
                href={`${base}/${m.channel_id}?${m.thread_id ? `thread=${m.thread_id}&` : ""}m=${m.id}`}
                className="flex gap-3 px-4 py-3 hover:bg-secondary/50"
              >
                <AuthorFace m={m} className="mt-0.5 size-8 text-xs" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2 text-[13px]">
                    <span className="truncate font-semibold">{m.sender ?? nameOf(m.author_id)}</span>
                    <span className="truncate text-xs text-muted-foreground">{whereOf(m.channel_id)}</span>
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">{whenOf(m.created_at)}</span>
                  </span>
                  <span className="line-clamp-3 text-[13.5px] break-words text-secondary-foreground">
                    <Marked text={decode(m.body, nameOf)} words={asked} />
                  </span>
                </span>
              </ChatLink>
            </li>
          ))}
        </ul>
      )}
      {found?.length === 50 && <p className="text-center text-xs text-muted-foreground">These are the newest 50. Add a word to narrow it down.</p>}
    </Page>
  );
}

export function ScheduledMessages() {
  const { scheduled, channels, titleOf } = useChat();
  const whereOf = (id: string) => {
    const c = channels.find((x) => x.id === id);
    return !c ? "a conversation you've left" : c.kind === "dm" ? titleOf(c) : `#${c.name}`;
  };
  return (
    <Page title="Scheduled messages">
      {scheduled?.length ? (
        <ScheduledList items={scheduled} where={whereOf} />
      ) : (
        <Centered>Nothing is waiting. The arrow next to Send lets you choose when a message goes out.</Centered>
      )}
    </Page>
  );
}

/** The text with what was searched for lit up. */
function Marked({ text, words }: { text: string; words: string }) {
  const list = words.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (!list.length) return text;
  return text
    .split(new RegExp(`(${list.join("|")})`, "giu"))
    .map((part, i) => (i % 2 ? <mark key={i} className="rounded-sm bg-warning/30 text-foreground">{part}</mark> : part));
}

const Failed = ({ again }: { again: () => void }) => (
  <Centered>
    That didn&apos;t load.
    <Button size="sm" variant="outline" onClick={() => again()}>Try again</Button>
  </Centered>
);
