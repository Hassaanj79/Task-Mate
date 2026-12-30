"use client";

import { useState } from "react";
import { CalendarClock, Check, Mail, Phone, Pencil, StickyNote, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDelete } from "@/components/crm/confirm";
import { useCrm } from "@/components/crm/crm-context";
import { MentionText, MentionTextarea } from "@/components/crm/mention-textarea";
import { Pill, selectClass, TextLink } from "@/components/crm/parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { shortDay } from "@/components/reports/format";
import { deleteRecords, saveRecord } from "@/lib/actions/crm";
import { addDays, isOverdue, todayKey } from "@/lib/dates";
import { ACTIVITY, type About } from "@/lib/crm/labels";
import type { Activity } from "@/lib/crm/service";
import type { ActivityType } from "@/lib/crm/types";
import { relativeTime } from "@/lib/format";
import { ACTIVITY_TONE } from "@/lib/crm/tones";
import { cn } from "@/lib/utils";

const ICONS = { note: StickyNote, call: Phone, email: Mail, meeting: Users, task: CalendarClock };
const TYPES = Object.keys(ACTIVITY) as ActivityType[];

export function ActivityComposer({ about, onDone }: { about: About; onDone?: () => void }) {
  const { orgSlug, people, me, canEdit } = useCrm();
  const [type, setType] = useState<ActivityType>("note");
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);
  const followUp = type === "task";

  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const text = (key: string) => String(form.get(key) ?? "").trim() || undefined;
    setBusy(true);
    const { error } = await saveRecord(orgSlug, "activity", null, {
      type,
      ...about,
      subject: text("subject"),
      body: text("body"),
      ...(followUp && { due_date: text("due"), owner: text("owner") }),
    });
    setBusy(false);
    if (error) return toast.error(error);
    setRound(round + 1);
    onDone?.();
  }

  if (!canEdit) return null;
  return (
    <form key={round} onSubmit={add} className="rounded-xl border bg-card shadow-xs transition focus-within:border-border-strong"
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.requestSubmit();
      }}>
      <div role="group" aria-label="What to add" className="flex gap-0.5 overflow-x-auto border-b p-1.5">
        {TYPES.map((t) => {
          const Icon = ICONS[t];
          return (
            <Button
              key={t}
              type="button"
              size="sm"
              variant="ghost"
              data-tone={ACTIVITY_TONE[t]}
              className={cn("[&_svg]:tone-text", t === type && "tone-soft hover:tone-soft")}
              aria-pressed={t === type}
              onClick={() => setType(t)}
            >
              <Icon /> {ACTIVITY[t]}
            </Button>
          );
        })}
      </div>
      <div className="space-y-2 p-3">
      {type !== "note" && (
        <Input
          name="subject"
          maxLength={500}
          required={followUp}
          aria-label={followUp ? "What to do" : "Subject"}
          placeholder={followUp ? "What needs doing?" : "Subject"}
        />
      )}
      <MentionTextarea
        name="body"
        rows={2}
        required={type === "note"}
        aria-label="Details"
        placeholder={
          {
            note: "Write a note… Type @ to tag someone.",
            call: "How did the call go? Type @ to tag someone.",
            email: "What the email said. This only logs it; nothing is sent.",
            meeting: "What was discussed? Type @ to tag someone.",
            task: "Details. Type @ to tag someone.",
          }[type]
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        {followUp && (
          <>
            <Input
              name="due"
              type="date"
              aria-label="Due"
              className="w-36"
              defaultValue={addDays(todayKey(), 1)}
            />
            <select name="owner" aria-label="For" className={cn(selectClass, "w-40")} defaultValue={me}>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </>
        )}
        <Button type="submit" size="sm" disabled={busy} className="ml-auto">
          {followUp ? "Add follow-up" : `Log ${ACTIVITY[type].toLowerCase()}`}
        </Button>
      </div>
      </div>
    </form>
  );
}

