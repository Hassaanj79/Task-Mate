"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { AtSign, BookOpen, CircleCheck, File as FileIcon, Loader2, Lock, MessageSquareText, Paperclip, Plus, SendHorizontal, Smile, X } from "lucide-react";
import { toast } from "sonner";
import { ChatInput, replaceText } from "@/components/chat/composer";
import { useChat } from "@/components/chat/chat-context";
import { EmojiPicker } from "@/components/chat/emoji-picker";
import { ICON_BUTTON } from "@/components/chat/parts";
import { ArticleCard } from "@/components/support/article-card";
import { ActionChips, MacroForm } from "@/components/support/macros";
import { useArticles, useMacros, useTeam } from "@/components/support/parts";
import { useSupport } from "@/components/support/support-context";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { encode } from "@/lib/chat/text";
import { articleAt, liftArticles, splitArticles } from "@/lib/support/article-links";
import { uploadAsTeam, supportKeys, type ArticleRow, type SupportContact } from "@/lib/support/api";
import { ACTIONS, addActions, ends, fillIn, forAnyone, valuesOf } from "@/lib/support/macros";
import type { Conversation, Macro, MacroAction, Site, SupportFile, Visitor } from "@/lib/support/types";
import { ACCEPT, MAX_FILE } from "@/lib/support/visitor";
import { cn } from "@/lib/utils";

/** `typed` is what was in the box; `body` is how it's saved. */
export type Draft = { typed: string; body: string; note: boolean; mentions: string[]; files: SupportFile[]; close: boolean; actions: MacroAction[] };
export const draftKey = (id: string) => `support-draft:${id}`;
const MAX_FILES = 5;
/** "/" and the start of a macro's name. */
const SLASH = /(?:^|\s)\/([^\n/]{0,40})$/;
const noteOf = (m: Macro) => m.body || (m.actions ?? []).map((a) => ACTIONS[a.type]).join(", ");
type Upload = { key: string; name: string; done: SupportFile | null };

