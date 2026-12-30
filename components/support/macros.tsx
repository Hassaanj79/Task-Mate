"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CircleCheck, AlarmClock, Flag, Lock, Plus, Tag, Trash2, UserRound, X } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/app/empty-state";
import { PageBody, PageHeader } from "@/components/app/page-header";
import { listClass } from "@/components/app/section";
import { useChat } from "@/components/chat/chat-context";
import { replaceText } from "@/components/chat/composer";
import { ConfirmDelete } from "@/components/crm/confirm";
import { selectClass } from "@/components/crm/parts";
import { PRIORITIES, PRIORITY, useMacros, useTags, useTeam } from "@/components/support/parts";
import { useSupport } from "@/components/support/support-context";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { createClient } from "@/lib/supabase/client";
import { supportKeys } from "@/lib/support/api";
import { ACTIONS, actionText, DETAILS, ends, fillIn, missingInMacro, newAction, SAMPLES, SNOOZES } from "@/lib/support/macros";
import type { Macro, MacroAction, Priority } from "@/lib/support/types";
import { cn } from "@/lib/utils";

const ICON: Record<MacroAction["type"], typeof Tag> = { tag: Tag, untag: Tag, priority: Flag, assign: UserRound, note: Lock, snooze: AlarmClock, close: CircleCheck };

/** What a macro does besides its text; with onRemove, each can be left out. */
export function ActionChips({ actions, onRemove, className }: { actions: MacroAction[]; onRemove?: (i: number) => void; className?: string }) {
  const { nameOf } = useChat();
  if (actions.length === 0) return null;
  return (
    <ul aria-label="Actions" className={cn("flex flex-wrap gap-1.5", className)}>
      {actions.map((a, i) => {
        const Icon = ICON[a.type];
        const text = actionText(a, nameOf);
        return (
          <li key={i} title={a.type === "note" ? a.text : undefined} className="flex max-w-full min-w-0 items-center gap-1 rounded-full border bg-card px-2 text-xs leading-5.5 text-foreground">
            <Icon aria-hidden className="size-3 shrink-0 text-muted-foreground" /><span className="truncate">{text}</span>
            {onRemove && <button type="button" aria-label={`Don't: ${text}`} onClick={() => onRemove(i)} className="-mr-1 rounded-full p-0.5 hover:bg-muted"><X className="size-3" /></button>}
          </li>
        );
      })}
    </ul>
  );
}

export function Macros() {
  const { orgId, canAnswer } = useSupport();
  const macros = useMacros();
  const qc = useQueryClient();
  const [form, setForm] = useState<Macro | "new" | null>(null);
  const [deleting, setDeleting] = useState<Macro | null>(null);
  const add = canAnswer && <Button size="sm" onClick={() => setForm("new")}><Plus /> New macro</Button>;

  async function remove(m: Macro) {
    setDeleting(null);
    const { error } = await createClient().from("support_replies").delete().eq("id", m.id);
    if (error) toast.error("The macro couldn't be deleted.");
    void qc.invalidateQueries({ queryKey: supportKeys.macros(orgId) });
  }

  return (
    <div className="flex h-full flex-col">
      <PageHeader text="Answers you give often, and what to do with the chat after them. Type / in a conversation and the start of the name to use one." action={add} />
      <PageBody>
        {macros.isPending ? (
          <Skeleton className="h-64 rounded-xl" />
        ) : macros.isError ? (
          <EmptyState text="The macros couldn't be loaded."><Button variant="outline" onClick={() => void macros.refetch()}>Try again</Button></EmptyState>
        ) : macros.data.length === 0 ? (
          <EmptyState title="No macros yet" text="Save an answer once, and the whole team can use it. A macro can also tag, assign or close the chat.">{add}</EmptyState>
        ) : (
          <ul className={listClass}>
            {macros.data.map((m) => (
              <li key={m.id} className="flex items-center gap-2 pr-2 hover:bg-muted">
                <button type="button" disabled={!canAnswer} onClick={() => setForm(m)} className="min-w-0 flex-1 px-4 py-3 text-left">
                  <span className="block truncate text-sm font-medium">{m.title}</span>
                  {m.body && <span className="block truncate text-[13px] text-muted-foreground">{m.body}</span>}
                  <ActionChips actions={m.actions ?? []} className="mt-1.5" />
                </button>
                {canAnswer && <Button variant="ghost" size="icon-sm" aria-label={`Delete ${m.title}`} title="Delete" onClick={() => setDeleting(m)}><Trash2 /></Button>}
              </li>
            ))}
          </ul>
        )}
      </PageBody>
      {form && <MacroForm macro={form === "new" ? null : form} onClose={() => setForm(null)} />}
      {deleting && <ConfirmDelete title={`Delete ${deleting.title}?`} text="Nobody in the team can use it anymore. Messages sent with it stay." onClose={() => setDeleting(null)} onConfirm={() => void remove(deleting)} />}
    </div>
  );
}

