"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Clock, File as FileIcon, Loader2, Paperclip, SendHorizontal, Smile, X } from "lucide-react";
import { toast } from "sonner";
import { LinkCards, RecordButton, RecordPicker } from "@/components/chat/cards";
import { ChatLink, useChat } from "@/components/chat/chat-context";
import { EmojiPicker, useEmoji } from "@/components/chat/emoji-picker";
import { Face, ICON_BUTTON } from "@/components/chat/parts";
import { NewPollDialog, PollButton } from "@/components/chat/poll";
import { SendLater, whenSent } from "@/components/chat/scheduled";
import { canRecord, Recorder, VoiceButton, type Recorded } from "@/components/chat/voice";
import { callChat, chatKeys, isPicture, MAX_FILE, MAX_FILES, removeChatFiles, uploadChatFile } from "@/lib/chat/api";
import { sendMessage } from "@/lib/chat/outbox";
import { usedEmoji, useSkinTone } from "@/lib/chat/recent-emoji";
import { encode, EVERYONE } from "@/lib/chat/text";
import type { ChatFile } from "@/lib/chat/types";
import { fileSize } from "@/lib/chat/show";
import { cn } from "@/lib/utils";

const TYPING = /(?:^|[^\p{L}\p{N}._-])@([^@\n]{0,40})$/u;
/** ":" and the start of an emoji's name; a second ":" ends it. */
const EMOJI = /(?:^|\s):([a-z0-9_+-]{2,40})(:?)$/i;
type Choice = { key: string; name: string; text: string; note?: string; face?: string | null; char?: string };

