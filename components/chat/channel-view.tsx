"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, BellOff, BellRing, FolderKanban, Search, Settings2, Star, Users, X } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { useRole, useShell } from "@/components/app/shell-context";
import { ChannelDialog } from "@/components/chat/channel-dialog";
import { useChat } from "@/components/chat/chat-context";
import { Conversation, Waiting } from "@/components/chat/conversation";
import { Pins } from "@/components/chat/pins";
import { Back, Centered, ChannelIcon, Face, ICON_BUTTON, lastChannelKey } from "@/components/chat/parts";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { callChat, chatKeys, fetchChannel, fetchChannelMembers } from "@/lib/chat/api";
import { reader } from "@/lib/chat/cache";
import { listen, type Live } from "@/lib/chat/live";
import type { ChatChannel, Message, Notify } from "@/lib/chat/types";
import { canEdit, canManageMembers, canWrite as writes } from "@/lib/rbac";
import { cn } from "@/lib/utils";

const TYPING_LASTS = 4_000;

export function ChannelView({ id }: { id: string }) {
  const { channels, loading } = useChat();
  const mine = channels.find((c) => c.id === id);
  // Also for a channel someone looks into without being in it.
  const { data: channel, isPending } = useQuery({ queryKey: chatKeys.channel(id), queryFn: () => fetchChannel(id) });
  if (loading || isPending) return <Waiting />;
  if (!channel)
    return <Centered>This conversation doesn&apos;t exist, or you aren&apos;t in it.</Centered>;
  return <Open key={`${id}:${!!mine}`} channel={channel} />;
}