export function ActivityItem({
  activity: a,
  showLinks = false,
  onChanged,
}: {
  activity: Activity;
  showLinks?: boolean;
  onChanged?: () => void;
}) {
  const { orgSlug, isAdmin, canEdit } = useCrm();
  const base = `/${orgSlug}/crm`;
  const Icon = ICONS[a.type];
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const followUp = a.type === "task";
  // A deal is often named after its company: once is enough.
  const links = [
    a.deal && { name: a.deal.name, href: `${base}/deals/${a.deal.id}` },
    a.company && { name: a.company.name, href: `${base}/companies/${a.company.id}` },
    a.contact && { name: a.contact.name, href: `${base}/contacts/${a.contact.id}` },
  ].filter((l, i, all) => !!l && all.findIndex((x) => x?.name === l.name) === i) as { name: string; href: string }[];

  async function change(input: object) {
    setBusy(true);
    const { error } = await saveRecord(orgSlug, "activity", a.id, input);
    setBusy(false);
    if (error) return toast.error(error);
    setEditing(false);
    onChanged?.();
  }

  return (
    <article className="group flex gap-3 py-3">
      {followUp ? (
        <button
          type="button"
          disabled={busy || !canEdit}
          aria-label={a.done ? "Mark as not done" : "Mark as done"}
          aria-pressed={a.done}
          data-tone={ACTIVITY_TONE.task}
          onClick={() => change({ done: !a.done })}
          className={cn(
            "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border transition hover:border-success hover:text-success",
            a.done ? "border-success bg-success-muted text-success" : "tone-border border-2 text-transparent",
          )}
        >
          <Check className="size-4" />
        </button>
      ) : (
        <span
          data-tone={ACTIVITY_TONE[a.type]}
          className="tone-soft mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full"
        >
          <Icon className="size-3.5" />
        </span>
      )}
      <div className="min-w-0 flex-1 text-[13px]">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className={cn("font-medium", a.done && "text-muted-foreground line-through")}>
            {a.subject || ACTIVITY[a.type]}
          </span>
          {a.due_date && !a.done && (
            <Pill tone={isOverdue(a.due_date) ? "warn" : "neutral"}>
              {isOverdue(a.due_date) ? "Overdue: " : "Due "}
              {shortDay(a.due_date)}
            </Pill>
          )}
          <span className="text-xs text-muted-foreground">
            {followUp ? (
              `for ${a.owner?.name ?? "nobody"}`
            ) : (
              <>
                {ACTIVITY[a.type]} by {a.author?.name ?? "Unknown"} ·{" "}
                <time dateTime={a.happened_at} suppressHydrationWarning>
                  {relativeTime(a.happened_at)}
                </time>
              </>
            )}
          </span>
        </p>
        {showLinks && links.length > 0 && (
          <p className="mt-1 flex flex-wrap gap-x-3 text-xs">
            {links.map((l) => (
              <TextLink key={l.href} href={l.href}>
                {l.name}
              </TextLink>
            ))}
          </p>
        )}
        {editing ? (
          <form
            className="mt-2 space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              void change({
                subject: String(form.get("subject")),
                body: String(form.get("body")),
                ...(followUp && { due_date: String(form.get("due")) || null }),
              });
            }}
          >
            <Input name="subject" aria-label="Subject" maxLength={500} defaultValue={a.subject ?? ""} />
            <MentionTextarea name="body" aria-label="Details" rows={3} defaultValue={a.body ?? ""} />
            {followUp && (
              <Input name="due" type="date" aria-label="Due" className="w-36" defaultValue={a.due_date ?? ""} />
            )}
            <div className="flex gap-2">
              <Button size="sm" type="submit" disabled={busy}>
                Save
              </Button>
              <Button size="sm" type="button" variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          a.body && <p className="mt-1 break-words whitespace-pre-wrap text-foreground/90"><MentionText>{a.body}</MentionText></p>
        )}
      </div>
      {!editing && canEdit && (
        <div className="flex shrink-0 gap-0.5 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 max-md:opacity-60">
          <Button variant="ghost" size="icon-xs" aria-label="Edit" onClick={() => setEditing(true)}>
            <Pencil />
          </Button>
          {isAdmin && (
            <Button variant="ghost" size="icon-xs" aria-label="Delete" onClick={() => setDeleting(true)}>
              <Trash2 />
            </Button>
          )}
        </div>
      )}
      {deleting && (
        <ConfirmDelete
          title={`Delete this ${ACTIVITY[a.type].toLowerCase()}?`}
          text="It can't be brought back. The change log keeps what it said."
          onClose={() => setDeleting(false)}
          onConfirm={async () => {
            const { error } = await deleteRecords(orgSlug, "activity", [a.id]);
            if (error) toast.error(error);
            else onChanged?.();
          }}
        />
      )}
    </article>
  );
}
