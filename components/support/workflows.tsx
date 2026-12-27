"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, History, Pencil, Plus, Trash2, X, Zap } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/app/empty-state";
import { PageBody, PageHeader } from "@/components/app/page-header";
import { listClass } from "@/components/app/section";
import { useShell } from "@/components/app/shell-context";
import { useChat } from "@/components/chat/chat-context";
import { ConfirmDelete } from "@/components/crm/confirm";
import { NotReady } from "@/components/crm/not-ready";
import { Pill, selectClass } from "@/components/crm/parts";
import { PRIORITIES, PRIORITY, useSites, useTags, useTeam } from "@/components/support/parts";
import { useSupport } from "@/components/support/support-context";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { relativeTime } from "@/lib/format";
import { canConfigureOrg } from "@/lib/rbac";
import { createClient } from "@/lib/supabase/client";
import { supportKeys } from "@/lib/support/api";
import type { Choice, Priority, Rule, RuleOp, Step, Trigger, Workflow, WorkflowDraft } from "@/lib/support/types";
import { BLANK, FIELDS, missing, needsValue, newRule, newStep, OPS, READY, STEPS, TRIGGERS } from "@/lib/support/workflows";
import { cn } from "@/lib/utils";

const draftOf = ({ name, site_id, trigger, minutes, conditions, steps, once, enabled }: Workflow): WorkflowDraft => ({ name, site_id, trigger, minutes, conditions, steps, once, enabled });
type Open = { id: string | null; draft: WorkflowDraft };

