"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { addDays, addHours, format, isToday, isTomorrow, nextMonday, set } from "date-fns";
import { ChevronDown, Clock, Paperclip, Pencil, SendHorizontal, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useChat } from "@/components/chat/chat-context";
import { ICON_BUTTON } from "@/components/chat/parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { callChat, chatKeys, removeChatFiles } from "@/lib/chat/api";
import { decode, encode } from "@/lib/chat/text";
import type { Scheduled } from "@/lib/chat/types";
import { deliverNews } from "@/lib/push/ping";

const nine = (d: Date) => set(d, { hours: 9, minutes: 0, seconds: 0, milliseconds: 0 });
const at = (d: Date) => format(d, "h:mm a");
export const whenSent = (d: Date) =>
  `${isToday(d) ? "today" : isTomorrow(d) ? "tomorrow" : format(d, "EEEE, MMM d")} at ${at(d)}`;
/** For a date field, in this computer's time. */
const forField = (d: Date) => format(d, "yyyy-MM-dd'T'HH:mm");

/** Next to Send: choose when instead. */
export function SendLater({ disabled, onPick }: { disabled: boolean; onPick: (at: Date) => void }) {
  const [own, setOwn] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const choices = [
    { label: "In an hour", at: addHours(now, 1) },
    { label: "Tomorrow morning", at: nine(addDays(now, 1)) },
    // On a Sunday that's tomorrow already.
    ...(now.getDay() === 0 ? [] : [{ label: "Monday morning", at: nine(nextMonday(now)) }]),
  ];
  return (
    <>
      <DropdownMenu onOpenChange={(o) => o && setNow(new Date())}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Send later"
            title="Send later"
            disabled={disabled}
            className="inline-flex h-8 w-6 items-center justify-center rounded-r-lg border-l border-white/25 bg-primary-solid text-white transition hover:bg-primary-solid-hover disabled:border-border disabled:bg-secondary disabled:text-muted-foreground"
          >
            <ChevronDown className="size-3.5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel>Send later</DropdownMenuLabel>
          {choices.map((c) => (
            <DropdownMenuItem key={c.label} onSelect={() => onPick(c.at)}>
              {c.label} <span className="ml-auto text-xs text-muted-foreground">{c.label === "In an hour" ? at(c.at) : format(c.at, "EEE h:mm a")}</span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setOwn(true)}>
            <Clock /> Choose a time
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {own && <TimeDialog onSave={async (_, d) => (onPick(d), true)} onClose={() => setOwn(false)} />}
    </>
  );
}

/** A time, and for a message that waits already its text too. */
function TimeDialog({ item, onSave, onClose }: { item?: Scheduled; onSave: (text: string, at: Date) => Promise<boolean>; onClose: () => void }) {
  const { nameOf } = useChat();
  const [when, setWhen] = useState(() => forField(item ? new Date(item.send_at) : nine(addDays(new Date(), 1))));
  const [text, setText] = useState(() => (item ? decode(item.body, nameOf) : ""));
  const [saving, setSaving] = useState(false);
  const [late, setLate] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{item ? "Change the message" : "Send later"}</DialogTitle>
          <DialogDescription>Times are in your timezone, {Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, " ")}.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            e.stopPropagation();
            const d = new Date(when);
            if (!(d.getTime() > Date.now())) return setLate(true);
            setSaving(true);
            const ok = await onSave(text, d);
            setSaving(false);
            if (ok) onClose();
          }}
        >
          {item && !item.poll && (
            <div className="space-y-1.5">
              <Label htmlFor="later-text">Message</Label>
              <Textarea id="later-text" value={text} maxLength={11_000} onChange={(e) => setText(e.target.value)} className="max-h-60" />
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="later-when">Date and time</Label>
            <Input
              id="later-when"
              type="datetime-local"
              required
              autoFocus={!item}
              min={forField(new Date())}
              value={when}
              onChange={(e) => {
                setWhen(e.target.value);
                setLate(false);
              }}
            />
            {late && <p role="alert" className="text-[13px] text-destructive">Choose a time that is still to come.</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={saving}>{item ? "Save" : "Schedule"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** One's own messages that go out later. */
export function ScheduledList({ items, where }: { items: Scheduled[]; where: (id: string) => string }) {
  const { orgId, people, nameOf } = useChat();
  const qc = useQueryClient();
  const [changing, setChanging] = useState<Scheduled | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const again = () => qc.invalidateQueries({ queryKey: chatKeys.scheduled(orgId) });

  async function run(id: string, work: () => Promise<{ error: string | null }>, done: string) {
    setBusy(id);
    const { error } = await work();
    if (error) toast.error(error);
    else toast.success(done);
    await again();
    setBusy(null);
    return !error;
  }
  return (
    <ul className="space-y-2">
      {items.map((s) => (
        <li key={s.id} className="rounded-xl border bg-card p-4">
          <p className="flex flex-wrap items-center gap-x-2 text-[13px]">
            <span className="inline-flex items-center gap-1.5 font-semibold"><Clock className="size-3.5 text-primary" /> <span className="inline-block first-letter:uppercase">{whenSent(new Date(s.send_at))}</span></span>
            <span className="truncate text-muted-foreground">{s.thread_id ? "in a thread in " : "to "}{where(s.channel_id)}</span>
          </p>
          <p className="mt-1.5 line-clamp-4 text-sm break-words whitespace-pre-wrap">{decode(s.body, nameOf)}</p>
          {s.files.length > 0 && (
            <p className="mt-1 flex items-center gap-1.5 text-xs text-secondary-foreground"><Paperclip className="size-3.5" /> {s.files.map((f) => f.name).join(", ")}</p>
          )}
          {s.problem && <p role="alert" className="mt-2 text-[13px] text-destructive">Not sent: {s.problem}</p>}
          <div className="mt-2 -ml-1.5 flex items-center gap-1">
            <Button size="sm" variant="ghost" disabled={busy === s.id} onClick={() => run(s.id, () => callChat("send_scheduled_chat_now", { p_id: s.id }), "Sent").then((ok) => ok && deliverNews())}>
              <SendHorizontal /> Send now
            </Button>
            <Button size="sm" variant="ghost" disabled={busy === s.id} onClick={() => setChanging(s)}>
              <Pencil /> Change
            </Button>
            <button
              type="button"
              aria-label="Delete"
              title="Delete"
              disabled={busy === s.id}
              className={ICON_BUTTON}
              onClick={() =>
                run(
                  s.id,
                  async () => {
                    const res = await callChat("cancel_scheduled_chat", { p_id: s.id });
                    if (res.error === null) void removeChatFiles(res.data);
                    return res;
                  },
                  "Deleted",
                )
              }
            >
              <Trash2 className="size-4" />
            </button>
          </div>
        </li>
      ))}
      {changing && (
        <TimeDialog
          item={changing}
          onClose={() => setChanging(null)}
          onSave={(text, d) => {
            const { body, mentions, all } = encode(text, people.map((p) => ({ id: p.id, name: nameOf(p.id) })));
            return run(
              changing.id,
              () => callChat("change_scheduled_chat", { p_id: changing.id, p_at: d.toISOString(), ...(!changing.poll && { p_body: body, p_mentions: mentions, p_all: all }) }),
              `Goes out ${whenSent(d)}`,
            );
          }}
        />
      )}
    </ul>
  );
}