/** The text box of chat: "@" lists people, ":" emoji, Enter sends, Shift+Enter starts a line. */
export function ChatInput({
  boxRef,
  value,
  onChange,
  onEnter,
  onKeyDown,
  taggable,
  everyone = true,
  className,
  ...props
}: Omit<React.ComponentProps<"textarea">, "onChange" | "value"> & {
  boxRef: React.RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (text: string) => void;
  onEnter: () => void;
  /** Who can be tagged here. */
  taggable: string[];
  /** Whether they can all be tagged at once. */
  everyone?: boolean;
}) {
  const { nameOf, me } = useChat();
  const listId = useId();
  /** What's being typed after "@" or ":". */
  const [typed, setTyped] = useState<{ sign: "@" | ":"; query: string } | null>(null);
  const [active, setActive] = useState(0);
  const emoji = useEmoji(typed?.sign === ":");
  const tone = useSkinTone();

  const q = typed?.query.toLowerCase() ?? "";
  const found: Choice[] =
    typed === null
      ? []
      : typed.sign === ":"
        ? (emoji?.findEmoji(q, 7) ?? []).map((e) => {
            const char = emoji!.toned(e, tone);
            return { key: e.char, name: `:${e.name}:`, text: char, char };
          })
        : [
            ...taggable.filter((id) => id !== me).map((id): Choice => ({ key: id, name: nameOf(id), text: `@${nameOf(id)}`, face: id })),
            ...(everyone ? [{ key: "all", name: EVERYONE, text: `@${EVERYONE}`, note: "Everyone here", face: null }] : []),
          ]
            .filter((p) => p.name.toLowerCase().includes(q))
            .sort((a, b) => +b.name.toLowerCase().startsWith(q) - +a.name.toLowerCase().startsWith(q))
            .slice(0, 7);
  const open = found.length > 0;
  const current = Math.min(active, found.length - 1);

  function look() {
    const el = boxRef.current;
    if (!el || el.selectionStart !== el.selectionEnd) return setTyped(null);
    const before = el.value.slice(0, el.selectionStart);
    const person = TYPING.exec(before)?.[1];
    const [, name, end] = (person === undefined && EMOJI.exec(before)) || [];
    // Written out in full, as :tada:
    const whole = end && emoji?.emojiNamed(name.toLowerCase());
    if (whole) {
      setTyped(null);
      return replaceText(el, before.length - name.length - 2, before.length, emoji!.toned(whole, tone));
    }
    const next = person !== undefined ? ({ sign: "@", query: person } as const) : name && !end ? ({ sign: ":", query: name } as const) : null;
    if (next?.query !== typed?.query) setActive(0);
    setTyped(next);
  }
  function pick(choice: Choice) {
    const el = boxRef.current;
    if (!el || !typed) return;
    const caret = el.selectionStart;
    if (choice.char) usedEmoji(choice.char);
    replaceText(el, caret - typed.query.length - 1, caret, `${choice.text} `);
    setTyped(null);
  }
  function wrap(mark: string) {
    const el = boxRef.current;
    if (!el) return;
    const { selectionStart: from, selectionEnd: to } = el;
    replaceText(el, from, to, `${mark}${el.value.slice(from, to)}${mark}`);
    if (from === to) el.setSelectionRange(from + 1, from + 1);
  }

  return (
    <div className="relative">
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label={typed?.sign === ":" ? "Emoji" : "People to tag"}
          className="absolute bottom-full left-0 z-30 mb-2 w-72 max-w-full rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg"
        >
          {found.map((p, i) => (
            <li
              key={p.key}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === current}
              // Before the text box loses focus.
              onPointerDown={(e) => {
                e.preventDefault();
                pick(p);
              }}
              onPointerEnter={() => setActive(i)}
              className={cn("flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px]", i === current && "bg-accent text-accent-foreground")}
            >
              {p.face ? <Face id={p.face} /> : <span className="flex size-5 items-center justify-center font-semibold">{p.char ? <span className="text-lg">{p.char}</span> : "@"}</span>}
              <span className="truncate">{p.name}</span>
              {p.note && <span className="ml-auto text-xs text-muted-foreground">{p.note}</span>}
            </li>
          ))}
        </ul>
      )}
      <textarea
        {...props}
        ref={boxRef}
        rows={1}
        value={value}
        maxLength={11_000}
        onChange={(e) => onChange(e.target.value)}
        aria-autocomplete="list"
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${current}` : undefined}
        onInput={look}
        onClick={look}
        onBlur={() => setTyped(null)}
        onKeyUp={(e) => {
          if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) look();
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          const mod = e.metaKey || e.ctrlKey;
          if (open && !mod && ["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(e.key)) {
            if (e.key === "ArrowDown") setActive((current + 1) % found.length);
            else if (e.key === "ArrowUp") setActive((current - 1 + found.length) % found.length);
            else if (e.key === "Escape") setTyped(null);
            else pick(found[current]);
            e.stopPropagation();
          } else if (e.key === "Enter" && !e.shiftKey && !e.altKey) onEnter();
          else if (mod && !e.shiftKey && e.key === "b") wrap("*");
          else if (mod && !e.shiftKey && e.key === "i") wrap("_");
          else return onKeyDown?.(e);
          e.preventDefault();
        }}
        className={cn(
          "field-sizing-content block max-h-60 min-h-6 w-full resize-none bg-transparent text-base leading-6 outline-none placeholder:text-muted-foreground md:text-sm md:leading-6",
          className,
        )}
      />
    </div>
  );
}

/** Changes the text as typing would, so that undo and React both notice. */
export function replaceText(el: HTMLTextAreaElement, from: number, to: number, text: string) {
  el.focus();
  el.setSelectionRange(from, to);
  if (!document.execCommand("insertText", false, text)) {
    el.setRangeText(text, from, to, "end");
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

type Upload = { key: string; name: string; size: number; picture: string | null; done: ChatFile | null };

export function Composer({
  channelId,
  threadId = null,
  placeholder,
  taggable,
  onTyping,
  onSent,
  onEditLast,
  dropRef,
}: {
  channelId: string;
  threadId?: string | null;
  placeholder: string;
  taggable: string[];
  onTyping?: () => void;
  onSent?: () => void;
  /** The up arrow in an empty box. */
  onEditLast?: () => void;
  /** Files dropped anywhere in here are attached. */
  dropRef: React.RefObject<HTMLElement | null>;
}) {
  const { orgId, me, people, nameOf, base, scheduled } = useChat();
  const qc = useQueryClient();
  /** Migration 0045 is there. */
  const more = scheduled !== null;
  const waiting = scheduled?.filter((s) => s.channel_id === channelId && s.thread_id === threadId).length ?? 0;
  const draftKey = `chat-draft:${threadId ?? channelId}`;
  const [text, setText] = useState(() => localStorage.getItem(draftKey) ?? "");
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [over, setOver] = useState(false);
  const [making, setMaking] = useState<"voice" | "poll" | "record" | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const uploading = uploads.some((u) => !u.done);
  const canSend = !uploading && (text.trim() !== "" || uploads.length > 0);

  useEffect(() => {
    // Not on a phone, where it would open the keyboard.
    if (window.matchMedia("(pointer: fine)").matches) box.current?.focus();
  }, []);

  function write(next: string) {
    setText(next);
    if (next) localStorage.setItem(draftKey, next);
    else localStorage.removeItem(draftKey);
    if (next.trim()) onTyping?.();
  }

  function attach(files: File[]) {
    const room = MAX_FILES - uploads.length;
    if (files.length > room) toast.error(`A message holds up to ${MAX_FILES} files.`);
    for (const file of files.slice(0, room)) {
      if (file.size > MAX_FILE) {
        toast.error(`${file.name} is larger than 25 MB.`);
        continue;
      }
      const key = crypto.randomUUID();
      setUploads((u) => [...u, { key, name: file.name, size: file.size, picture: isPicture(file.type) ? URL.createObjectURL(file) : null, done: null }]);
      uploadChatFile(orgId, channelId, me, file).then(
        (done) => setUploads((u) => u.map((x) => (x.key === key ? { ...x, done } : x))),
        () => {
          toast.error(`${file.name} couldn't be uploaded.`);
          setUploads((u) => u.filter((x) => x.key !== key));
        },
      );
    }
    box.current?.focus();
  }
  const latest = useRef(attach);
  useEffect(() => {
    latest.current = attach;
  });
  useEffect(() => {
    const area = dropRef.current;
    if (!area) return;
    const files = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
    const drag = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault();
      setOver(true);
    };
    const leave = (e: DragEvent) => {
      if (!area.contains(e.relatedTarget as Node | null)) setOver(false);
    };
    const drop = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault();
      setOver(false);
      latest.current([...(e.dataTransfer?.files ?? [])]);
    };
    area.addEventListener("dragover", drag);
    area.addEventListener("dragleave", leave);
    area.addEventListener("drop", drop);
    return () => {
      area.removeEventListener("dragover", drag);
      area.removeEventListener("dragleave", leave);
      area.removeEventListener("drop", drop);
    };
  }, [dropRef]);

  const coded = () => encode(text, people.map((p) => ({ id: p.id, name: nameOf(p.id) })));
  function empty() {
    write("");
    uploads.forEach((u) => u.picture && URL.revokeObjectURL(u.picture));
    setUploads([]);
  }
  function send() {
    if (!canSend) return;
    sendMessage(qc, { channelId, threadId, ...coded(), files: uploads.flatMap((u) => u.done ?? []) });
    empty();
    onSent?.();
  }
  async function sendLater(at: Date) {
    if (!canSend) return;
    const { body, mentions, all } = coded();
    const { error } = await callChat("schedule_chat_message", {
      p_channel: channelId,
      p_id: crypto.randomUUID(),
      p_body: body,
      p_at: at.toISOString(),
      p_thread: threadId,
      p_mentions: mentions,
      p_all: all,
      p_files: uploads.flatMap((u) => u.done ?? []),
    });
    if (error) return void toast.error(error);
    empty();
    toast.success(`Goes out ${whenSent(at)}`);
    void qc.invalidateQueries({ queryKey: chatKeys.scheduled(orgId) });
  }
  async function sendVoice({ file, seconds, peaks }: Recorded) {
    const done = await uploadChatFile(orgId, channelId, me, file, { seconds, peaks });
    sendMessage(qc, { channelId, threadId, body: "", mentions: [], all: false, files: [done] });
    onSent?.();
  }
  function insert(piece: string) {
    const el = box.current;
    if (!el) return;
    const before = el.value.slice(0, el.selectionStart);
    replaceText(el, el.selectionStart, el.selectionEnd, `${before && !/\s$/.test(before) ? " " : ""}${piece} `);
  }

  return (
    <div className="shrink-0 px-3 pb-1 md:px-5">
      {waiting > 0 && (
        <ChatLink href={`${base}/scheduled`} className="mb-1.5 flex w-fit items-center gap-1.5 rounded-full px-2 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-accent-foreground">
          <Clock className="size-3.5" /> {waiting === 1 ? "1 message goes" : `${waiting} messages go`} out here later
        </ChatLink>
      )}
      <div
        className={cn(
          "rounded-2xl border bg-card px-3 pt-2.5 pb-1.5 shadow-sm transition focus-within:border-brand/60 focus-within:ring-3 focus-within:ring-brand/15",
          over && "border-brand ring-3 ring-brand/25",
        )}
      >
        {making === "voice" && <Recorder onSend={sendVoice} onClose={() => setMaking(null)} />}
        <div hidden={making === "voice"}>
        {uploads.length > 0 && (
          <ul className="mb-2 flex flex-wrap gap-2">
            {uploads.map((u) => (
              <li key={u.key} className="flex max-w-56 items-center gap-2 rounded-lg border bg-muted py-1 pr-1 pl-2 text-xs">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {u.picture && <img src={u.picture} alt="" className={cn("size-10 shrink-0 rounded-md object-cover", !u.done && "opacity-50")} />}
                {!u.done ? <Loader2 aria-label="Uploading" className="size-3.5 shrink-0 animate-spin" /> : !u.picture && <FileIcon className="size-3.5 shrink-0" />}
                <span className="truncate">{u.name}</span>
                <span className="shrink-0 text-muted-foreground">{fileSize(u.size)}</span>
                {u.done && (
                  <button
                    type="button"
                    aria-label={`Remove ${u.name}`}
                    onClick={() => {
                      setUploads((all) => all.filter((x) => x.key !== u.key));
                      void removeChatFiles([u.done!.path]);
                    }}
                    className="rounded p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {/* What a record will look like once it's sent. */}
        {text.includes("://") && <div className="mb-2 space-y-1.5 empty:hidden"><LinkCards body={encode(text, []).body} web={false} /></div>}
        <ChatInput
          boxRef={box}
          value={text}
          onChange={write}
          onEnter={send}
          taggable={taggable}
          placeholder={over ? "Drop to attach" : placeholder}
          aria-label={placeholder}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp" && text === "" && onEditLast) {
              e.preventDefault();
              onEditLast();
            }
          }}
          onPaste={(e) => {
            // Copied from a table or a page, there's text as well: that's what was meant.
            const files = [...e.clipboardData.files];
            if (files.length === 0 || e.clipboardData.types.includes("text/plain")) return;
            e.preventDefault();
            attach(files);
          }}
        />
        <div className="mt-1 -ml-1.5 flex items-center gap-0.5">
          <button type="button" aria-label="Attach files" title="Attach files" onClick={() => picker.current?.click()} className={ICON_BUTTON}>
            <Paperclip className="size-4" />
          </button>
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              attach([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
          <EmojiPicker
            align="start"
            onPick={(emoji) => {
              const el = box.current;
              if (el) replaceText(el, el.selectionStart, el.selectionEnd, emoji);
            }}
          >
            <button type="button" aria-label="Add an emoji" title="Add an emoji" className={ICON_BUTTON}>
              <Smile className="size-4" />
            </button>
          </EmojiPicker>
          <RecordButton onClick={() => setMaking("record")} />
          {more && <PollButton onClick={() => setMaking("poll")} />}
          {more && canRecord() && <VoiceButton onClick={() => setMaking("voice")} />}
          <span className="ml-2 truncate text-[11px] text-muted-foreground max-md:hidden">
            {text && "*bold*  _italic_  ~strike~  `code`  :emoji:"}
          </span>
          <button
            type="button"
            aria-label="Send"
            title="Send"
            disabled={!canSend}
            // Keeps the phone's keyboard open.
            onPointerDown={(e) => e.preventDefault()}
            onClick={send}
            className={cn(
              "ml-auto inline-flex h-8 w-9 shrink-0 items-center justify-center bg-primary-solid text-white transition hover:bg-primary-solid-hover disabled:bg-secondary disabled:text-muted-foreground",
              more ? "rounded-l-lg" : "rounded-lg",
            )}
          >
            <SendHorizontal className="size-4" />
          </button>
          {more && <SendLater disabled={!canSend} onPick={sendLater} />}
        </div>
        </div>
      </div>
      {making === "record" && <RecordPicker onPick={(url) => requestAnimationFrame(() => insert(url))} onClose={() => setMaking(null)} />}
      {making === "poll" && (
        <NewPollDialog
          onClose={() => setMaking(null)}
          onSend={(question, poll) => {
            sendMessage(qc, { channelId, threadId, body: question, mentions: [], all: false, files: [], poll });
            onSent?.();
          }}
        />
      )}
    </div>
  );
}