/** What happens in support without anyone doing it. */
export function Workflows() {
  const { orgId } = useSupport();
  const { role } = useShell();
  const qc = useQueryClient();
  const may = canConfigureOrg(role);
  const list = useQuery({
    queryKey: supportKeys.workflows(orgId),
    enabled: may,
    queryFn: async () => {
      const { data, error } = await createClient().from("support_workflows").select("*").eq("org_id", orgId).order("created_at");
      // Before migration 0053.
      if (error?.code === "PGRST205" || error?.code === "42P01") return null;
      if (error) throw error;
      return data;
    },
  });
  const [open, setOpen] = useState<Open | null>(null);
  const [history, setHistory] = useState<Workflow | null>(null);
  const [deleting, setDeleting] = useState<Workflow | null>(null);
  const [busy, setBusy] = useState(false);
  const reload = () => qc.invalidateQueries({ queryKey: supportKeys.workflows(orgId) });
  async function act(work: PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true);
    const { error } = await work;
    if (error) toast.error("That didn't work. Try again.");
    await reload();
    setBusy(false);
  }
  const table = () => createClient().from("support_workflows");
  if (!may) return <PageBody><EmptyState title="Only for owners and admins" text="Ask one of them to set up a workflow." /></PageBody>;
  if (list.data === null) return <div className="p-3 md:p-5"><NotReady what="Workflows in support" migration="0053" /></div>;

  return (
    <div className="flex h-full flex-col">
      <PageHeader text="What happens by itself when a customer writes, opens the chat, writes, waits or rates: a first message, questions with buttons, who gets it, priorities and tags." action={<Button size="sm" onClick={() => setOpen({ id: null, draft: BLANK })}><Plus /> New workflow</Button>} />
      <PageBody>
        {list.isPending ? (
          <Skeleton className="h-40 rounded-xl" />
        ) : list.isError ? (
          <EmptyState text="The workflows couldn't be loaded."><Button variant="outline" onClick={() => void list.refetch()}>Try again</Button></EmptyState>
        ) : (
          <div className="space-y-6">
            {list.data.length > 0 && (
              <ul className={listClass}>
                {list.data.map((w) => (
                  <li key={w.id} className="flex items-center gap-2 py-1.5 pr-2">
                    <button type="button" onClick={() => setOpen({ id: w.id, draft: draftOf(w) })} className="min-w-0 flex-1 px-4 py-1.5 text-left">
                      <span className="block truncate text-sm font-medium">{w.name}</span>
                      <span className="block truncate text-[13px] text-muted-foreground">{TRIGGERS[w.trigger]}{w.minutes ? ` for ${w.minutes} min` : ""} · {w.steps.map((s) => STEPS[s.type].toLowerCase()).join(", ")}</span>
                    </button>
                    <Switch aria-label={`${w.name} is on`} checked={w.enabled} disabled={busy} onCheckedChange={(enabled) => void act(table().update({ enabled }).eq("id", w.id))} />
                    <Button variant="ghost" size="icon-sm" aria-label={`Change ${w.name}`} title="Change" onClick={() => setOpen({ id: w.id, draft: draftOf(w) })}><Pencil /></Button>
                    <Button variant="ghost" size="icon-sm" aria-label={`History of ${w.name}`} title="History" onClick={() => setHistory(w)}><History /></Button>
                    <Button variant="ghost" size="icon-sm" aria-label={`Delete ${w.name}`} title="Delete" onClick={() => setDeleting(w)}><Trash2 /></Button>
                  </li>
                ))}
              </ul>
            )}
            <section>
              <h2 className="mb-2 text-sm font-semibold">Start from a ready-made one</h2>
              <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {READY.map(({ about, draft }) => (
                  <li key={draft.name}>
                    <button type="button" onClick={() => setOpen({ id: null, draft })} className="flex size-full gap-3 rounded-xl border bg-card p-4 text-left transition hover:border-border-strong hover:shadow-sm">
                      <Zap className="mt-0.5 size-4 shrink-0 text-primary" />
                      <span><span className="block text-[13.5px] font-medium">{draft.name}</span><span className="text-xs text-muted-foreground">{about}</span></span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )}
      </PageBody>
      {open && <Editor open={open} onClose={() => setOpen(null)} onSaved={reload} />}
      {history && <Runs workflow={history} onClose={() => setHistory(null)} />}
      {deleting && (
        <ConfirmDelete title={`Delete the workflow ${deleting.name}?`} text="Its history goes too. What it did in conversations stays." onClose={() => setDeleting(null)} onConfirm={() => void act(table().delete().eq("id", deleting.id))} />
      )}
    </div>
  );
}

function Editor({ open, onClose, onSaved }: { open: Open; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const { orgId } = useSupport();
  const sites = useSites();
  const tags = useTags();
  const [d, setD] = useState(open.draft);
  const [busy, setBusy] = useState(false);
  const set = (changes: Partial<WorkflowDraft>) => setD((x) => ({ ...x, ...changes }));
  const { match, rules } = d.conditions;
  const setRules = (next: Rule[]) => set({ conditions: { match, rules: next } });
  const fields = Object.entries(FIELDS).filter(([, f]) => (!f.only || f.only === d.trigger) && f.not !== d.trigger);
  const answers = d.steps.some((s) => s.type === "reply" || s.type === "ask");

  async function save(enabled: boolean) {
    const wrong = missing(d);
    if (wrong) return void toast.error(wrong);
    setBusy(true);
    const row = { ...d, name: d.name.trim(), minutes: d.trigger === "waiting" ? d.minutes : null, enabled };
    const table = createClient().from("support_workflows");
    const { error } = await (open.id ? table.update(row).eq("id", open.id) : table.insert({ org_id: orgId, ...row }));
    setBusy(false);
    if (error) return void toast.error(error.code === "P0001" ? error.message : "The workflow couldn't be saved. Try again.");
    toast.success(enabled ? "Saved. It's on." : "Saved. It's off.");
    await onSaved();
    onClose();
  }
  function trigger(next: Trigger) {
    set({
      trigger: next,
      minutes: next === "waiting" ? (d.minutes ?? 10) : null,
      conditions: { match, rules: rules.filter(({ field }) => (!FIELDS[field]?.only || FIELDS[field].only === next) && FIELDS[field]?.not !== next) },
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{open.id ? "Change the workflow" : "New workflow"}</DialogTitle><DialogDescription>Conversations show what a workflow did, only to the team.</DialogDescription></DialogHeader>
        <form onSubmit={(e) => { e.preventDefault(); void save(open.id ? d.enabled : true); }} className="space-y-6">
          <div className="space-y-1.5"><Label htmlFor="w-name">Name</Label><Input id="w-name" maxLength={80} value={d.name} onChange={(e) => set({ name: e.target.value })} /></div>

          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-semibold">When</legend>
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="When" className={cn(selectClass, "w-auto min-w-64 flex-1")} value={d.trigger} onChange={(e) => trigger(e.target.value as Trigger)}>
                {Object.entries(TRIGGERS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              {d.trigger === "waiting" && <label className="flex items-center gap-2 text-[13px]">for <Input type="number" min={1} max={10080} className="w-20" value={d.minutes ?? ""} onChange={(e) => set({ minutes: Number(e.target.value) || null })} /> minutes</label>}
            </div>
            {(sites.data?.length ?? 0) > 1 && (
              <select aria-label="Website" className={selectClass} value={d.site_id ?? ""} onChange={(e) => set({ site_id: e.target.value || null })}>
                <option value="">On all websites</option>
                {sites.data!.map((s) => <option key={s.id} value={s.id}>Only on {s.name}</option>)}
              </select>
            )}
            {d.trigger !== "opened" && d.trigger !== "started" && <label className="flex items-center gap-2 text-[13px]"><Switch checked={d.once} onCheckedChange={(once) => set({ once })} /> Only once in each conversation</label>}
            {d.trigger === "message" && !d.once && answers && <p role="status" className="text-[13px] text-warning">Customers then get this answer after every message they write.</p>}
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-semibold">Only if</legend>
            {rules.length === 0 && <p className="text-[13px] text-muted-foreground">Always. Add a condition to narrow it down.</p>}
            {rules.length > 1 && (
              <select aria-label="How conditions combine" className={selectClass} value={match} onChange={(e) => set({ conditions: { match: e.target.value as "all" | "any", rules } })}>
                <option value="all">All of these are true</option><option value="any">At least one of these is true</option>
              </select>
            )}
            {rules.map((r, i) => <RuleRow key={i} rule={r} fields={fields} onChange={(next) => setRules(rules.map((x, at) => (at === i ? next : x)))} onRemove={() => setRules(rules.filter((_, at) => at !== i))} />)}
            <Button type="button" variant="outline" size="sm" disabled={rules.length >= 20} onClick={() => setRules([...rules, newRule(d.trigger === "opened" ? "page" : "message")])}><Plus /> Add a condition</Button>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-semibold">Then</legend>
            {d.trigger === "opened" && <p className="text-[13px] text-pretty text-muted-foreground">The customer sees the messages up to the first question or wait before they write anything. The conversation reaches you once they choose a button or write.</p>}
            <Steps steps={d.steps} onChange={(steps) => set({ steps })} />
            <datalist id="workflow-tags">{tags.data?.map((t) => <option key={t} value={t} />)}</datalist>
          </fieldset>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            {!open.id && <Button type="button" variant="outline" disabled={busy} onClick={() => void save(false)}>Save, but keep it off</Button>}
            <Button type="submit" disabled={busy}>{open.id ? "Save" : "Save and turn on"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Steps in a row; under the buttons of a question there are more of them. */
function Steps({ steps, onChange, depth = 1 }: { steps: Step[]; onChange: (s: Step[]) => void; depth?: number }) {
  const put = (i: number, next: Step) => onChange(steps.map((x, at) => (at === i ? next : x)));
  function move(i: number, by: number) {
    const next = [...steps];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    onChange(next);
  }
  const asked = steps.at(-1)?.type === "ask";
  return (
    <>
      {steps.length > 0 && (
        <ol className="space-y-2">
          {steps.map((s, i) => (
            <li key={i} className="space-y-2 rounded-lg border bg-card p-3">
              <div className="flex items-center gap-1">
                <select aria-label={`Step ${i + 1}`} className={cn(selectClass, "mr-auto w-auto min-w-0 flex-1 font-medium")} value={s.type} onChange={(e) => put(i, newStep(e.target.value as Step["type"]))}>
                  {Object.entries(STEPS)
                    // A question ends a row, and there's a limit to questions in questions.
                    .filter(([type]) => type !== "ask" || s.type === "ask" || (i === steps.length - 1 && depth < 5))
                    .map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                <Button type="button" variant="ghost" size="icon-sm" aria-label="Move up" disabled={i === 0 || s.type === "ask"} onClick={() => move(i, -1)}><ArrowUp /></Button>
                <Button type="button" variant="ghost" size="icon-sm" aria-label="Move down" disabled={i === steps.length - 1 || steps[i + 1].type === "ask"} onClick={() => move(i, 1)}><ArrowDown /></Button>
                <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove the step" onClick={() => onChange(steps.filter((_, at) => at !== i))}><X /></Button>
              </div>
              <StepFields step={s} depth={depth} onChange={(next) => put(i, next)} />
            </li>
          ))}
        </ol>
      )}
      <Button
        type="button" variant="outline" size="sm" disabled={steps.length >= 20}
        // Before the question, which stays the last.
        onClick={() => onChange(asked ? [...steps.slice(0, -1), newStep("reply"), steps.at(-1)!] : [...steps, newStep("reply")])}
      >
        <Plus /> {asked ? "Add a step before the question" : "Add a step"}
      </Button>
    </>
  );
}

function RuleRow({ rule: r, fields, onChange, onRemove }: { rule: Rule; fields: [string, (typeof FIELDS)[string]][]; onChange: (r: Rule) => void; onRemove: () => void }) {
  const f = FIELDS[r.field];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label="What to look at" className={cn(selectClass, "w-auto min-w-40 flex-1")} value={r.field} onChange={(e) => onChange(newRule(e.target.value))}>
        {fields.map(([value, x]) => <option key={value} value={value}>{x.label}</option>)}
      </select>
      <select aria-label="How" className={cn(selectClass, "w-auto")} value={r.op} onChange={(e) => onChange({ ...r, op: e.target.value as RuleOp })}>
        {f.ops.map((op) => <option key={op} value={op}>{OPS[op]}</option>)}
      </select>
      {needsValue(r.op) && (f.options ? (
        <select aria-label="Value" className={cn(selectClass, "w-auto min-w-32 flex-1")} value={r.value} onChange={(e) => onChange({ ...r, value: e.target.value })}>
          {f.options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      ) : (
        <Input aria-label="Value" title="With commas between them, any one of them counts" maxLength={500} placeholder={f.hint} className="w-auto min-w-40 flex-1" value={r.value} onChange={(e) => onChange({ ...r, value: e.target.value })} />
      ))}
      <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove the condition" onClick={onRemove}><X /></Button>
    </div>
  );
}

function StepFields({ step: s, depth, onChange }: { step: Step; depth: number; onChange: (s: Step) => void }) {
  const { nameOf } = useChat();
  const team = useTeam();
  const people = team.map((p) => <option key={p.id} value={p.id}>{nameOf(p.id)}</option>);
  if (s.type === "reply" || s.type === "note")
    return (
      <>
        <Textarea aria-label={s.type === "reply" ? "Message" : "Note"} rows={3} maxLength={2000} value={s.text} onChange={(e) => onChange({ ...s, text: e.target.value })} />
        <p className="text-xs text-muted-foreground">{"{{name}} becomes the customer's first name, or “there” when it isn't known. {{website}} becomes the name of the website."}{s.type === "reply" && " The link of a help article becomes a card."}</p>
      </>
    );
  if (s.type === "ask") {
    const put = (i: number, next: Partial<Choice>) => onChange({ ...s, choices: s.choices.map((c, at) => (at === i ? { ...c, ...next } : c)) });
    return (
      <>
        <Textarea aria-label="Question" rows={2} maxLength={2000} placeholder="What can we help you with?" value={s.text} onChange={(e) => onChange({ ...s, text: e.target.value })} />
        <ul className="space-y-3">
          {s.choices.map((c, i) => (
            <li key={i} className="space-y-2 border-l-2 pl-3">
              <div className="flex items-center gap-1">
                <Input aria-label={`Button ${i + 1}`} placeholder="Text of the button" maxLength={60} value={c.label} onChange={(e) => put(i, { label: e.target.value })} />
                <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove the button" disabled={s.choices.length === 1} onClick={() => onChange({ ...s, choices: s.choices.filter((_, at) => at !== i) })}><X /></Button>
              </div>
              <p className="text-xs text-muted-foreground">{c.steps.length ? "When they choose it:" : "When they choose it, the conversation goes on with your team."}</p>
              <Steps steps={c.steps} depth={depth + 1} onChange={(steps) => put(i, { steps })} />
            </li>
          ))}
        </ul>
        <Button type="button" variant="outline" size="sm" disabled={s.choices.length >= 8} onClick={() => onChange({ ...s, choices: [...s.choices, { label: "", steps: [] }] })}><Plus /> Add a button</Button>
        <p className="text-xs text-muted-foreground">Customers can always write something else. Then a person reads it.</p>
      </>
    );
  }
  if (s.type === "wait")
    return (
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <Input type="number" aria-label="Minutes" min={1} max={10080} className="w-20" value={s.minutes || ""} onChange={(e) => onChange({ ...s, minutes: Number(e.target.value) || 0 })} /> minutes, then go on unless
        <select aria-label="Unless" className={cn(selectClass, "w-auto min-w-48 flex-1")} value={s.until} onChange={(e) => onChange({ ...s, until: e.target.value as "team" | "customer" })}>
          <option value="team">the team has answered</option><option value="customer">the customer has written again</option>
        </select>
      </div>
    );
  if (s.type === "priority")
    return (
      <select aria-label="Priority" className={selectClass} value={s.value} onChange={(e) => onChange({ ...s, value: e.target.value as Priority })}>
        {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY[p].label}</option>)}
      </select>
    );
  if (s.type === "tag" || s.type === "untag") return <Input aria-label="Tag" placeholder="billing" maxLength={40} list="workflow-tags" value={s.value} onChange={(e) => onChange({ ...s, value: e.target.value })} />;
  if (s.type === "assign")
    return (
      <>
        <select aria-label="Give it to" className={selectClass} value={s.to} onChange={(e) => onChange({ type: "assign", to: e.target.value, ...(e.target.value === "people" && { people: [] }) })}>
          <option value="online">Whoever is online, in turn</option><option value="people">Some of the team, in turn</option><option value="owner">The owner of the contact in the CRM</option><option value="nobody">The team inbox</option>{people}
        </select>
        {s.to === "people" && (
          <fieldset className="space-y-2">
            <legend className="mb-2 text-xs text-muted-foreground">Whoever of them is online gets it. If none is, it goes to the team inbox.</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {team.map((p) => (
                <Label key={p.id} className="flex items-center gap-2 text-[13px] font-normal">
                  <Checkbox checked={!!s.people?.includes(p.id)} onCheckedChange={(on) => onChange({ ...s, people: on === true ? [...(s.people ?? []), p.id] : s.people?.filter((x) => x !== p.id) })} />{nameOf(p.id)}
                </Label>
              ))}
            </div>
          </fieldset>
        )}
      </>
    );
  if (s.type === "tell")
    return (
      <div className="flex flex-wrap gap-2">
        <select aria-label="Who" className={cn(selectClass, "w-auto min-w-40")} value={s.who} onChange={(e) => onChange({ ...s, who: e.target.value })}>
          <option value="team">The whole team</option><option value="assignee">Whoever takes care of it</option><option value="admins">Owners and admins</option>{people}
        </select>
        <Input aria-label="What to say" placeholder="A cancelled customer is writing" maxLength={200} className="w-auto min-w-48 flex-1" value={s.text} onChange={(e) => onChange({ ...s, text: e.target.value })} />
      </div>
    );
  return null;
}

function Runs({ workflow: w, onClose }: { workflow: Workflow; onClose: () => void }) {
  const { orgId, base } = useSupport();
  const { nameOf } = useChat();
  const runs = useQuery({
    queryKey: [...supportKeys.workflows(orgId), w.id],
    staleTime: 0,
    queryFn: async () => {
      const { data, error } = await createClient().from("support_workflow_runs").select("*").eq("workflow_id", w.id).order("created_at", { ascending: false }).limit(50);
      if (error) throw error;
      return data;
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>{w.name}</DialogTitle><DialogDescription>The last 50 times it ran.</DialogDescription></DialogHeader>
        {!runs.data?.length ? (
          <p className="py-8 text-center text-sm text-muted-foreground">{runs.isPending ? "Loading…" : runs.isError ? "The history couldn't be loaded." : "It hasn't run yet."}</p>
        ) : (
          <ul className="divide-y">
            {runs.data.map((r) => (
              <li key={r.id} className="py-2.5 text-[13px]">
                <div className="flex items-center gap-2">
                  <Link href={`${base}?c=${r.conversation_id}`} className="font-medium hover:underline">Open the conversation</Link>
                  {!r.ok && <Pill tone="warn">Had a problem</Pill>}
                  <span className="ml-auto text-xs text-muted-foreground">{relativeTime(r.created_at)}</span>
                </div>
                <p className={cn("text-xs text-muted-foreground first-letter:uppercase", !r.ok && "text-destructive")}>{r.text.replace(/<@([0-9a-f-]{36})>/g, (_, id) => nameOf(id))}</p>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
