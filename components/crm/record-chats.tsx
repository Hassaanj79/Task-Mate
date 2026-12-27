"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, Headset } from "lucide-react";
import { ToneIcon } from "@/components/app/tone-icon";
import { useChat } from "@/components/chat/chat-context";
import { useNow } from "@/components/messenger/parts";
import { Event, Message } from "@/components/support/message";
import { ago, called, FACES } from "@/components/support/parts";
import { useSupport } from "@/components/support/support-context";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { dayOf, fullTime } from "@/lib/chat/show";
import { CHATS, fetchConversation, fetchRecordChats, supportKeys, type RecordChat } from "@/lib/support/api";
import { cn } from "@/lib/utils";

const FEW = 5;
const STATE = { open: "Open", snoozed: "Snoozed", closed: "Closed" };

/** What was said in support with a customer: to read here, to answer in Support. */
export function RecordChats({ who, plain = false }: {
  who: { contact: string } | { company: string };
  /** Without a frame, for the side panel. */
  plain?: boolean;
}) {
  const { orgId, base } = useSupport();
  const { nameOf } = useChat();
  const now = useNow(60_000);
  const [all, setAll] = useState(false);
  const [reading, setReading] = useState<RecordChat | null>(null);
  const company = "company" in who;
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: supportKeys.about(orgId, company ? who.company : who.contact),
    queryFn: () => fetchRecordChats(orgId, who),
  });
  // Without support there's nothing to say.
  if (data === null) return null;
  const chats = data?.chats ?? [];

  return (
    <section aria-label="Support chats" className={plain ? "" : "rounded-xl border bg-card p-4"}>
      <h2 className="mb-2 flex min-h-6 items-center gap-2.5 text-sm font-semibold">
        <ToneIcon icon={Headset} tone="teal" />
        <span>
          Support chats
          {!!data?.total && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{data.total.toLocaleString("en-US")}</span>}
        </span>
      </h2>
      {isPending ? (
        <Skeleton className="h-10" />
      ) : isError ? (
        <p className="text-[13px] text-muted-foreground">The chats couldn&apos;t be loaded. <button type="button" className="font-medium underline" onClick={() => void refetch()}>Try again</button></p>
      ) : chats.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">None yet</p>
      ) : (
        <ul className="-mx-2">
          {(all ? chats : chats.slice(0, FEW)).map((c) => (
            <li key={c.id} className="flex items-center rounded-md hover:bg-muted">
              <button type="button" onClick={() => setReading(c)} title="Read the chat" className="min-w-0 flex-1 rounded-md px-2 py-1.5 text-left text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span className="flex items-baseline gap-2">
                  <span className="min-w-0 flex-1 truncate">{c.last_from !== "visitor" && "Team: "}{c.last_text || "No messages yet"}</span>
                  <time dateTime={c.last_message_at} title={fullTime(c.last_message_at)} className="shrink-0 text-xs text-muted-foreground">{ago(c.last_message_at, now)}</time>
                </span>
                <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span data-tone={c.status === "open" ? "green" : undefined} className={cn("shrink-0 rounded-full px-1.5 leading-[18px] font-medium", c.status === "open" ? "tone-soft" : "border")}>{STATE[c.status]}</span>
                  <span className="truncate">{[company && called(c.visitor), c.assignee_id ? nameOf(c.assignee_id) : "Team inbox"].filter(Boolean).join(" · ")}</span>
                  {c.rating && <span role="img" aria-label={`Rated ${c.rating} out of 5`} className="ml-auto shrink-0">{FACES[c.rating]}</span>}
                </span>
              </button>
              <Link href={`${base}?c=${c.id}`} aria-label="Open in Support" title="Open in Support" className="mr-1 rounded-md p-1 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                <ArrowUpRight className="size-3.5" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {chats.length > FEW && (
        <Button variant="ghost" size="sm" className="mt-1 -ml-2" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show fewer" : data!.total > CHATS ? `Show the last ${CHATS}` : `Show all ${chats.length}`}
        </Button>
      )}
      {reading && <Transcript chat={reading} onClose={() => setReading(null)} />}
    </section>
  );
}

/** A conversation to read. Looking at it here doesn't mark it as read. */
function Transcript({ chat, onClose }: { chat: RecordChat; onClose: () => void }) {
  const { orgId, base } = useSupport();
  const { nameOf } = useChat();
  const { data, isPending, isError, refetch } = useQuery({ queryKey: supportKeys.conversation(orgId, chat.id), queryFn: () => fetchConversation(chat.id) });
  const c = data?.conversation ?? chat;
  const name = called(data?.visitor ?? chat.visitor);
  const messages = data?.messages ?? [];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[85dvh] flex-col gap-0 p-0 sm:max-w-2xl">
        <DialogHeader className="shrink-0 border-b py-4 pr-12 pl-5">
          <DialogTitle>Chat with {name}</DialogTitle>
          <DialogDescription>
            {[STATE[c.status], c.assignee_id ? nameOf(c.assignee_id) : "Team inbox", `Started ${fullTime(c.created_at)}`].join(" · ")}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4" tabIndex={0} role="region" aria-label="Messages">
          {isPending ? (
            <><Skeleton className="h-14 w-64 rounded-2xl" /><Skeleton className="ml-auto h-14 w-64 rounded-2xl" /></>
          ) : isError ? (
            <p className="text-center text-sm text-muted-foreground">The chat couldn&apos;t be loaded. <button type="button" className="font-medium underline" onClick={() => void refetch()}>Try again</button></p>
          ) : !data ? (
            <p className="text-center text-sm text-muted-foreground">This chat isn&apos;t there anymore.</p>
          ) : (
            <>
              {messages.length >= 500 && <p className="text-center text-xs text-muted-foreground">Only the last 500 messages are shown.</p>}
              {messages.map((m, i) => {
                const before = messages[i - 1];
                const newDay = !before || dayOf(before.created_at) !== dayOf(m.created_at);
                return (
                  <Fragment key={m.id}>
                    {newDay && <p className="py-1 text-center text-xs font-medium text-muted-foreground">{dayOf(m.created_at)}</p>}
                    {m.kind === "event" ? <Event m={m} /> : <Message m={m} visitor={{ id: data.visitor.id, name }} first={newDay || before.kind !== m.kind || before.author_id !== m.author_id} />}
                  </Fragment>
                );
              })}
            </>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-3 border-t px-5 py-3">
          <p className="mr-auto text-xs text-muted-foreground">Only to read here.</p>
          <Button asChild size="sm" variant="outline"><Link href={`${base}?c=${c.id}`}>Open in Support <ArrowUpRight /></Link></Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