export function Composer({ conversation: c, visitor, contact, site, dropRef, onSend, onTyping }: {
  conversation: Conversation;
  visitor: Visitor;
  contact: SupportContact | null;
  site: Site | undefined;
  /** Files dropped anywhere in here are attached. */
  dropRef: React.RefObject<HTMLElement | null>;
  onSend: (draft: Draft) => void;
  onTyping: () => void;
}) {
  const { orgId, base } = useSupport();
  const { me, nameOf, people } = useChat();
  const qc = useQueryClient();
  const team = useTeam();
  const [note, setNote] = useState(false);
  const [text, setText] = useState(() => localStorage.getItem(draftKey(c.id)) ?? "");
  const [uploads, setUploads] = useState<Upload[]>([]);
  // What macros do once this is sent.
  const [actions, setActions] = useState<MacroAction[]>([]);
  // Details a macro asked for that nobody knows.
  const [gaps, setGaps] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  // Articles go along as cards. They're saved as links, below the text.
  const [links, setLinks] = useState<string[]>([]);
  const [slash, setSlash] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const told = useRef(0);
  const macros = useMacros();
  const q = slash?.toLowerCase().trim() ?? "";
  const found = slash === null ? [] : (macros.data ?? []).filter((r) => `${r.title} ${r.body}`.toLowerCase().includes(q)).sort((a, b) => +b.title.toLowerCase().startsWith(q) - +a.title.toLowerCase().startsWith(q)).slice(0, 7);
  const current = Math.min(active, found.length - 1);
  const uploading = uploads.some((u) => !u.done);
  const empty = text.trim() === "" && uploads.length === 0 && links.length === 0;
  const canSend = !uploading && (!empty || actions.length > 0);
  const end = actions.find(ends)?.type;
  const reachable = !!visitor.email;
  const [lifted, setLifted] = useState(false);
  const all = useArticles();
  const articles = (all.data ?? []).filter((a) => a.published);
  const whole = (words: string) => [words, ...links].filter(Boolean).join("\n");
  const { cards } = splitArticles(whole(text), articles, window.location.origin);
  const draft = whole(text);
  useEffect(() => {
    if (draft) localStorage.setItem(draftKey(c.id), draft);
    else localStorage.removeItem(draftKey(c.id));
  }, [draft, c.id]);
  if (all.data && !lifted) {
    // What was written earlier has them as links.
    setLifted(true);
    const earlier = liftArticles(text, articles, window.location.origin);
    if (earlier.links.length) {
      setText(earlier.text);
      setLinks((l) => [...l, ...earlier.links]);
    }
  }

  useEffect(() => {
    if (window.matchMedia("(pointer: fine)").matches) box.current?.focus();
  }, []);

  /** One card per article. */
  function addLinks(urls: string[]) {
    const has = new Set(cards.map((x) => x.article.id));
    setLinks([...links, ...urls.filter((u) => {
      const id = articleAt(u, articles, window.location.origin)?.id;
      if (!id || has.has(id)) return false;
      has.add(id);
      return true;
    })]);
    box.current?.focus();
  }
  function write(next: string) {
    setText(next);
    const el = box.current;
    setSlash(el && el.selectionStart === el.selectionEnd ? (SLASH.exec(next.slice(0, el.selectionStart))?.[1] ?? null) : null);
    setActive(0);
    // Notes stay a secret.
    if (next.trim() && !note && Date.now() - told.current > 2_500) {
      told.current = Date.now();
      onTyping();
    }
  }
  function fill(macro: Macro) {
    const el = box.current;
    if (!el) return;
    const values = valuesOf({ visitor, contact, site, me, nameOf });
    const filled = fillIn(macro.body, values);
    const { text: words, links: cited } = liftArticles(filled.text, articles, window.location.origin);
    const caret = el.selectionStart;
    replaceText(el, slash === null ? caret : caret - slash.length - 1, el.selectionEnd, words);
    if (cited.length) addLinks(cited);
    setActions(addActions(actions, (macro.actions ?? []).map((a) => (a.type === "note" ? { ...a, text: fillIn(a.text, values).text } : a))));
    setGaps([...new Set([...gaps, ...filled.gaps])]);
    if (filled.gaps.length) toast.warning(`Not known about them: ${filled.gaps.join(", ")}. Write it yourself or take it out.`);
    if (filled.secret && !note && !visitor.email_ok && !visitor.external_id) toast.warning("This has details from the CRM, and their address isn't confirmed. Make sure it's them before you send it.");
    setSlash(null);
  }
  function insert(piece: string) {
    const el = box.current;
    if (!el) return;
    const before = el.value.slice(0, el.selectionStart);
    replaceText(el, el.selectionStart, el.selectionEnd, `${before && !/\s$/.test(before) ? " " : ""}${piece} `);
  }
  function attach(files: File[]) {
    if (files.length > MAX_FILES - uploads.length) toast.error(`A message holds up to ${MAX_FILES} files.`);
    for (const file of files.slice(0, MAX_FILES - uploads.length)) {
      if (file.size > MAX_FILE) {
        toast.error(`${file.name} is larger than 10 MB.`);
        continue;
      }
      const key = crypto.randomUUID();
      setUploads((u) => [...u, { key, name: file.name, done: null }]);
      uploadAsTeam(orgId, me, file).then(
        (done) => setUploads((u) => u.map((x) => (x.key === key ? { ...x, done } : x))),
        (e: unknown) => {
          toast.error(e instanceof Error ? e.message : `${file.name} couldn't be uploaded.`);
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
    const has = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
    const over = (e: DragEvent) => has(e) && e.preventDefault();
    const drop = (e: DragEvent) => {
      if (!has(e)) return;
      e.preventDefault();
      latest.current([...(e.dataTransfer?.files ?? [])]);
    };
    area.addEventListener("dragover", over);
    area.addEventListener("drop", drop);
    return () => {
      area.removeEventListener("dragover", over);
      area.removeEventListener("drop", drop);
    };
  }, [dropRef]);

  function send(close = false, anyway = false) {
    if (!canSend) return;
    const left = gaps.find((g) => text.includes(g));
    if (left && !anyway) {
      const el = box.current;
      const from = text.indexOf(left);
      el?.focus();
      el?.setSelectionRange(from, from + left.length);
      return void toast.error(`${left} isn't filled in yet.`, { action: { label: "Send anyway", onClick: () => latestSend.current(close, true) } });
    }
    const files = uploads.flatMap((u) => u.done ?? []);
    const coded = note ? encode(text, people.map((p) => ({ id: p.id, name: nameOf(p.id) }))) : { body: text.trim(), mentions: [] };
    onSend({ typed: whole(text), body: whole(coded.body), mentions: coded.mentions, note, files, close, actions: close && actions.length ? addActions(actions, [{ type: "close" }]) : actions });
    setText("");
    setLinks([]);
    setActions([]);
    setGaps([]);
    setSlash(null);
    setUploads([]);
    setNote(false);
    box.current?.focus();
  }

  const latestSend = useRef(send);
  useEffect(() => {
    latestSend.current = send;
  });

  const tab = (is: boolean, label: React.ReactNode) => (
    <button
      type="button" aria-pressed={note === is}
      onClick={() => {
        setNote(is);
        box.current?.focus();
      }}
      className={cn("flex h-7 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition", note === is ? "tone-strong" : "text-muted-foreground hover:bg-secondary hover:text-foreground")}
    >
      {label}
    </button>
  );

  return (
    <div data-tone={note ? "amber" : undefined} className="shrink-0 px-3 pb-3 md:px-5">
      <div className="mx-auto max-w-3xl">
        <div
          className={cn("relative rounded-xl border shadow-xs focus-within:ring-3 focus-within:ring-ring/15", note ? "tone-soft tone-border" : "bg-card focus-within:border-ring")}
          onKeyDownCapture={(e) => {
            if (found.length === 0 || e.nativeEvent.isComposing || !["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(e.key) || e.target !== box.current) return;
            e.preventDefault();
            e.stopPropagation();
            if (e.key === "ArrowDown") setActive((current + 1) % found.length);
            else if (e.key === "ArrowUp") setActive((current - 1 + found.length) % found.length);
            else if (e.key === "Escape") setSlash(null);
            else fill(found[current]);
          }}
        >
          {slash !== null && found.length > 0 && (
            <ul role="listbox" aria-label="Macros" className="absolute bottom-full left-0 z-30 mb-2 max-h-80 w-96 max-w-full overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg">
              {found.map((r, i) => (
                <li
                  key={r.id} role="option" aria-selected={i === current}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    fill(r);
                  }}
                  onPointerEnter={() => setActive(i)}
                  className={cn("cursor-pointer rounded-md px-2 py-1.5", i === current && "bg-accent text-accent-foreground")}
                >
                  <span className="block text-[13px] font-medium">{r.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">{noteOf(r)}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="flex items-center gap-1 px-2 pt-2">
            {tab(false, "Reply")}
            {tab(true, <><Lock className="size-3" /> Note</>)}
            <p className="ml-auto truncate pr-1 text-xs text-muted-foreground">
              {note ? "Only the team sees this" : reachable ? "They get an email if they've left" : "They see it when they're back on the website"}
            </p>
          </div>
          <div className="px-3 py-2 text-foreground">
            <ChatInput
              boxRef={box} value={text} onChange={write} onEnter={() => send()} everyone={false}
              taggable={note ? team.map((p) => p.id) : []}
              aria-label={note ? "Note for the team" : "Your answer"}
              placeholder={note ? "Write a note. Type @ to call in a colleague." : "Write an answer. Type / for a macro."}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  send(!note);
                }
              }}
              onPaste={(e) => {
                const pasted = e.clipboardData.getData("text/plain").trim();
                if (/^https?:\/\/\S+$/.test(pasted) && articleAt(pasted, articles, window.location.origin)) {
                  e.preventDefault();
                  return addLinks([pasted]);
                }
                const files = [...e.clipboardData.files];
                if (files.length === 0 || e.clipboardData.types.includes("text/plain")) return;
                e.preventDefault();
                attach(files);
              }}
              className="min-h-12"
            />
          </div>
          {cards.length > 0 && (
            <div className="flex max-h-56 flex-wrap gap-2 overflow-y-auto px-3 pb-2">
              {cards.map((x) => (
                <ArticleCard
                  key={x.article.id} {...x}
                  onRemove={() => {
                    if (links.includes(x.href)) setLinks(links.filter((u) => u !== x.href));
                    else write(text.split(/(\s+)/).filter((w) => w !== x.href).join("").trimStart());
                    box.current?.focus();
                  }}
                />
              ))}
            </div>
          )}
          {uploads.length > 0 && (
            <ul className="flex flex-wrap gap-2 px-3 pb-2">
              {uploads.map((u) => (
                <li key={u.key} className="flex max-w-56 items-center gap-2 rounded-lg border bg-card py-1 pr-1 pl-2 text-xs text-foreground">
                  {u.done ? <FileIcon className="size-3.5 shrink-0" /> : <Loader2 className="size-3.5 shrink-0 animate-spin" />}
                  <span className="truncate">{u.name}</span>
                  <button type="button" aria-label={`Remove ${u.name}`} onClick={() => setUploads((l) => l.filter((x) => x.key !== u.key))} className="rounded p-0.5 hover:bg-muted"><X className="size-3.5" /></button>
                </li>
              ))}
            </ul>
          )}
          {actions.length > 0 && (
            <div className="flex items-start gap-2 px-3 pb-2">
              <span className="shrink-0 text-xs leading-6 text-muted-foreground">{empty ? "Will do:" : note ? "With the note:" : "When you send:"}</span>
              <ActionChips actions={actions} onRemove={(i) => { setActions(actions.filter((_, at) => at !== i)); box.current?.focus(); }} />
            </div>
          )}
          <div className="flex items-center gap-0.5 px-2 pb-2">
            <button type="button" aria-label="Attach files" title="Attach files" onClick={() => picker.current?.click()} className={ICON_BUTTON}><Paperclip className="size-4" /></button>
            <input
              ref={picker} type="file" multiple hidden accept={ACCEPT}
              onChange={(e) => {
                attach([...(e.target.files ?? [])]);
                e.target.value = "";
              }}
            />
            <EmojiPicker label="Emoji" align="start" onPick={insert}>
              <button type="button" aria-label="Emoji" title="Emoji" className={ICON_BUTTON}><Smile className="size-4" /></button>
            </EmojiPicker>
            <Choose
              label="Macros" icon={<MessageSquareText className="size-4" />} manage={`${base}/macros`} onOpen={() => void qc.invalidateQueries({ queryKey: supportKeys.macros(orgId) })}
              items={(macros.data ?? []).map((r) => ({ id: r.id, title: r.title, note: noteOf(r), pick: () => fill(r) }))}
              make={{ label: empty && !actions.length ? "New macro" : "Save this as a macro", pick: () => setSaving(true) }}
            />
            <button
              type="button" aria-label="Ping a teammate" title="Ping a teammate in a note" className={ICON_BUTTON}
              onClick={() => {
                // Names can only be picked in a note, so that comes first.
                flushSync(() => setNote(true));
                const el = box.current;
                if (el) replaceText(el, el.selectionStart, el.selectionEnd, /(^|\s)$/.test(el.value.slice(0, el.selectionStart)) ? "@" : " @");
              }}
            >
              <AtSign className="size-4" />
            </button>
            {site && <Articles site={site} manage={`${base}/articles`} onPick={(a) => addLinks([a.source_url ?? `${window.location.origin}/h/${site.key}/${a.id}`])} />}
            <div className="ml-auto flex items-center gap-1.5">
              {!note && !empty && !end && c.status !== "closed" && (
                <Button type="button" variant="ghost" size="sm" disabled={!canSend} onClick={() => send(true)} title="Send and close (⌘ Enter)"><CircleCheck /><span className="max-sm:sr-only">Send and close</span></Button>
              )}
              <Button type="button" size="sm" disabled={!canSend} onClick={() => send()}><SendHorizontal /> {empty && actions.length ? "Apply" : note ? "Add note" : end === "close" ? "Send and close" : end === "snooze" ? "Send and snooze" : "Send"}</Button>
            </div>
          </div>
        </div>
      </div>
      {saving && <MacroForm macro={null} start={{ body: forAnyone(whole(text), visitor.name), actions }} onClose={() => setSaving(false)} />}
    </div>
  );
}

function Articles({ site, manage, onPick }: { site: Site; manage: string; onPick: (a: ArticleRow) => void }) {
  const [wanted, setWanted] = useState(false);
  const articles = useArticles(wanted);
  return (
    <Choose
      label="Help articles" icon={<BookOpen className="size-4" />} manage={manage} onOpen={() => setWanted(true)}
      items={(articles.data ?? []).filter((a) => a.published && (!a.site_id || a.site_id === site.id)).map((a) => ({ id: a.id, title: a.title, note: a.summary, pick: () => onPick(a) }))}
    />
  );
}

function Choose({ label, icon, items, manage, make, onOpen }: {
  label: string;
  icon: React.ReactNode;
  items: { id: string; title: string; note: string; pick: () => void }[];
  manage: string;
  make?: { label: string; pick: () => void };
  onOpen: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) onOpen();
      }}
    >
      <PopoverTrigger asChild><button type="button" aria-label={label} title={label} className={ICON_BUTTON}>{icon}</button></PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-0" onCloseAutoFocus={(e) => e.preventDefault()}>
        <Command>
          <CommandInput placeholder={`Search ${label.toLowerCase()}`} />
          <CommandList>
            <CommandEmpty>Nothing here{items.length ? " by that name" : " yet"}.</CommandEmpty>
            {items.map((i) => (
              <CommandItem
                key={i.id} value={`${i.title} ${i.id}`}
                onSelect={() => {
                  setOpen(false);
                  i.pick();
                }}
              >
                <span className="min-w-0"><span className="block truncate">{i.title}</span>{i.note && <span className="block truncate text-xs text-muted-foreground">{i.note}</span>}</span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
        {make && (
          <button type="button" onClick={() => { setOpen(false); make.pick(); }} className="flex w-full items-center gap-1.5 border-t px-3 py-2 text-left text-xs font-medium hover:bg-muted"><Plus className="size-3.5" /> {make.label}</button>
        )}
        <Link href={manage} className="block border-t px-3 py-2 text-xs font-medium text-muted-foreground hover:text-foreground">Manage {label.toLowerCase()}</Link>
      </PopoverContent>
    </Popover>
  );
}
