"use client";

import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, History, Pencil, Play, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { ConditionList } from "@/components/app/condition-list";
import { listClass } from "@/components/app/section";
import { useChat } from "@/components/chat/chat-context";
import { replaceText } from "@/components/chat/composer";
import { PeoplePicker } from "@/components/chat/people-picker";
import { ConfirmDelete } from "@/components/crm/confirm";
import { NotReady } from "@/components/crm/not-ready";
import { Pill, selectClass } from "@/components/crm/parts";
import { useProject } from "@/components/project/project-context";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useFields } from "@/components/views/use-extras";
import { chatKeys, fetchChannelMembers, fetchChannels } from "@/lib/chat/api";
import { decode } from "@/lib/chat/text";
import { addRule } from "@/lib/conditions";
import { PRIORITIES } from "@/lib/constants";
import { relativeTime } from "@/lib/format";
import { deleteAutomation, fetchAutomations, fetchRuns, formKeys, saveAutomation, switchAutomation, testAutomation } from "@/lib/forms/api";
import {
  ACTIONS,
  BLANK,
  fromTokens,
  missing,
  neverTrue,
  newAction,
  newRule,
  OPS,
  opsFor,
  toTokens,
  tokensOf,
  type Token,
} from "@/lib/forms/automations";
import {
  shownQuestion,
  type AutomationAction,
  type AutomationDraft,
  type AutomationRule,
  type AutomationTest,
  type Form,
  type FormAutomation,
  type RuleOp,
  type ShownQuestion,
} from "@/lib/forms/types";
import { fetchLabels, fetchStatuses, qk } from "@/lib/queries";
import { canEdit } from "@/lib/rbac";
import { cn } from "@/lib/utils";

type Open = { id: string | null; draft: AutomationDraft };

function useQuestions(form: Form): ShownQuestion[] {
  const { orgId } = useProject();
  const { fields } = useFields();
  const { data: labels = [] } = useQuery({ queryKey: ["labels", orgId], queryFn: () => fetchLabels(orgId) });
  return form.questions
    // One whose field was deleted isn't asked anymore.
    .filter((q) => q.to !== "field" || fields.some((f) => f.id === q.field_id))
    .map((q) => ({ ...shownQuestion(q, fields, labels), label: q.label.trim() || fields.find((f) => f.id === q.field_id)?.name || "Question" }));
}