function Open({ channel }: { channel: ChatChannel }) {
  const { channels, me, base, go, people, nameOf, titleOf, orgId, refresh } = useChat();
  const { projects } = useShell();
  const role = useRole("chat");
  const qc = useQueryClient();
  const search = useSearchParams();
  const { id } = channel;
  const mine = channels.find((c) => c.id === id);
  const dm = channel.kind === "dm";
  const inDm = channel.dm_key?.split(",") ?? null;
  const threadId = search.get("thread");
  const target = search.get("m");
  const [dialog, setDialog] = useState<"about" | "people" | null>(null);
  const [joining, setJoining] = useState(false);

  const { data: members = [] } = useQuery({
    queryKey: chatKeys.members(id),
    queryFn: () => fetchChannelMembers(id),
    enabled: !dm,
  });

  // -- Live ---------------------------------------------------------------------
  const live = useRef<Live | null>(null);
  const [typing, setTyping] = useState<{ user: string; thread: string | null; at: number }[]>([]);
  useEffect(() => {
    const read = reader(qc);
    const again = () => {
      void qc.invalidateQueries({ queryKey: ["chat", "messages", id] });
      void qc.invalidateQueries({ queryKey: chatKeys.pins(id) });
    };
    const l = listen(`chat:${id}`, {
      on: {
        message: (p) => {
          read(p.id as string, p.thread as string);
          // Whoever sent something has stopped typing it.
          setTyping((t) => (t.length ? [] : t));
        },
        change: (p) => {
          read(p.id as string, p.thread as string);
          if (p.pins) void qc.invalidateQueries({ queryKey: chatKeys.pins(id) });
        },
        channel: () => {
          void qc.invalidateQueries({ queryKey: chatKeys.channel(id) });
          void qc.invalidateQueries({ queryKey: chatKeys.members(id) });
        },
        typing: (p) => {
          const user = String(p.user);
          const thread = typeof p.thread === "string" ? p.thread : null;
          setTyping((t) => [...t.filter((x) => x.user !== user), { user, thread, at: Date.now() }]);
        },
      },
      // What was said while the connection was away.
      onState: (joined) => joined && again(),
    });
    live.current = l;
    const sweep = setInterval(
      () => setTyping((t) => (t.some((x) => Date.now() - x.at > TYPING_LASTS) ? t.filter((x) => Date.now() - x.at <= TYPING_LASTS) : t)),
      1_000,
    );
    const seen = () => !document.hidden && again();
    document.addEventListener("visibilitychange", seen);
    return () => {
      clearInterval(sweep);
      document.removeEventListener("visibilitychange", seen);
      live.current = null;
      l.stop();
    };
  }, [id, qc]);
  const told = useRef(0);
  const sayTyping = useCallback(
    (thread: string | null) => {
      if (Date.now() - told.current < 2_500) return;
      told.current = Date.now();
      live.current?.send("typing", { user: me, thread });
    },
    [me],
  );
  const typingIn = (thread: string | null) => typing.filter((t) => t.thread === thread && t.user !== me).map((t) => t.user);

  useEffect(() => {
    if (mine) localStorage.setItem(lastChannelKey(orgId), id);
  }, [mine, orgId, id]);

  // -- ----------------------------------------------------------------------------
  const here = `${base}/${id}`;
  const openThread = useCallback((m: Message) => go(`${here}?thread=${m.id}`), [go, here]);
  const title = titleOf({ ...channel, people: inDm });
  const project = projects.find((p) => p.id === channel.project_id);
  const canWrite = !!mine && !channel.archived_at && writes(role);
  const manages = canWrite && !dm && (channel.created_by === me || canManageMembers(role));
  const taggable = dm
    ? (inDm ?? [])
    : channel.is_private
      ? members
      : people.filter((p) => canEdit(p, "chat") || members.includes(p.id)).map((p) => p.id);

  async function prefs(p: { p_notify?: Notify; p_starred?: boolean }) {
    const { error } = await callChat("set_chat_prefs", { p_channel: id, ...p });
    if (error) toast.error(error);
    refresh();
  }
  async function join() {
    setJoining(true);
    const { error } = await callChat("join_chat_channel", { p_channel: id });
    if (error) toast.error(error);
    await qc.invalidateQueries({ queryKey: chatKeys.mine(orgId) });
    setJoining(false);
  }

  const shared = { channelId: id, canWrite, manages, taggable };
  const footer = channel.archived_at ? (
    <Bar>This channel is archived. You can read it, but not write in it.</Bar>
  ) : !mine ? (
    <Bar>
      You&apos;re looking at #{channel.name}.
      <Button size="sm" onClick={join} disabled={joining}>Join channel</Button>
    </Bar>
  ) : !writes(role) ? (
    <Bar>You can read this, but not write in it.</Bar>
  ) : undefined;
  const NotifyIcon = mine?.notify === "none" ? BellOff : mine?.notify === "all" ? BellRing : Bell;
  const others = inDm?.filter((x) => x !== me) ?? [];

  return (
    <div className="flex min-h-0 flex-1">
      <section aria-label={title} className={cn("flex min-w-0 flex-1 flex-col", threadId && "max-lg:hidden")}>
        <header className="flex h-14 shrink-0 items-center gap-2 tone-wash border-b px-3 md:px-5">
          <Back href={base} />
          <button
            type="button"
            onClick={() => setDialog(dm ? "people" : "about")}
            className="flex min-w-0 items-center gap-2 rounded-md text-[15px] font-semibold tracking-[-0.01em]"
          >
            {dm ? (
              <ChannelIcon channel={{ ...channel, people: inDm }} className="size-7 text-[11px]" />
            ) : (
              <span className="flex size-7 shrink-0 items-center justify-center rounded-lg tone-fill"><ChannelIcon channel={{ ...channel, people: null }} /></span>
            )}
            <h1 className="truncate">{title}</h1>
          </button>
          {mine && (
            <button
              type="button"
              aria-label={mine.starred ? "Remove the star" : "Star, to keep it at the top"}
              title={mine.starred ? "Remove the star" : "Star, to keep it at the top"}
              aria-pressed={mine.starred}
              onClick={() => prefs({ p_starred: !mine.starred })}
              className={ICON_BUTTON}
            >
              <Star className={cn("size-4", mine.starred && "fill-warning text-warning")} />
            </button>
          )}
          {project && (
            <Link href={`${base.replace(/\/chat$/, "")}/projects/${project.id}/board`} className="flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium text-muted-foreground hover:text-foreground max-sm:hidden">
              <FolderKanban className="size-3.5" style={{ color: project.color ?? undefined }} /> {project.name}
            </Link>
          )}
          {channel.topic && <p className="min-w-0 truncate text-[13px] text-muted-foreground max-md:hidden">{channel.topic}</p>}
          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            <Pins channelId={id} canWrite={canWrite} />
            <button type="button" aria-label="Search here" title="Search here" onClick={() => go(`${base}/search?in=${id}`)} className={ICON_BUTTON}>
              <Search className="size-4" />
            </button>
            {mine && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" aria-label="Notifications" title="Notifications" className={ICON_BUTTON}>
                    <NotifyIcon className="size-4" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-60">
                  <DropdownMenuLabel>Notify me about</DropdownMenuLabel>
                  <DropdownMenuRadioGroup value={mine.notify} onValueChange={(v) => prefs({ p_notify: v as Notify })}>
                    <DropdownMenuRadioItem value="all">Every message</DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="mentions">{dm ? "New messages" : "Mentions and replies"}</DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="none">Nothing</DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {!dm && (
              <button type="button" onClick={() => setDialog("people")} aria-label={`${members.length} people`} title="People" className={cn(ICON_BUTTON, "w-auto gap-1.5 px-2 text-xs font-medium tabular-nums")}>
                <Users className="size-4" /> {members.length || ""}
              </button>
            )}
            {!dm && (
              <button type="button" onClick={() => setDialog("about")} aria-label="About this channel" title="About this channel" className={ICON_BUTTON}>
                <Settings2 className="size-4" />
              </button>
            )}
          </div>
        </header>
        <Conversation
          {...shared}
          lastRead={mine?.last_read}
          newest={mine?.last_seq}
          target={threadId ? null : target}
          placeholder={dm ? `Message ${title}` : `Message #${channel.name}`}
          typing={typingIn(null)}
          onTyping={() => sayTyping(null)}
          onReply={openThread}
          footer={footer}
          intro={
            <div className="px-3 pt-6 pb-2 md:px-5">
              {dm ? (
                <>
                  <div className="mb-3 flex gap-1.5">{(others.length ? others : [me]).map((p) => <Face key={p} id={p} className="size-11 text-sm" />)}</div>
                  <p className="text-lg font-semibold">{title}</p>
                  <p className="text-sm text-muted-foreground">
                    {others.length ? `Only you and ${others.map(nameOf).join(", ")} can read this. Workspace admins can't.` : "A place for your own notes. Nobody else can read it."}
                  </p>
                </>
              ) : (
                <>
                  <span className="mb-3 flex size-12 items-center justify-center rounded-2xl tone-fill"><ChannelIcon channel={{ ...channel, people: null }} className="size-6" /></span>
                  <p className="text-lg font-semibold">{channel.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {channel.topic || "This is where the channel starts."}
                    <br />
                    {channel.is_private ? "Only the people in it can find and read it." : "Everyone who can write in chat can read and join it."}
                  </p>
                </>
              )}
            </div>
          }
        />
      </section>

      {threadId && (
        <aside aria-label="Thread" className="flex min-w-0 flex-col border-l bg-background max-lg:flex-1 max-lg:border-l-0 lg:w-[26rem]">
          <header className="flex h-14 shrink-0 items-center gap-2 border-b bg-card px-3 md:px-5">
            <h2 className="text-[15px] font-semibold">Thread</h2>
            <span className="truncate text-[13px] text-muted-foreground">{dm ? title : `#${channel.name}`}</span>
            <button type="button" aria-label="Close the thread" onClick={() => go(here)} className={cn(ICON_BUTTON, "ml-auto")}>
              <X className="size-4" />
            </button>
          </header>
          <Conversation
            key={threadId}
            {...shared}
            threadId={threadId}
            lastRead={mine ? 0 : undefined}
            target={target}
            placeholder="Reply…"
            typing={typingIn(threadId)}
            onTyping={() => sayTyping(threadId)}
            footer={footer}
          />
        </aside>
      )}

      {dialog && <ChannelDialog channel={channel} members={dm ? (inDm ?? []) : members} manages={manages} tab={dialog} onClose={() => setDialog(null)} />}
    </div>
  );
}

const Bar = ({ children }: { children: React.ReactNode }) => (
  <div className="m-3 flex shrink-0 flex-wrap items-center justify-center gap-3 rounded-xl border bg-card px-4 py-3 text-sm text-muted-foreground md:mx-5">{children}</div>
);
