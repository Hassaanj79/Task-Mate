"use client";

import { memo, useRef, useState } from "react";
import { CheckSquare, Copy, Link2, MailOpen, MessageSquareReply, MoreHorizontal, Pencil, Pin, PinOff, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { LinkCards } from "@/components/chat/cards";
import { useChat } from "@/components/chat/chat-context";
import { ChatInput } from "@/components/chat/composer";
import { EmojiPicker } from "@/components/chat/emoji-picker";
import { Files } from "@/components/chat/files";
import { MessageText } from "@/components/chat/message-text";
import { Face, ICON_BUTTON } from "@/components/chat/parts";
import { PollCard } from "@/components/chat/poll";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { callChat } from "@/lib/chat/api";
import { usedEmoji, useRecentEmoji } from "@/lib/chat/recent-emoji";
import { fullTime, timeOf } from "@/lib/chat/show";
import { decode, encode, onlyEmoji } from "@/lib/chat/text";
import type { Message } from "@/lib/chat/types";
import { relativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";

export type MessageActions = {
  /** null where threads don't open, as inside one. */
  onReply: ((m: Message) => void) | null;
  onReact: (m: Message, emoji: string) => void;
  onDelete: (m: Message) => void;
  onTask: ((m: Message) => void) | null;
  onUnread: ((m: Message) => void) | null;
  /** null before migration 0045. */
  onPin: ((m: Message) => void) | null;
  onEdit: (id: string | null) => void;
};

export const MessageItem = memo(function MessageItem({
  m,
  first,
  marked = false,
  editing = false,
  canWrite,
  canDelete,
  taggable,
  actions,
}: {
  m: Message;
  /** Shows who wrote it; those right after by the same person don't. */
  first: boolean;
  marked?: boolean;
  editing?: boolean;
  canWrite: boolean;
  canDelete: boolean;
  taggable: string[];
  actions: MessageActions;
}) {
  const { me, nameOf, base } = useChat();
  const [menu, setMenu] = useState(false);
  const recent = useRecentEmoji();

  if (m.kind === "system")
    return (
      <p data-message={m.id} className="px-6 py-1.5 text-center text-xs text-muted-foreground">
        <span className="font-medium text-secondary-foreground">{nameOf(m.author_id)}</span> {decode(m.body, nameOf)}
      </p>
    );

  const own = m.author_id === me;
  const gone = !!m.deleted_at;
  /** Meant for the reader in particular. */
  const named = m.mentions_all || m.mentions.includes(me);
  const copy = (text: string, done: string) =>
    navigator.clipboard.writeText(text).then(() => toast(done), () => toast.error("Couldn't copy that."));
  const href = `${base}/${m.channel_id}?${m.thread_id ? `thread=${m.thread_id}&` : ""}m=${m.id}`;

  const emojiOnly = m.files.length === 0 && !m.poll && onlyEmoji(m.body);
  const quick = recent.slice(0, 4);
  const react = (e: string) => {
    usedEmoji(e);
    actions.onReact(m, e);
  };
  const time = (
    <time dateTime={m.created_at} title={fullTime(m.created_at)} className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
      {timeOf(m.created_at)}
    </time>
  );

  return (
    <article
      data-message={m.id}
      aria-label={`${nameOf(m.author_id)}, ${fullTime(m.created_at)}`}
      className={cn("group/message flex gap-2.5 px-3 py-px md:px-5", own && "flex-row-reverse", first && "mt-3.5")}
    >
      {!own && <div className="w-8 shrink-0">{first && <Face id={m.author_id} className="size-8 text-xs" />}</div>}
      <div className={cn("flex min-w-0 flex-col", own ? "items-end" : "items-start", editing ? "flex-1" : "max-w-[min(38rem,88%)]")}>
        {first && (
          <p className="mb-1 flex max-w-full items-baseline gap-2 px-0.5">
            {own ? <span className="sr-only">You</span> : <span className="truncate text-[13px] font-semibold">{nameOf(m.author_id)}</span>}
            {time}
          </p>
        )}
        {m.pinned_at && (
          <p className="mb-0.5 flex items-center gap-1 px-0.5 text-[11px] font-medium text-accent-foreground">
            <Pin className="size-3" /> Pinned{m.pinned_by && ` by ${m.pinned_by === me ? "you" : nameOf(m.pinned_by)}`}
          </p>
        )}
        <div className={cn("relative max-w-full", editing && "w-full")}>
          {gone ? (
            <p className="rounded-2xl border border-dashed px-3.5 py-2 text-sm text-muted-foreground italic">This message was deleted.</p>
          ) : editing ? (
            <EditBox m={m} taggable={taggable} onClose={() => actions.onEdit(null)} />
          ) : (
            <div
              className={cn(
                "space-y-1.5 transition-shadow duration-700",
                !emojiOnly && "rounded-2xl border px-3.5 py-2",
                !emojiOnly &&
                  (own
                    ? "border-brand/20 bg-accent [&_.tm-mention]:bg-card"
                    : named
                      ? "border-warning/35 bg-warning-muted"
                      : "bg-card"),
                // The corner towards whoever said it.
                !emojiOnly && (own ? "rounded-tr-md" : "rounded-tl-md"),
                marked && "ring-3 ring-ring/50",
              )}
            >
              {m.body && (
                // Nothing but a link to a record: its card says it all, once it's there.
                <div className={cn(/^\s*https?:\/\/\S+\s*$/.test(m.body) && "has-[+[data-record]]:hidden")}>
                  <MessageText body={m.body} />
                </div>
              )}
              {m.poll && <PollCard m={m} poll={m.poll} canWrite={canWrite} canClose={own || canDelete} />}
              <LinkCards body={m.body} />
              {m.files.length > 0 && <Files files={m.files} />}
              {m.edited_at && (
                <span title={fullTime(m.edited_at)} className="block text-[11px] leading-none text-muted-foreground">(edited)</span>
              )}
            </div>
          )}
          {!gone && !editing && (
            <div
              className={cn(
                "absolute -top-5 z-10 flex rounded-lg border bg-card p-0.5 shadow-md transition-opacity",
                own ? "right-2" : "left-2",
                // On a touch screen the menu has it all, and is always there.
                own ? "pointer-coarse:right-full" : "pointer-coarse:left-full",
                "pointer-coarse:top-0 pointer-coarse:border-transparent pointer-coarse:bg-transparent pointer-coarse:shadow-none",
                menu ? "opacity-100" : "pointer-events-none opacity-0 group-focus-within/message:pointer-events-auto group-focus-within/message:opacity-100 group-hover/message:pointer-events-auto group-hover/message:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:opacity-60",
              )}
            >
              {canWrite && (
                <div className="flex pointer-coarse:hidden">
                  {quick.map((e) => (
                    <button key={e} type="button" aria-label={`React with ${e}`} onClick={() => react(e)} className={cn(ICON_BUTTON, "text-[17px] hover:scale-115 motion-reduce:hover:scale-100")}>
                      {e}
                    </button>
                  ))}
                  <EmojiPicker onPick={(e) => actions.onReact(m, e)} />
                  {actions.onReply && (
                    <button type="button" aria-label="Reply in thread" title="Reply in thread" onClick={() => actions.onReply?.(m)} className={ICON_BUTTON}>
                      <MessageSquareReply className="size-4" />
                    </button>
                  )}
                </div>
              )}
              <DropdownMenu open={menu} onOpenChange={setMenu}>
                <DropdownMenuTrigger asChild>
                  <button type="button" aria-label="More actions" title="More actions" className={ICON_BUTTON}>
                    <MoreHorizontal className="size-4" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align={own ? "end" : "start"} className="w-52">
                  {canWrite && (
                    <div className="hidden justify-between px-1 pb-1 pointer-coarse:flex">
                      {quick.map((e) => (
                        <DropdownMenuItem key={e} aria-label={`React with ${e}`} onSelect={() => react(e)} className="text-xl">
                          {e}
                        </DropdownMenuItem>
                      ))}
                    </div>
                  )}
                  {canWrite && actions.onReply && (
                    <DropdownMenuItem onSelect={() => actions.onReply?.(m)}>
                      <MessageSquareReply /> Reply in thread
                    </DropdownMenuItem>
                  )}
                  {actions.onTask && (
                    <DropdownMenuItem onSelect={() => actions.onTask?.(m)}>
                      <CheckSquare /> Create a task
                    </DropdownMenuItem>
                  )}
                  {canWrite && actions.onPin && (
                    <DropdownMenuItem onSelect={() => actions.onPin?.(m)}>
                      {m.pinned_at ? <PinOff /> : <Pin />} {m.pinned_at ? "Unpin" : "Pin"}
                    </DropdownMenuItem>
                  )}
                  {actions.onUnread && (
                    <DropdownMenuItem onSelect={() => actions.onUnread?.(m)}>
                      <MailOpen /> Mark as unread
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onSelect={() => copy(window.location.origin + href, "Link copied")}>
                    <Link2 /> Copy link
                  </DropdownMenuItem>
                  {m.body && (
                    <DropdownMenuItem onSelect={() => copy(decode(m.body, nameOf), "Text copied")}>
                      <Copy /> Copy text
                    </DropdownMenuItem>
                  )}
                  {canWrite && (own || canDelete) && <DropdownMenuSeparator />}
                  {canWrite && own && !m.poll && (
                    <DropdownMenuItem onSelect={() => actions.onEdit(m.id)}>
                      <Pencil /> Edit
                    </DropdownMenuItem>
                  )}
                  {canWrite && (own || canDelete) && (
                    <DropdownMenuItem variant="destructive" onSelect={() => actions.onDelete(m)}>
                      <Trash2 /> Delete
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}
        </div>
        {m.reactions.length > 0 && <Reactions m={m} canWrite={canWrite} onReact={actions.onReact} />}
        {actions.onReply && m.reply_count > 0 && (
          <button
            type="button"
            onClick={() => actions.onReply?.(m)}
            className="mt-1 flex items-center gap-1.5 rounded-full px-2 py-1 text-xs transition hover:bg-accent"
          >
            <MessageSquareReply className="size-3.5 text-primary" />
            <span className="font-semibold text-accent-foreground">
              {m.reply_count} {m.reply_count === 1 ? "reply" : "replies"}
            </span>
            {m.last_reply_at && <span className="text-muted-foreground">last {relativeTime(m.last_reply_at)}</span>}
          </button>
        )}
      </div>
      {/* Those after the first tell their time when pointed at. */}
      {!first && !editing && <span className="self-center opacity-0 transition-opacity group-hover/message:opacity-100 pointer-coarse:hidden">{time}</span>}
    </article>
  );
});

function Reactions({ m, canWrite, onReact }: { m: Message; canWrite: boolean; onReact: MessageActions["onReact"] }) {
  const { me, nameOf } = useChat();
  const by = new Map<string, string[]>();
  for (const r of m.reactions) by.set(r.emoji, [...(by.get(r.emoji) ?? []), r.user_id]);
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {[...by].map(([emoji, who]) => (
        <button
          key={emoji}
          type="button"
          disabled={!canWrite}
          aria-pressed={who.includes(me)}
          title={who.map((id) => (id === me ? "You" : nameOf(id))).join(", ")}
          onClick={() => onReact(m, emoji)}
          className={cn(
            "flex h-7 items-center gap-1 rounded-full border bg-card px-2 text-xs font-semibold tabular-nums transition enabled:hover:border-border-strong enabled:active:scale-95",
            who.includes(me) && "border-primary/50 bg-accent text-accent-foreground",
          )}
        >
          <span className="text-base leading-none">{emoji}</span> {who.length}
        </button>
      ))}
    </div>
  );
}

function EditBox({ m, taggable, onClose }: { m: Message; taggable: string[]; onClose: () => void }) {
  const { nameOf, people } = useChat();
  const [text, setText] = useState(() => decode(m.body, nameOf));
  const [saving, setSaving] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  async function save() {
    if (saving) return;
    const { body } = encode(text, people.map((p) => ({ id: p.id, name: nameOf(p.id) })));
    if (body === m.body) return onClose();
    setSaving(true);
    const { error } = await callChat("edit_chat_message", { p_message: m.id, p_body: body });
    setSaving(false);
    if (error) toast.error(error);
    else onClose();
  }
  return (
    <div className="rounded-2xl border border-primary/50 bg-card p-2.5">
      <ChatInput
        boxRef={box}
        value={text}
        onChange={setText}
        onEnter={save}
        taggable={taggable}
        aria-label="Edit the message"
        autoFocus
        onFocus={(e) => e.target.setSelectionRange(e.target.value.length, e.target.value.length)}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          onClose();
        }}
      />
      <div className="mt-2 flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
        <Button size="sm" onClick={save} disabled={saving || (!text.trim() && m.files.length === 0)}>Save</Button>
      </div>
    </div>
  );
}
