"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ChartNoAxesColumn, Check, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { useChat } from "@/components/chat/chat-context";
import { Face, ICON_BUTTON } from "@/components/chat/parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { callChat } from "@/lib/chat/api";
import { put } from "@/lib/chat/cache";
import type { Message, NewPoll, Poll } from "@/lib/chat/types";
import { cn } from "@/lib/utils";

const MOST = 10;

/** The answers under a question: each fills up as people choose it. */
export function PollCard({ m, poll, canWrite, canClose }: { m: Message; poll: Poll; canWrite: boolean; canClose: boolean }) {
  const { me, nameOf } = useChat();
  const qc = useQueryClient();
  const voters = new Set(poll.votes.map((v) => v.user_id)).size;
  const mine = poll.votes.filter((v) => v.user_id === me).map((v) => v.option);
  const open = canWrite && !poll.closed_at;
  const counts = poll.options.map((_, i) => poll.votes.filter((v) => v.option === i));
  const most = Math.max(...counts.map((c) => c.length));

  async function choose(i: number) {
    const next = mine.includes(i) ? mine.filter((x) => x !== i) : poll.multiple ? [...mine, i] : [i];
    put(qc, [{ ...m, poll: { ...poll, votes: [...poll.votes.filter((v) => v.user_id !== me), ...next.map((option) => ({ user_id: me, option }))] } }]);
    const { error } = await callChat("vote_chat_poll", { p_message: m.id, p_options: next });
    if (!error) return;
    toast.error(error);
    put(qc, [m]);
  }
  async function close() {
    const { error } = await callChat("close_chat_poll", { p_message: m.id });
    if (error) toast.error(error);
  }

  return (
    <div role="group" aria-label={`Poll: ${m.body}`} className="mt-2 w-96 max-w-full space-y-1.5">
      {poll.options.map((option, i) => {
        const who = counts[i].map((v) => v.user_id);
        const part = voters ? who.length / voters : 0;
        const chosen = mine.includes(i);
        const wins = !!poll.closed_at && who.length === most && most > 0;
        return (
          <button
            key={i}
            type="button"
            disabled={!open}
            aria-pressed={chosen}
            title={who.map((id) => (id === me ? "You" : nameOf(id))).join(", ") || "No votes yet"}
            onClick={() => choose(i)}
            className={cn(
              "relative flex min-h-10 w-full items-center gap-2.5 overflow-hidden rounded-lg border bg-card px-3 py-1.5 text-left text-[13.5px] outline-none transition enabled:hover:border-border-strong focus-visible:ring-2 focus-visible:ring-ring/50",
              chosen && "border-primary/60",
            )}
          >
            <span
              aria-hidden
              className={cn("absolute inset-y-0 left-0 w-full origin-left transition-transform duration-500 ease-out motion-reduce:transition-none", chosen || wins ? "bg-brand/20" : "bg-foreground/[0.07]")}
              style={{ transform: `scaleX(${part})` }}
            />
            <span
              className={cn(
                "relative flex size-[18px] shrink-0 items-center justify-center border-[1.5px]",
                poll.multiple ? "rounded-[5px]" : "rounded-full",
                chosen ? "border-primary-solid bg-primary-solid text-white" : "border-border-strong bg-card",
                !open && !chosen && "invisible",
              )}
            >
              {chosen && <Check className="size-3" strokeWidth={3} />}
            </span>
            <span className={cn("relative min-w-0 flex-1 break-words", wins && "font-semibold")}>{option}</span>
            <span className="relative flex -space-x-1.5">
              {who.slice(0, 3).map((id) => <Face key={id} id={id} dot={false} className="ring-2 ring-card rounded-[28%]" />)}
            </span>
            <span className="relative w-9 shrink-0 text-right text-xs font-semibold tabular-nums">{Math.round(part * 100)}%</span>
          </button>
        );
      })}
      <p className="flex flex-wrap items-center gap-x-2 pt-0.5 text-xs text-secondary-foreground">
        <span>
          {voters} {voters === 1 ? "person" : "people"} voted
        </span>
        <span>{poll.closed_at ? "Poll closed" : poll.multiple ? "Choose any number" : "Choose one"}</span>
        {open && canClose && (
          <button type="button" onClick={close} className="ml-auto font-semibold text-accent-foreground hover:underline">
            Close the poll
          </button>
        )}
      </p>
    </div>
  );
}

export function NewPollDialog({ onSend, onClose }: { onSend: (question: string, poll: NewPoll) => void; onClose: () => void }) {
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [multiple, setMultiple] = useState(false);
  const real = [...new Set(options.map((o) => o.trim()).filter(Boolean))];
  const ready = !!question.trim() && real.length >= 2;
  const write = (i: number, text: string) =>
    setOptions((all) => {
      const next = all.with(i, text);
      // There's always room for one more.
      return next.every((o) => o.trim()) && next.length < MOST ? [...next, ""] : next;
    });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Ask the team</DialogTitle>
          <DialogDescription>Everyone here can vote, and sees who chose what.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            // A dialog's events also reach what's around it in React.
            e.stopPropagation();
            if (!ready) return;
            onSend(question.trim(), { options: real, multiple });
            onClose();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="poll-question">Question</Label>
            <Input id="poll-question" autoFocus maxLength={500} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Where should we have lunch?" />
          </div>
          <fieldset className="space-y-2">
            <legend className="mb-1.5 text-sm font-medium">Answers</legend>
            {options.map((o, i) => (
              <div key={i} className="flex items-center gap-1.5">
                <Input aria-label={`Answer ${i + 1}`} maxLength={200} value={o} onChange={(e) => write(i, e.target.value)} placeholder={i < 2 ? `Answer ${i + 1}` : "Another answer"} />
                {options.length > 2 && (
                  <button type="button" aria-label={`Remove answer ${i + 1}`} onClick={() => setOptions(options.toSpliced(i, 1))} className={ICON_BUTTON}>
                    <X className="size-4" />
                  </button>
                )}
              </div>
            ))}
            {options.length < MOST && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setOptions([...options, ""])}>
                <Plus /> Add an answer
              </Button>
            )}
          </fieldset>
          <Label className="flex items-center justify-between gap-4 font-normal">
            People can choose more than one
            <Switch checked={multiple} onCheckedChange={setMultiple} />
          </Label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!ready}>Send the poll</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export const PollButton = ({ onClick }: { onClick: () => void }) => (
  <button type="button" aria-label="Make a poll" title="Make a poll" onClick={onClick} className={ICON_BUTTON}>
    <ChartNoAxesColumn className="size-4" />
  </button>
);