/** What happens by itself when this form gets a response. */
export function FormAutomations({ form, writable }: { form: Form; writable: boolean }) {
  const qc = useQueryClient();
  const questions = useQuestions(form);
  const tokens = tokensOf(questions);
  const list = useQuery({ queryKey: formKeys.automations(form.id), queryFn: () => fetchAutomations(form.id) });
  const [open, setOpen] = useState<Open | null>(null);
  const [history, setHistory] = useState<FormAutomation | null>(null);
  const [testing, setTesting] = useState<FormAutomation | null>(null);
  const [deleting, setDeleting] = useState<FormAutomation | null>(null);
  const [busy, setBusy] = useState(false);
  const reload = () => qc.invalidateQueries({ queryKey: formKeys.automations(form.id) });
  async function act(work: Promise<string | null>) {
    setBusy(true);
    const error = await work.catch(() => "Couldn't reach the server.");
    if (error) toast.error(error);
    await reload();
    setBusy(false);
  }
  const edit = ({ id, name, enabled, conditions, actions }: FormAutomation) =>
    setOpen({
      id,
      draft: { name, enabled, conditions, actions: actions.map((a) => ("text" in a ? { ...a, text: fromTokens(a.text, tokens) } : a)) },
    });

  return (
    <section aria-labelledby="form-automations" className="mx-auto w-full max-w-2xl space-y-4 px-4 pb-10 md:px-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="form-automations" className="font-semibold">Automations</h2>
          <p className="text-sm text-muted-foreground">What happens by itself the moment this form gets a response.</p>
        </div>
        {writable && list.data && (
          <Button size="sm" onClick={() => setOpen({ id: null, draft: BLANK })}><Plus /> New automation</Button>
        )}
      </div>
      {list.data === null ? (
        <NotReady what="Automations of forms" migration="0067" />
      ) : list.isPending ? (
        <Skeleton className="h-16 rounded-xl" />
      ) : list.isError ? (
        <p className="text-sm text-muted-foreground">
          The automations couldn&apos;t be loaded.{" "}
          <button type="button" onClick={() => void list.refetch()} className="font-medium text-primary">Try again</button>
        </p>
      ) : list.data.length === 0 ? (
        <p className="rounded-xl border border-dashed p-5 text-center text-sm text-muted-foreground">
          None yet. An automation can post in a chat channel and tag people, notify them, or change the task.
        </p>
      ) : (
        <ul className={listClass}>
          {list.data.map((a) => (
            <li key={a.id} className="flex items-center gap-2 py-1.5 pr-2">
              <div className="min-w-0 flex-1 px-4 py-1.5">
                <p className="truncate text-sm font-medium">{a.name}</p>
                <p className="truncate text-[13px] text-muted-foreground">
                  {a.conditions.rules.length > 0 && `${a.conditions.rules.length} ${a.conditions.rules.length === 1 ? "condition" : "conditions"} · `}
                  {a.actions.map((x) => ACTIONS[x.type]).join(", ")}
                </p>
              </div>
              <Switch aria-label={`${a.name} is on`} checked={a.enabled} disabled={busy || !writable} onCheckedChange={(on) => void act(switchAutomation(a.id, on))} />
              <Button variant="ghost" size="icon-sm" aria-label={`History of ${a.name}`} title="History" onClick={() => setHistory(a)}><History /></Button>
              {writable && (
                <>
                  <Button variant="ghost" size="icon-sm" aria-label={`Test ${a.name}`} title="Test run" onClick={() => setTesting(a)}><Play /></Button>
                  <Button variant="ghost" size="icon-sm" aria-label={`Change ${a.name}`} title="Change" onClick={() => edit(a)}><Pencil /></Button>
                  <Button variant="ghost" size="icon-sm" aria-label={`Delete ${a.name}`} title="Delete" onClick={() => setDeleting(a)}><Trash2 /></Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {open && <Editor form={form} questions={questions} tokens={tokens} open={open} onClose={() => setOpen(null)} onSaved={reload} />}
      {history && <Runs automation={history} onClose={() => setHistory(null)} />}
      {testing && <TestRun automation={testing} onClose={() => setTesting(null)} />}
      {deleting && (
        <ConfirmDelete
          title={`Delete the automation ${deleting.name}?`}
          text="Its history goes too. Messages it sent and tasks it changed stay."
          onClose={() => setDeleting(null)}
          onConfirm={() => void act(deleteAutomation(deleting.id))}
        />
      )}
    </section>
  );
}

function Editor({ form, questions, tokens, open, onClose, onSaved }: {
  form: Form;
  questions: ShownQuestion[];
  tokens: Token[];
  open: Open;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const [d, setD] = useState(open.draft);
  const [busy, setBusy] = useState(false);
  const set = (changes: Partial<AutomationDraft>) => setD((x) => ({ ...x, ...changes }));
  const { rules } = d.conditions;
  const clash = neverTrue(d.conditions, questions);
  const put = (i: number, next: AutomationAction) => set({ actions: d.actions.map((x, at) => (at === i ? next : x)) });
  function move(i: number, by: number) {
    const next = [...d.actions];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    set({ actions: next });
  }

  async function save(enabled: boolean) {
    const wrong = missing(d, questions, tokens);
    if (wrong) return void toast.error(wrong);
    setBusy(true);
    const error = await saveAutomation(form.id, open.id, {
      ...d,
      name: d.name.trim(),
      enabled,
      actions: d.actions.map((a) => ("text" in a ? { ...a, text: toTokens(a.text, tokens).text.trim() } : a)),
    }).catch(() => "Couldn't reach the server.");
    setBusy(false);
    if (error) return void toast.error(error);
    toast.success(enabled ? "Saved. It's on." : "Saved. It's off.");
    await onSaved();
    onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{open.id ? "Change the automation" : "New automation"}</DialogTitle>
          <DialogDescription>Runs as soon as someone sends in “{form.title}”.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save(open.id ? d.enabled : true);
          }}
          className="min-w-0 space-y-6"
        >
          <div className="space-y-1.5">
            <Label htmlFor="a-name">Name</Label>
            <Input id="a-name" maxLength={80} value={d.name} onChange={(e) => set({ name: e.target.value })} />
          </div>

          <fieldset className="min-w-0 space-y-2">
            <legend className="mb-2 text-sm font-semibold">Only if</legend>
            {rules.length === 0 && <p className="text-[13px] text-muted-foreground">Every response. Add a condition to narrow it down.</p>}
            <ConditionList value={d.conditions} onChange={(conditions) => set({ conditions })}>
              {(r, change, remove) => <RuleRow rule={r} questions={questions} onChange={change} onRemove={remove} />}
            </ConditionList>
            {clash && (
              <p role="alert" className="text-[13px] text-warning">
                “{clash}” has only one answer, so it can&apos;t be two of them at once. Choose OR between those conditions.
              </p>
            )}
            <Button type="button" variant="outline" size="sm" disabled={rules.length >= 20 || questions.length === 0} onClick={() => set({ conditions: addRule(d.conditions, newRule(questions[0])) })}>
              <Plus /> Add a condition
            </Button>
          </fieldset>

          <fieldset className="min-w-0 space-y-2">
            <legend className="mb-2 text-sm font-semibold">Then</legend>
            {d.actions.length > 0 && (
              <ol className="space-y-2">
                {d.actions.map((a, i) => (
                  <li key={i} className="space-y-3 rounded-lg border bg-card p-3">
                    <div className="flex items-center gap-1">
                      <p className="mr-auto text-sm font-medium">{ACTIONS[a.type]}</p>
                      <Button type="button" variant="ghost" size="icon-sm" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp /></Button>
                      <Button type="button" variant="ghost" size="icon-sm" aria-label="Move down" disabled={i === d.actions.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Button>
                      <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove the action" onClick={() => set({ actions: d.actions.filter((_, at) => at !== i) })}><X /></Button>
                    </div>
                    <ActionFields action={a} tokens={tokens} onChange={(next) => put(i, next)} />
                  </li>
                ))}
              </ol>
            )}
            <select
              aria-label="Add an action"
              className={cn(selectClass, "sm:w-64")}
              value=""
              disabled={d.actions.length >= 20}
              onChange={(e) => set({ actions: [...d.actions, newAction(e.target.value as AutomationAction["type"])] })}
            >
              <option value="" disabled>Add an action…</option>
              {Object.entries(ACTIONS).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
            </select>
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

function RuleRow({ rule: r, questions, onChange, onRemove }: {
  rule: AutomationRule;
  questions: ShownQuestion[];
  onChange: (r: AutomationRule) => void;
  onRemove: () => void;
}) {
  const q = questions.find((x) => x.id === r.question);
  const choices = q?.options.length ? q.options : null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label="Question" className={cn(selectClass, "w-auto min-w-40 flex-1")} value={q ? r.question : ""} onChange={(e) => onChange(newRule(questions.find((x) => x.id === e.target.value)!))}>
        {!q && <option value="" disabled>A question that was removed</option>}
        {questions.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
      </select>
      {q && (
        <select aria-label="How" className={cn(selectClass, "w-auto")} value={r.op} onChange={(e) => onChange({ ...r, op: e.target.value as RuleOp })}>
          {opsFor(q).map((op) => <option key={op} value={op}>{OPS[op]}</option>)}
        </select>
      )}
      {q && r.op !== "answered" && r.op !== "not_answered" && (choices ? (
        <select aria-label="Value" className={cn(selectClass, "w-auto min-w-32 flex-1")} value={r.value} onChange={(e) => onChange({ ...r, value: e.target.value })}>
          {!choices.some((o) => o.id === r.value) && <option value={r.value} disabled>Choose…</option>}
          {choices.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      ) : (
        <Input
          aria-label="Value"
          type={r.op === "more" || r.op === "less" || q.type === "number" ? "number" : q.type === "date" ? "date" : "text"}
          step="any"
          maxLength={500}
          className="w-auto min-w-32 flex-1"
          value={r.value}
          onChange={(e) => onChange({ ...r, value: e.target.value })}
        />
      ))}
      <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove the condition" onClick={onRemove}><X /></Button>
    </div>
  );
}

function ActionFields({ action: a, tokens, onChange }: { action: AutomationAction; tokens: Token[]; onChange: (a: AutomationAction) => void }) {
  const { orgId, projectId } = useProject();
  const { people } = useChat();
  const statuses = useQuery({ queryKey: qk.statuses(projectId), queryFn: () => fetchStatuses(projectId), enabled: a.type === "status" });
  const labels = useQuery({ queryKey: ["labels", orgId], queryFn: () => fetchLabels(orgId), enabled: a.type === "label" });

  if (a.type === "chat") return <ChatFields action={a} tokens={tokens} onChange={onChange} />;
  if (a.type === "notify")
    return (
      <>
        <PeoplePicker among={people} value={a.people} onChange={(ids) => onChange({ ...a, people: ids })} />
        <Text value={a.text} tokens={tokens} onChange={(text) => onChange({ ...a, text })} />
      </>
    );
  if (a.type === "assign")
    return (
      <>
        <PeoplePicker among={people} value={a.people} onChange={(ids) => onChange({ ...a, people: ids })} />
        <p className="text-xs text-muted-foreground">They join whoever the task is given to already. Only people who can open this project get it.</p>
      </>
    );
  if (a.type === "due")
    return (
      <label className="flex items-center gap-2 text-[13px]">
        <Input type="number" min={0} max={999} className="w-20" value={a.days ?? ""} onChange={(e) => onChange({ ...a, days: e.target.value === "" ? null : Math.trunc(Number(e.target.value)) })} />
        days after the response, 0 for the same day
      </label>
    );
  const options =
    a.type === "priority"
      ? PRIORITIES.map((p) => ({ id: p.value as string, name: p.label }))
      : ((a.type === "status" ? statuses.data : labels.data) ?? []);
  return (
    <select aria-label={ACTIONS[a.type]} className={selectClass} value={options.some((o) => o.id === a.value) ? a.value : ""} onChange={(e) => onChange({ ...a, value: e.target.value })}>
      <option value="" disabled>Choose…</option>
      {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
    </select>
  );
}

function ChatFields({ action: a, tokens, onChange }: {
  action: Extract<AutomationAction, { type: "chat" }>;
  tokens: Token[];
  onChange: (a: AutomationAction) => void;
}) {
  const { orgId, people, nameOf } = useChat();
  const channels = useQuery({ queryKey: chatKeys.browse(orgId), queryFn: () => fetchChannels(orgId) });
  const channel = channels.data?.find((c) => c.id === a.channel);
  const members = useQuery({ queryKey: chatKeys.members(a.channel), queryFn: () => fetchChannelMembers(a.channel), enabled: !!channel });
  const left = members.data
    ? a.people.filter((id) => !members.data.includes(id) && (channel?.is_private || !people.some((p) => p.id === id && canEdit(p, "chat"))))
    : [];
  return (
    <>
      <select aria-label="Channel" className={selectClass} value={a.channel} onChange={(e) => onChange({ ...a, channel: e.target.value })}>
        <option value="" disabled>Choose a channel…</option>
        {a.channel && channels.data && !channel && <option value={a.channel} disabled>A channel you can&apos;t open</option>}
        {channels.data?.filter((c) => !c.archived_at || c.id === a.channel).map((c) => (
          <option key={c.id} value={c.id}>#{c.name}{c.archived_at ? " (archived)" : c.is_private ? " (private)" : ""}</option>
        ))}
      </select>
      <div className="space-y-2">
        <p className="text-[13px] font-medium">Tag people</p>
        <PeoplePicker among={people} value={a.people} onChange={(ids) => onChange({ ...a, people: ids })} />
        {left.length > 0 && (
          <p role="status" className="text-[13px] text-warning">
            {left.map(nameOf).join(", ")} {left.length === 1 ? "isn't" : "aren't"} in this channel and won&apos;t be told. Add them to it in Chat.
          </p>
        )}
        <label className="flex items-center gap-2 text-[13px]">
          <Switch checked={a.everyone} onCheckedChange={(everyone) => onChange({ ...a, everyone })} /> Tag everyone in the channel
        </label>
      </div>
      <Text value={a.text} tokens={tokens} onChange={(text) => onChange({ ...a, text })} />
    </>
  );
}

/** A message, with places for what was answered. */
function Text({ value, tokens, onChange }: { value: string; tokens: Token[]; onChange: (text: string) => void }) {
  const box = useRef<HTMLTextAreaElement>(null);
  return (
    <div className="space-y-2">
      <Textarea ref={box} aria-label="Message" rows={4} maxLength={4000} placeholder="What should it say?" value={value} onChange={(e) => onChange(e.target.value)} />
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-muted-foreground">Put in:</span>
        {tokens.map((t) => (
          <button
            key={t.code}
            type="button"
            onClick={() => box.current && replaceText(box.current, box.current.selectionStart, box.current.selectionEnd, `{{${t.name}}}`)}
            className="max-w-48 truncate rounded-full bg-secondary px-2 py-0.5 text-xs font-medium hover:bg-accent hover:text-accent-foreground"
          >
            {t.name}
          </button>
        ))}
      </div>
    </div>
  );
}

function TestRun({ automation: a, onClose }: { automation: FormAutomation; onClose: () => void }) {
  const { nameOf } = useChat();
  const [onlyMe, setOnlyMe] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AutomationTest | null>(null);
  const tells = a.actions.some((x) => (x.type === "chat" && (x.everyone || x.people.length > 0)) || x.type === "notify");
  async function run() {
    setBusy(true);
    const res = await testAutomation(a.id, onlyMe).catch(() => ({ error: "Couldn't reach the server." }));
    setBusy(false);
    if ("error" in res) return void toast.error(res.error);
    setResult(res);
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Test {a.name}</DialogTitle>
          <DialogDescription>
            Chat messages and notifications really go out, marked as a test. No task is changed. It uses the newest response, or example answers when there is none yet.
          </DialogDescription>
        </DialogHeader>
        {tells && (
          <label className="flex items-center gap-2 text-sm">
            <Switch aria-label="Tag and notify only me" checked={onlyMe} disabled={busy} onCheckedChange={setOnlyMe} /> {onlyMe ? "Tags and notifies only you" : "Tags and notifies everyone it's set up for"}
          </label>
        )}
        {result && (
          <div role="status" className="space-y-2 rounded-lg border bg-card p-3 text-[13px]">
            <p className="flex items-center gap-2 font-medium">
              {result.ok ? "It worked" : <Pill tone="warn">Had a problem</Pill>}
              <span className="font-normal text-muted-foreground">{result.example ? "with example answers" : "with the newest response"}</span>
            </p>
            <ul className="list-disc space-y-0.5 pl-4">
              {result.did.map((text, i) => <li key={i} className="first-letter:uppercase">{decode(text, nameOf)}</li>)}
            </ul>
            {!result.matches && <p className="text-warning">These answers don&apos;t meet the conditions, so a real response like this wouldn&apos;t start it.</p>}
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Close</Button>
          <Button type="button" disabled={busy} onClick={() => void run()}>{busy ? "Running…" : result ? "Run again" : "Run the test"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Runs({ automation: a, onClose }: { automation: FormAutomation; onClose: () => void }) {
  const { setOpenTaskId } = useProject();
  const { nameOf } = useChat();
  const runs = useQuery({ queryKey: formKeys.runs(a.id), staleTime: 0, queryFn: () => fetchRuns(a.id) });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{a.name}</DialogTitle>
          <DialogDescription>The last 50 times it ran.</DialogDescription>
        </DialogHeader>
        {!runs.data?.length ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {runs.isPending ? "Loading…" : runs.isError ? "The history couldn't be loaded." : "It hasn't run yet."}
          </p>
        ) : (
          <ul className="divide-y">
            {runs.data.map((r) => (
              <li key={r.id} className="py-2.5 text-[13px]">
                <div className="flex items-center gap-2">
                  {r.task_id ? (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        setOpenTaskId(r.task_id);
                      }}
                      className="font-medium hover:underline"
                    >
                      Open the task
                    </button>
                  ) : (
                    <span className="text-muted-foreground">Task deleted</span>
                  )}
                  {!r.ok && <Pill tone="warn">Had a problem</Pill>}
                  <span className="ml-auto text-xs text-muted-foreground">{relativeTime(r.created_at)}</span>
                </div>
                <p className={cn("text-xs text-muted-foreground first-letter:uppercase", !r.ok && "text-destructive")}>{decode(r.text, nameOf)}</p>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