/** Makes a macro, or changes one. `start` is what a new one begins with. */
export function MacroForm({ macro, start, onClose }: { macro: Macro | null; start?: { body: string; actions: MacroAction[] }; onClose: () => void }) {
  const { orgId } = useSupport();
  const qc = useQueryClient();
  const tags = useTags();
  const box = useRef<HTMLTextAreaElement>(null);
  const [title, setTitle] = useState(macro?.title ?? "");
  const [body, setBody] = useState(macro?.body ?? start?.body ?? "");
  const [actions, setActions] = useState<MacroAction[]>(macro?.actions ?? start?.actions ?? []);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const wrong = missingInMacro(title, body, actions);
  const preview = fillIn(body, SAMPLES);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    if (wrong) return;
    setBusy(true);
    const table = createClient().from("support_replies");
    // Before migration 0055 a macro is only a text.
    const row = { title: title.trim(), body: body.trim(), ...((actions.length > 0 || macro?.actions) && { actions }) };
    const { error } = await (macro ? table.update(row).eq("id", macro.id) : table.insert({ org_id: orgId, ...row }));
    setBusy(false);
    if (error) return void toast.error(error.code === "PGRST204" ? "Actions need migration 0055 in the database first." : "The macro couldn't be saved. Try again.");
    void qc.invalidateQueries({ queryKey: supportKeys.macros(orgId) });
    toast.success("Macro saved");
    onClose();
  }
  function insert(key: string) {
    const el = box.current;
    if (el) replaceText(el, el.selectionStart, el.selectionEnd, `{${key}}`);
  }
  const put = (i: number, a: MacroAction) => setActions(actions.map((x, at) => (at === i ? a : x)));
  // The ways to leave the list are one or the other.
  const free = (type: string, own?: MacroAction) => !ends(newAction(type as MacroAction["type"])) || !actions.some((a) => a !== own && ends(a));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{macro ? "Change the macro" : "New macro"}</DialogTitle>
          <DialogDescription>The whole team can use it. You can still change the text and the actions each time, before you send.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="min-w-0 space-y-5">
          <div className="space-y-1.5"><Label htmlFor="macro-title">Name</Label><Input id="macro-title" autoFocus maxLength={80} placeholder="Refund sent" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
          <div className="space-y-2">
            <Label htmlFor="macro-body">Text</Label>
            <Textarea id="macro-body" ref={box} maxLength={5000} rows={6} placeholder="Hi {name}, your refund is on its way. Best, {me}" value={body} onChange={(e) => setBody(e.target.value)} />
            <details className="rounded-lg border px-3 py-2" open={!macro}>
              <summary className="cursor-pointer text-[13px] font-medium">Insert a detail</summary>
              <div className="mt-2 space-y-2.5">
                {DETAILS.map((g) => (
                  <div key={g.title} role="group" aria-label={g.title}>
                    <p className="mb-1 text-xs text-muted-foreground">{g.title}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {g.items.map((d) => <button key={d.key} type="button" title={`{${d.key}}, for example ${d.sample}`} onClick={() => insert(d.key)} className="rounded-full border bg-card px-2 text-xs leading-6 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">{d.label}</button>)}
                    </div>
                  </div>
                ))}
                <p className="text-xs text-pretty text-muted-foreground">{"Say what to use when it isn't known with a line: {company|your company}. Your own CRM fields work by name too, such as {renewal_date}."}</p>
              </div>
            </details>
            {preview.text !== body && <p className="rounded-lg bg-muted px-3 py-2 text-[13px] break-words whitespace-pre-line"><span className="mb-0.5 block text-xs text-muted-foreground">Example</span>{preview.text}</p>}
          </div>

          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium">Actions</legend>
            <p className="text-xs text-muted-foreground">Done as soon as you send it. Without a text, a macro only does the actions.</p>
            {actions.map((a, i) => (
              <div key={i} className="flex flex-wrap items-start gap-2 rounded-lg border p-2">
                <select aria-label={`Action ${i + 1}`} className={cn(selectClass, "w-auto min-w-44 flex-1")} value={a.type} onChange={(e) => put(i, newAction(e.target.value as MacroAction["type"]))}>
                  {Object.entries(ACTIONS).filter(([type]) => free(type, a)).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
                </select>
                <ActionField action={a} onChange={(next) => put(i, next)} />
                <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove the action" onClick={() => setActions(actions.filter((_, at) => at !== i))}><X /></Button>
              </div>
            ))}
            <datalist id="macro-tags">{tags.data?.map((t) => <option key={t} value={t} />)}</datalist>
            <Button type="button" variant="outline" size="sm" disabled={actions.length >= 20} onClick={() => setActions([...actions, newAction(free("close") ? "close" : "tag")])}><Plus /> Add an action</Button>
          </fieldset>

          {tried && wrong && <p role="alert" className="text-sm text-destructive">{wrong}</p>}
          <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>Save</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ActionField({ action: a, onChange }: { action: MacroAction; onChange: (a: MacroAction) => void }) {
  const { nameOf } = useChat();
  const team = useTeam();
  const wide = "w-auto min-w-40 flex-1";
  if (a.type === "tag" || a.type === "untag") return <Input aria-label="Tag" placeholder="billing" maxLength={40} list="macro-tags" className={wide} value={a.value} onChange={(e) => onChange({ ...a, value: e.target.value })} />;
  if (a.type === "priority")
    return <select aria-label="Priority" className={cn(selectClass, wide)} value={a.value} onChange={(e) => onChange({ ...a, value: e.target.value as Priority })}>{PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY[p].label}</option>)}</select>;
  if (a.type === "assign")
    return (
      <select aria-label="Who" className={cn(selectClass, wide)} value={a.to} onChange={(e) => onChange({ ...a, to: e.target.value })}>
        <option value="me">Whoever sends it</option><option value="nobody">The team inbox</option><option value="owner">The owner of the contact in the CRM</option>
        {team.map((p) => <option key={p.id} value={p.id}>{nameOf(p.id)}</option>)}
        {/^[0-9a-f-]{36}$/.test(a.to) && !team.some((p) => p.id === a.to) && <option value={a.to}>Someone who left</option>}
      </select>
    );
  if (a.type === "snooze")
    return <select aria-label="For how long" className={cn(selectClass, wide)} value={a.hours} onChange={(e) => onChange({ ...a, hours: Number(e.target.value) })}>{SNOOZES.map(([hours, label]) => <option key={hours} value={hours}>For {label}</option>)}</select>;
  if (a.type === "note") return <Textarea aria-label="Note" rows={2} maxLength={2000} placeholder="Told {name} about the refund." className="order-last w-full" value={a.text} onChange={(e) => onChange({ ...a, text: e.target.value })} />;
  return null;
}
