"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlarmClock, Ban, ChevronLeft, CircleCheck, Hand, Info, MailCheck, Merge, MoreHorizontal, RotateCcw, SquareCheckBig, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useRole } from "@/components/app/shell-context";
import { useChat } from "@/components/chat/chat-context";
import { Centered, ICON_BUTTON } from "@/components/chat/parts";
import { NewTask } from "@/components/chat/task-from-message";
import { ConfirmDelete } from "@/components/crm/confirm";
import { Assignee } from "@/components/support/assignee";
import { Composer, draftKey, type Draft } from "@/components/support/composer";
import { Details } from "@/components/support/details";
import { MacroForm } from "@/components/support/macros";
import { MergeChats, useCanMerge } from "@/components/support/merge";
import { useNow } from "@/components/messenger/parts";
import { Event, Message } from "@/components/support/message";
import { called, FACES, RATINGS, useSites } from "@/components/support/parts";
import { PriorityPicker } from "@/components/support/priority";
import { useCustomerTasks } from "@/components/support/tasks";
import { useSupport } from "@/components/support/support-context";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { listen, type Live } from "@/lib/chat/live";
import { dayOf, whenOf } from "@/lib/chat/show";
import { decode } from "@/lib/chat/text";
import { canConfigureOrg, canWrite } from "@/lib/rbac";
import { deliverNews } from "@/lib/push/ping";
import { callSupport, fetchConversation, removeSupportFiles, supportKeys, type OpenConversation } from "@/lib/support/api";
import { ends, forAnyone } from "@/lib/support/macros";
import { workOn } from "@/lib/support/here";
import type { Status, SupportMessage } from "@/lib/support/types";
import { cn } from "@/lib/utils";

type Sending = Draft & { id: string; created_at: string; failed: string | null };

export function ConversationPane({ id, onBack, onDone, onTag, onOpen }: {
  id: string;
  onBack: () => void;
  onDone: () => void;
  onTag: (tag: string) => void;
  /** instead: without this one in the browser's history. */
  onOpen: (id: string, instead?: boolean) => void;
}) {
  const { orgId } = useSupport();
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: supportKeys.conversation(orgId, id),
    queryFn: () => fetchConversation(id),
    // In case an announcement got lost.
    refetchInterval: 20_000,
    refetchOnWindowFocus: true,
  });
  // Merged into another one: go on there.
  const now = data?.conversation.id;
  useEffect(() => {
    if (now && now !== id) onOpen(now, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, id]);
  if (isPending)
    return (
      <div className="flex min-w-0 flex-1 flex-col gap-4 p-5">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-16 w-72 rounded-2xl" />
        <Skeleton className="ml-auto h-16 w-72 rounded-2xl" />
      </div>
    );
  if (isError && !data)
    return (
      <Centered>
        The conversation couldn&apos;t be loaded.
        <Button variant="outline" size="sm" onClick={() => void refetch()}>Try again</Button>
      </Centered>
    );
  if (!data)
    return (
      <Centered>
        This conversation isn&apos;t there anymore.
        <Button variant="outline" size="sm" onClick={onBack}>Back to the list</Button>
      </Centered>
    );
  return <Loaded open={data} onBack={onBack} onDone={onDone} onTag={onTag} onOpen={onOpen} />;
}

