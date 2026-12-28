"use client";

import { Check, CheckCheck, Lock, MessageSquarePlus, SquareCheckBig, Zap } from "lucide-react";
import { useChat } from "@/components/chat/chat-context";
import { EmojiPicker } from "@/components/chat/emoji-picker";
import { MessageText } from "@/components/chat/message-text";
import { Face } from "@/components/chat/parts";
import { Reactions } from "@/components/chat/reactions";
import { ArticleCard } from "@/components/support/article-card";
import { SupportFiles } from "@/components/support/files";
import { useArticles, VisitorFace } from "@/components/support/parts";
import { fullTime, timeOf } from "@/lib/chat/show";
import { articleAt, splitArticles } from "@/lib/support/article-links";
import type { SupportMessage } from "@/lib/support/types";
import { cn } from "@/lib/utils";

const EVENTS: Record<string, string> = { closed: "closed the conversation", snoozed: "snoozed it", reopened: "reopened it", unassigned: "put it back in the team inbox", took: "took it" };
/** What happened to a conversation, between its messages. */
export function Event({ m }: { m: SupportMessage }) {
  const { nameOf } = useChat();
  const flow = /^flow (.*)\n([^]*)$/.exec(m.body);
  if (flow)
    return (
      <p className="text-center text-xs text-pretty text-muted-foreground" title={fullTime(m.created_at)}>
        <Zap className="mr-1 inline size-3 align-[-1px]" />Workflow “{flow[1]}” {flow[2].replace(/<@([0-9a-f-]{36})>/g, (_, id) => nameOf(id))} · {timeOf(m.created_at)}
      </p>
    );
  const task = /^task( done| again)?\n([^]*)$/.exec(m.body);
  if (task) {
    const title = task[2] === "a task in a private project" ? task[2] : `the task “${task[2]}”`;
    const did = task[1] === " done" ? "finished" : task[1] ? "reopened" : "linked";
    return (
      <p className="text-center text-xs text-pretty text-muted-foreground" title={fullTime(m.created_at)}>
        <SquareCheckBig className={cn("mr-1 inline size-3 align-[-1px]", did === "finished" && "text-success")} />
        {m.author_id ? `${nameOf(m.author_id)} ${did} ${title}` : `${title[0].toUpperCase()}${title.slice(1)} was ${did}`} · {timeOf(m.created_at)}
      </p>
    );
  }
  const merged = /^merged (\d+)$/.exec(m.body)?.[1];
  const priority = /^priority (\w+)$/.exec(m.body)?.[1];
  const off = /^offline <@([0-9a-f-]{36})>$/.exec(m.body)?.[1];
  const to = /^assigned <@([0-9a-f-]{36})>$/.exec(m.body)?.[1];
  const what = merged ? `merged ${merged === "1" ? "another chat" : `${merged} other chats`} into this one` : priority ? `set the priority to ${priority}` : to ? `gave it to ${nameOf(to)}` : (EVENTS[m.body] ?? m.body);
  return (
    <p className="text-center text-xs text-muted-foreground" title={fullTime(m.created_at)}>
      {m.body === "woke" ? "Back from snooze" : off ? `${nameOf(off)} is offline, so it went to the team inbox` : m.author_id ? `${nameOf(m.author_id)} ${what}` : m.body === "reopened" ? "They wrote again, so it's open again" : to ? `Given to ${nameOf(to)}` : what}
      {" · "}{timeOf(m.created_at)}
    </p>
  );
}

export function Message({ m, visitor, first, seen = false, state, onSave, onReact, found = false }: {
  m: SupportMessage;
  visitor: { id: string; name: string };
  first: boolean;
  seen?: boolean;
  state?: "sending" | "failed";
  /** Makes a macro of it. */
  onSave?: () => void;
  onReact?: (emoji: string) => void;
  /** The one they came for. */
  found?: boolean;
}) {
  const { nameOf } = useChat();
  const theirs = m.kind === "visitor";
  const all = useArticles(/https?:/.test(m.body));
  const articles = (all.data ?? []).filter((a) => a.published);
  const { text, cards } = splitArticles(m.body, articles, window.location.origin);
  const note = m.kind === "note";
  const who = theirs ? visitor.name : m.author_id ? nameOf(m.author_id) : m.kind === "auto" ? "Automatic message" : note ? "Workflow" : "Former member";
  return (
    <article data-message={m.id} className={cn("group/message flex gap-2.5", !theirs && "flex-row-reverse", !first && "-mt-1.5")}>
      <span className="w-7 shrink-0">{first && (theirs ? <VisitorFace id={visitor.id} name={visitor.name} className="size-7" /> : <Face id={m.author_id} className="size-7 text-[11px]" dot={false} />)}</span>
      <div className={cn("relative flex max-w-[min(34rem,82%)] min-w-0 flex-col", !theirs && "items-end")}>
        {first && (
          <p className="mb-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">{who}</span>
            {note && <span className="flex items-center gap-1"><Lock className="size-3" /> Note, only for the team</span>}
            <time dateTime={m.created_at} title={fullTime(m.created_at)}>{timeOf(m.created_at)}</time>
          </p>
        )}
        <div
          data-tone={note ? "amber" : undefined}
          title={fullTime(m.created_at)}
          className={cn("max-w-full min-w-0 rounded-2xl border px-3.5 py-2", theirs ? "bg-card" : "tone-soft tone-border text-foreground", state && "opacity-60", found && "ring-2 ring-primary/50 ring-offset-2 ring-offset-background")}
        >
          {text && <div className="text-foreground"><MessageText body={text} titleOf={(href) => articleAt(href, articles, window.location.origin)?.title} /></div>}
          {cards.length > 0 && <div className={cn("space-y-2 py-1", text && "mt-1")}>{cards.map((x) => <ArticleCard key={x.article.id} {...x} />)}</div>}
          {m.files.length > 0 && <SupportFiles files={m.files} />}
          {!!m.choices?.length && <ul aria-label="Buttons" className="mt-1.5 mb-1 flex flex-wrap gap-1.5">{m.choices.map((c) => <li key={c} className="rounded-full border bg-card px-2.5 py-0.5 text-xs">{c}</li>)}</ul>}
        </div>
        {(onSave || onReact) && (
          <div className={cn("absolute top-1 flex items-center gap-1 opacity-0 group-hover/message:opacity-100 focus-within:opacity-100 has-[[data-state=open]]:opacity-100 pointer-coarse:opacity-100", theirs ? "left-full ml-1.5" : "right-full mr-1.5 flex-row-reverse")}>
            {onReact && <EmojiPicker onPick={onReact} align={theirs ? "start" : "end"} label="React, only the team sees it" />}
            {onSave && (
              <button
                type="button" onClick={onSave}
                className="flex items-center gap-1 rounded-full border bg-card px-2 text-xs leading-6 whitespace-nowrap text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:hidden"
              >
                <MessageSquarePlus className="size-3.5" /> Save as macro
              </button>
            )}
          </div>
        )}
        {onReact && !!m.reactions?.length && <Reactions reactions={m.reactions} onReact={onReact} />}
        {(state === "sending" || seen) && (
          <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
            {seen ? <><CheckCheck className="size-3.5" /> Seen</> : <><Check className="size-3.5" /> Sending</>}
          </p>
        )}
      </div>
    </article>
  );
}