function Loaded({ open, onBack, onDone, onTag, onOpen }: { open: OpenConversation } & Omit<Parameters<typeof ConversationPane>[0], "id">) {
  const { conversation: c, visitor, messages } = open;
  const role = useRole("support");
  const tasksRole = useRole("tasks");
  const { orgId, base, canAnswer, refresh } = useSupport();
  const { me, nameOf } = useChat();
  const qc = useQueryClient();
  const sites = useSites();
  const site = sites.data?.find((s) => s.id === c.site_id);
  const name = called(visitor);
  const tasks = useCustomerTasks(c.id);
  const mergeable = useCanMerge() && canAnswer && open.chats.length > 1;
  const now = useNow(60_000);
  const [sending, setSending] = useState<Sending[]>([]);
  const [here, setHere] = useState<string[]>([]);
  const [writes, setWrites] = useState(false);
  const [dialog, setDialog] = useState<"snooze" | "task" | "merge" | "delete" | "delete-all" | "block" | null>(null);
  /** What a new macro begins with. */
  const [macro, setMacro] = useState<string | null>(null);
  const [info, setInfo] = useState(false);
  const wanted = useSearchParams().get("m");
  const area = useRef<HTMLElement>(null);
  const live = useRef<Live | null>(null);

  // Who else of the team has this open.
  useEffect(() => {
    const line = listen(`support:${c.id}`, { presence: { me, onChange: setHere } });
    return () => line.stop();
  }, [c.id, me]);
  useEffect(() => (canAnswer ? workOn(orgId, c.id) : undefined), [canAnswer, orgId, c.id]);
  // The visitor's own line: whether they are typing, and that we are.
  useEffect(() => {
    let quiet: ReturnType<typeof setTimeout> | undefined;
    const line = listen(`support-live:${visitor.live}`, {
      open: true,
      on: {
        typing: (p) => {
          if (p.from !== "visitor" || p.conversation !== c.id) return;
          clearTimeout(quiet);
          setWrites(true);
          quiet = setTimeout(() => setWrites(false), 5_000);
        },
        change: () => setWrites(false),
      },
    });
    live.current = line;
    return () => {
      clearTimeout(quiet);
      live.current = null;
      line.stop();
    };
  }, [visitor.live, c.id]);

  // Read, once it's on screen and someone looks at it.
  const read = useRef(0);
  useEffect(() => {
    const look = () => {
      if (document.visibilityState !== "visible" || !document.hasFocus() || read.current >= c.last_seq) return;
      read.current = c.last_seq;
      void callSupport("read_support", { p_conversation: c.id, p_seq: c.last_seq });
    };
    look();
    window.addEventListener("focus", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      window.removeEventListener("focus", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, [c.id, c.last_seq]);

  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  const reload = () => qc.invalidateQueries({ queryKey: supportKeys.all(orgId) });

  async function send(draft: Draft, again?: string) {
    const actions = { p_conversation: c.id, p_actions: draft.actions };
    const away = draft.close || draft.actions.some(ends);
    if (!draft.body && !draft.files.length) {
      // A macro that only does things.
      if ((await act(callSupport("send_support_macro", { ...actions, p_id: crypto.randomUUID(), p_body: "" }), "Done")) && away) onDone();
      return;
    }
    const item: Sending = { ...draft, id: again ?? crypto.randomUUID(), created_at: new Date().toISOString(), failed: null };
    setSending((l) => [...l.filter((x) => x.id !== item.id), item]);
    const message = { p_id: item.id, p_body: draft.body, p_note: draft.note, p_mentions: draft.mentions, p_files: draft.files };
    const { error } = await (draft.actions.length
      ? callSupport("send_support_macro", { ...actions, ...message })
      : callSupport("reply_support", { p_conversation: c.id, ...message, p_then: draft.close ? "close" : null }));
    if (error !== null) {
      if (gone.current) {
        // The text isn't lost: it's back in the box next time.
        if (!localStorage.getItem(draftKey(c.id))) localStorage.setItem(draftKey(c.id), draft.typed);
        toast.error(`Your answer to ${name} wasn't sent. ${error}`);
      }
      return setSending((l) => l.map((x) => (x.id === item.id ? { ...x, failed: error } : x)));
    }
    if (away && !gone.current) onDone();
    await reload();
    setSending((l) => l.filter((x) => x.id !== item.id));
  }

  async function react(m: SupportMessage, emoji: string) {
    const on = !m.reactions?.some((r) => r.user_id === me && r.emoji === emoji);
    const key = supportKeys.conversation(orgId, c.id);
    const put = (reactions: SupportMessage["reactions"]) =>
      qc.setQueryData<OpenConversation | null>(key, (o) => o && { ...o, messages: o.messages.map((x) => (x.id === m.id ? { ...x, reactions } : x)) });
    await qc.cancelQueries({ queryKey: key });
    put(on ? [...(m.reactions ?? []), { user_id: me, emoji }] : m.reactions?.filter((r) => r.user_id !== me || r.emoji !== emoji));
    const { error } = await callSupport("react_to_support", { p_message: m.id, p_emoji: emoji, p_on: on });
    if (error) {
      put(m.reactions);
      toast.error(error);
    } else if (on) deliverNews();
    void qc.invalidateQueries({ queryKey: key });
  }

  async function act(work: Promise<{ error: string | null }>, said?: string) {
    const { error } = await work;
    if (error) toast.error(error);
    else if (said) toast.success(said);
    refresh();
    return !error;
  }
  const status = async (s: Status, until?: Date) => {
    const ok = await act(
      callSupport("set_support_status", { p_conversation: c.id, p_status: s, p_until: until?.toISOString() ?? null }),
      s === "closed" ? "Closed" : s === "snoozed" ? `Back ${whenOf(until!.toISOString())}` : undefined,
    );
    if (ok && s !== "open") onDone();
  };
  async function unread() {
    const last = messages.findLast((m) => m.kind === "visitor");
    if (!last) return;
    // Leave first, or it would be read again right away.
    onBack();
    await act(callSupport("read_support", { p_conversation: c.id, p_seq: last.seq - 1, p_back: true }));
  }
  async function remove(everything: boolean) {
    setDialog(null);
    const { data, error } = await callSupport("delete_support", { p_conversation: c.id, p_whole_visitor: everything });
    if (error !== null) return void toast.error(error);
    onDone();
    const left = await removeSupportFiles(data);
    if (left?.error) toast.error("The conversation is gone, but some of its files couldn't be removed.");
    else toast.success("Deleted");
    refresh();
  }

  const shown = new Set(messages.map((m) => m.id));
  const waiting = sending.filter((s) => !shown.has(s.id));
  const others = here.filter((p) => p !== me);
  const lastSeen = messages.findLast((m) => m.kind === "team" && m.seq <= c.visitor_read)?.id;
  const details = <Details open={open} site={site} act={act} onTag={onTag} onOpen={onOpen} onNewTask={() => { setInfo(false); setDialog("task"); }} onMerge={mergeable ? () => { setInfo(false); setDialog("merge"); } : undefined} />;

  return (
    <>
      <section ref={area} aria-label={`Conversation with ${name}`} className="relative flex min-w-0 flex-1 flex-col">
        <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-b bg-card px-3 py-2 md:px-4">
          <button type="button" onClick={onBack} aria-label="All conversations" className="-ml-1 rounded-md p-1 text-muted-foreground md:hidden"><ChevronLeft className="size-5" /></button>
          <div className="mr-auto min-w-0">
            <h2 className="truncate text-[15px] font-semibold">{name}</h2>
            <p className="truncate text-xs text-muted-foreground" aria-live="polite">
              {others.length > 0 ? `${others.map(nameOf).join(", ")} ${others.length === 1 ? "has" : "have"} this open too` : [site?.name, c.status === "closed" ? "Closed" : c.status === "snoozed" && c.snoozed_until ? `Snoozed until ${whenOf(c.snoozed_until)}` : null].filter(Boolean).join(" · ")}
            </p>
          </div>
          {canAnswer && (
            <>
          {!c.assignee_id && <Button size="sm" onClick={() => void act(callSupport("take_support", { p_conversation: c.id }), "It's yours")}><Hand /> Take it</Button>}
          {c.priority && <PriorityPicker value={c.priority} onChange={(to) => void act(callSupport("prioritize_support", { p_conversation: c.id, p_priority: to }))} />}
          <Assignee value={c.assignee_id} onChange={(id) => void act(callSupport("assign_support", { p_conversation: c.id, p_user: id }))} />
          {c.status === "open" ? (
            <>
              <Button variant="outline" size="icon-sm" aria-label="Snooze" title="Snooze" onClick={() => setDialog("snooze")}><AlarmClock /></Button>
              <Button variant="outline" size="sm" onClick={() => void status("closed")}><CircleCheck /> Close</Button>
            </>
          ) : (
            <Button variant="outline" size="sm" onClick={() => void status("open")}><RotateCcw /> Reopen</Button>
          )}
            </>
          )}
          <button type="button" aria-label="About this person" title="About this person" onClick={() => setInfo(true)} className={cn(ICON_BUTTON, "xl:hidden")}><Info className="size-4" /></button>
          <DropdownMenu>
            <DropdownMenuTrigger aria-label="More" className={ICON_BUTTON}><MoreHorizontal className="size-4" /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-56">
              {canAnswer && canWrite(tasksRole) && <DropdownMenuItem onSelect={() => setDialog("task")}><SquareCheckBig /> Create a task</DropdownMenuItem>}
              {mergeable && <DropdownMenuItem onSelect={() => setDialog("merge")}><Merge /> Merge with other chats</DropdownMenuItem>}
              <DropdownMenuItem onSelect={() => void unread()}><MailCheck /> Mark as unread</DropdownMenuItem>
              {canAnswer && (
                <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => (visitor.blocked_at ? void act(callSupport("block_support_visitor", { p_visitor: visitor.id, p_block: false }), "They can write again") : setDialog("block"))}>
                <Ban /> {visitor.blocked_at ? "Let them write again" : "Block this person"}
              </DropdownMenuItem>
                </>
              )}
              {canConfigureOrg(role) && (
                <>
                  <DropdownMenuItem variant="destructive" onSelect={() => setDialog("delete")}><Trash2 /> Delete the conversation</DropdownMenuItem>
                  <DropdownMenuItem variant="destructive" onSelect={() => setDialog("delete-all")}><Trash2 /> Delete everything on this person</DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </header>

        <Thread count={messages.length + waiting.length} writes={writes} wanted={wanted}>
          {messages.length >= 500 && <p className="py-2 text-center text-xs text-muted-foreground">Only the last 500 messages are shown.</p>}
          {messages.map((m, i) => {
            const before = messages[i - 1];
            const newDay = !before || dayOf(before.created_at) !== dayOf(m.created_at);
            return (
              <Fragment key={m.id}>
                {newDay && <p className="py-2 text-center text-xs font-medium text-muted-foreground">{dayOf(m.created_at)}</p>}
                {m.kind === "event" ? <Event m={m} /> : <Message m={m} visitor={{ id: visitor.id, name }} first={newDay || before.kind !== m.kind || before.author_id !== m.author_id} seen={m.id === lastSeen} found={m.id === wanted} onReact={m.reactions && canAnswer ? (emoji) => void react(m, emoji) : undefined} onSave={canAnswer && m.kind === "team" && m.body ? () => setMacro(forAnyone(m.body, visitor.name)) : undefined} />}
              </Fragment>
            );
          })}
          {waiting.map((s) => (
            <div key={s.id}>
              <Message
                m={{ id: s.id, seq: 0, conversation_id: c.id, kind: s.note ? "note" : "team", author_id: me, body: s.body, files: s.files, created_at: s.created_at }}
                visitor={{ id: visitor.id, name }} first seen={false} state={s.failed ? "failed" : "sending"}
              />
              {s.failed && (
                <p role="alert" className="mt-1 text-right text-xs text-destructive">
                  {s.failed}{" "}
                  <button type="button" className="font-medium underline" onClick={() => void send(s, s.id)}>Try again</button>{" "}
                  <button type="button" className="font-medium underline" onClick={() => setSending((l) => l.filter((x) => x.id !== s.id))}>Remove</button>
                </p>
              )}
            </div>
          ))}
          {c.rating && (
            <div className="mx-auto max-w-sm rounded-xl border bg-card px-4 py-3 text-center text-sm">
              <p><span aria-hidden className="mr-1.5 text-lg">{FACES[c.rating]}</span>{name} rated this <span className="font-semibold">{RATINGS[c.rating].toLowerCase()}</span></p>
              {c.rating_text && <p className="mt-1 text-muted-foreground">“{c.rating_text}”</p>}
            </div>
          )}
          {writes && <p className="text-xs text-muted-foreground" role="status">{name} is typing…</p>}
        </Thread>

        {visitor.blocked_at ? (
          <p className="shrink-0 border-t bg-card px-4 py-3 text-sm text-muted-foreground">This person is blocked and can&apos;t write to you.</p>
        ) : !canAnswer ? (
          <p className="shrink-0 border-t bg-card px-4 py-3 text-sm text-muted-foreground">You can read this conversation, but not answer it.</p>
        ) : (
          <Composer
            conversation={c} visitor={visitor} contact={open.contact} site={site} dropRef={area} onSend={(d) => void send(d)}
            onTyping={() => live.current?.send("typing", { from: "team", conversation: c.id, name: nameOf(me).split(" ")[0] })}
          />
        )}
      </section>
      <aside aria-label={`About ${name}`} className="hidden w-76 shrink-0 overflow-y-auto border-l bg-card xl:block">{details}</aside>
      <Sheet open={info} onOpenChange={setInfo}>
        <SheetContent side="right" className="w-80 overflow-y-auto p-0"><SheetTitle className="sr-only">About {name}</SheetTitle>{info && details}</SheetContent>
      </Sheet>

      {macro !== null && <MacroForm macro={null} start={{ body: macro, actions: [] }} onClose={() => setMacro(null)} />}
      {dialog === "snooze" && <Snooze onClose={() => setDialog(null)} onPick={(at) => { setDialog(null); void status("snoozed", at); }} />}
      {dialog === "merge" && (
        <MergeChats
          open={open} name={name} now={now} onClose={() => setDialog(null)}
          onMerge={(ids) => act(callSupport("merge_support", { p_conversation: c.id, p_others: ids }), "Merged into this chat")}
        />
      )}
      {dialog === "task" && (
        <NewTask
          text={decode(messages.findLast((m) => m.kind === "visitor")?.body ?? c.last_text, nameOf)}
          source={`From ${name} on ${site?.name ?? "the website"}: ${window.location.origin}${base}?c=${c.id}`}
          about="Their last message and a link to the conversation go in the description."
          detailed
          // Before migration 0056 a note is all there is to find it again.
          tell={tasks.data ? null : { label: "Add a note with a link to the task", send: (link) => void send({ typed: "", body: `Made a task of this: ${link}`, note: true, mentions: [], files: [], close: false, actions: [] }) }}
          onCreated={(id) => { if (tasks.data) void act(callSupport("link_support_task", { p_conversation: c.id, p_task: id })); }}
          onClose={() => setDialog(null)}
        />
      )}
      {(dialog === "delete" || dialog === "delete-all") && (
        <ConfirmDelete
          title={dialog === "delete" ? "Delete this conversation?" : `Delete everything on ${name}?`}
          text={dialog === "delete" ? "It goes for you and for them, with its files. This can't be undone." : "All their conversations, files and details go, for you and for them. A contact in the CRM stays. This can't be undone."}
          onClose={() => setDialog(null)} onConfirm={() => void remove(dialog === "delete-all")}
        />
      )}
      {dialog === "block" && (
        <Dialog open onOpenChange={() => setDialog(null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Block {name}?</DialogTitle>
              <DialogDescription>They can&apos;t write to you from this browser anymore. You can undo it here at any time.</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDialog(null)}>Cancel</Button>
              <Button onClick={() => { setDialog(null); void act(callSupport("block_support_visitor", { p_visitor: visitor.id, p_block: true }), "Blocked"); }}>Block</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

/** Keeps to the newest message, unless someone scrolled up to read. */
function Thread({ count, writes, wanted, children }: { count: number; writes: boolean; /** The message to begin at. */ wanted: string | null; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const inside = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const down = useCallback(() => {
    const el = box.current;
    if (el && atEnd.current) el.scrollTop = el.scrollHeight;
  }, []);
  useLayoutEffect(() => {
    const el = wanted && inside.current?.querySelector(`[data-message="${CSS.escape(wanted)}"]`);
    if (!el) return;
    atEnd.current = false;
    el.scrollIntoView({ block: "center" });
  }, [wanted]);
  useLayoutEffect(down, [count, writes, down]);
  useEffect(() => {
    // Pictures come in later and push things down.
    const watch = new ResizeObserver(down);
    if (inside.current) watch.observe(inside.current);
    if (box.current) watch.observe(box.current);
    return () => watch.disconnect();
  }, [down]);
  return (
    <div
      ref={box}
      onScroll={(e) => {
        const el = e.currentTarget;
        atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      }}
      className="min-h-0 flex-1 overflow-y-auto"
      tabIndex={0}
      role="log"
      aria-label="Messages"
    >
      <div ref={inside} className="mx-auto max-w-3xl space-y-3 px-3 py-4 md:px-5">{children}</div>
    </div>
  );
}

function at(days: number, hour: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  return d;
}
function Snooze({ onClose, onPick }: { onClose: () => void; onPick: (at: Date) => void }) {
  const [own, setOwn] = useState("");
  const [choices] = useState(() => [
    { label: "In 3 hours", at: new Date(Date.now() + 3 * 3_600_000) },
    { label: "Tomorrow morning", at: at(1, 9) },
    { label: "In 3 days", at: at(3, 9) },
    { label: "Next Monday", at: at((8 - new Date().getDay()) % 7 || 7, 9) },
  ]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Snooze until</DialogTitle>
          <DialogDescription>It leaves the list and comes back then, or as soon as they write.</DialogDescription>
        </DialogHeader>
        <ul className="divide-y overflow-hidden rounded-lg border">
          {choices.map((o) => (
            <li key={o.label}>
              <button type="button" onClick={() => onPick(o.at)} className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm hover:bg-muted">
                <span className="font-medium">{o.label}</span><span className="text-xs text-muted-foreground">{whenOf(o.at.toISOString())}</span>
              </button>
            </li>
          ))}
        </ul>
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const d = new Date(own);
            if (!(d.getTime() > Date.now())) return void toast.error("Choose a time that is still to come.");
            onPick(d);
          }}
        >
          <div className="min-w-0 flex-1 space-y-1.5">
            <Label htmlFor="snooze-own">Another time</Label>
            <Input id="snooze-own" type="datetime-local" required value={own} onChange={(e) => setOwn(e.target.value)} />
          </div>
          <Button type="submit" variant="outline">Snooze</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
