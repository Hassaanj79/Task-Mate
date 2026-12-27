"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowLeft, ArrowUp, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConditionsEditor, FieldSelect, missing, PickMany, ready, useChoices } from "@/components/crm/conditions";
import { useCrm } from "@/components/crm/crm-context";
import { selectClass } from "@/components/crm/parts";
import { HOW_TO_PICK } from "@/components/crm/routing-settings";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { saveWorkflow } from "@/lib/actions/crm-automation";
import type { WorkflowInput } from "@/lib/crm/build-schemas";
import {
  isNumber, NO_CONDITIONS, PLACEHOLDERS, queryFields, settable, STEP,
  type QueryField, type Step, type Trigger,
} from "@/lib/crm/query";
import type { FieldEntity } from "@/lib/crm/types";
import { cn } from "@/lib/utils";

const ENTITIES: Record<FieldEntity, [one: string, many: string]> = {
  contact: ["a lead or contact", "leads and contacts"],
  company: ["a company", "companies"],
  deal: ["a deal", "deals"],
};
const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

export function triggerText(entity: FieldEntity, t: Trigger, fields: QueryField[]): string {
  const [one] = ENTITIES[entity];
  const name = (key: string) => fields.find((f) => f.key === key)?.label.toLowerCase() ?? "a deleted field";
  switch (t.type) {
    case "added": return `When ${one} is added`;
    case "changed": return t.fields.length === 0 ? `When ${one} changes` : `When ${t.fields.map(name).join(" or ")} of ${one} changes`;
    case "quiet": return `When nothing happens on ${one} for ${days(t.days)}`;
    case "stage": return `When ${one} stays in a stage for ${days(t.days)}`;
    case "date":
      return t.days === 0 ? `On the day of ${name(t.field)} of ${one}` : `${days(Math.abs(t.days))} ${t.days < 0 ? "before" : "after"} ${name(t.field)} of ${one}`;
  }
}

const NEW_STEP: Record<Step["type"], Step> = {
  assign: { type: "assign", how: "turns", people: [], only_empty: true },
  set: { type: "set", field: "", value: "" },
  followup: { type: "followup", title: "", who: "owner", days: 1 },
  task: { type: "task", project_id: "", title: "", who: "owner", days: 1 },
  deal: { type: "deal", stage_id: "", title: "{{name}}" },
  note: { type: "note", text: "" },
  tell: { type: "tell", who: "owner", text: "" },
  wait: { type: "wait", days: 1, hours: 0 },
  check: { type: "check", conditions: NO_CONDITIONS },
};

export function WorkflowEditor({
  id, start, projects,
}: {
  /** null: a new one. */
  id: string | null;
  start: WorkflowInput;
  projects: { id: string; name: string }[];
}) {
  const { orgSlug, fields: rows } = useCrm();
  const router = useRouter();
  const [w, setW] = useState(start);
  // Keys that stay with their step when it moves.
  const [steps, setSteps] = useState(() => start.steps.map((step, key) => ({ key, step: step as Step })));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const base = `/${orgSlug}/settings/crm/workflows`;
  const fields = queryFields(w.entity, rows);
  const watchable = fields.filter((f) => !f.derived);
  const dates = fields.filter((f) => f.kind === "date" && (!f.derived || f.key === "created_at") && !f.key.startsWith("company:"));
  const change = (patch: Partial<WorkflowInput>) => setW({ ...w, ...patch });
  const trigger = w.trigger as Trigger;

  function setKind(type: Trigger["type"]) {
    change({
      trigger:
        type === "changed" ? { type, fields: w.entity === "deal" ? ["stage_id"] : [] }
        : type === "date" ? { type, field: dates[0]?.key ?? "created_at", days: -1 }
        : type === "quiet" || type === "stage" ? { type, days: 7 }
        : { type },
    });
  }
  function setEntity(entity: FieldEntity) {
    const next = queryFields(entity, rows);
    const steps_kept = steps.filter(({ step }) => !["set", "deal", "check"].includes(step.type));
    // What was set up for other records may not exist on these.
    setSteps(steps_kept);
    change({
      entity,
      conditions: { match: "all", rules: [] },
      trigger: trigger.type === "date" ? { ...trigger, field: next.find((f) => f.kind === "date" && !f.derived)?.key ?? "created_at" }
        : trigger.type === "stage" ? { type: "quiet", days: trigger.days } : trigger.type === "changed" ? { type: "changed", fields: [] } : trigger,
    });
  }
  function move(i: number, by: number) {
    const next = [...steps];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    setSteps(next);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const list = steps.map((s) => s.step);
    const wrong =
      missing(w.conditions) ??
      list.map((s) => (s.type === "check" ? (s.conditions.rules.length === 0 ? "Add a condition to “Only go on if…”, or remove the step." : missing(s.conditions))
        : s.type === "assign" && s.how !== "company" && s.people.length === 0 ? "Choose who can become the owner."
        : s.type === "set" && !s.field ? "Choose which field to change." : null)).find(Boolean) ??
      (list.length === 0 ? "Add at least one step." : null);
    if (wrong) return setError(wrong);
    setBusy(true);
    const result = await saveWorkflow(orgSlug, id, {
      name: w.name, entity: w.entity, trigger: w.trigger, enabled: w.enabled, once: w.once, recheck: w.recheck,
      conditions: ready(w.conditions),
      steps: list.map((s) => (s.type === "check" ? { ...s, conditions: ready(s.conditions) } : s)),
    });
    setBusy(false);
    if (result.error !== null) return setError(result.error);
    toast.success(w.enabled ? "Workflow saved and on" : "Workflow saved. It's off until you turn it on.");
    router.push(base);
  }

  return (
    <form onSubmit={save} className="space-y-5">
      <Link href={base} className="inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-3.5" /> Workflows
      </Link>
      <div className="space-y-1.5">
        <Label htmlFor="wf-name">Name</Label>
        <Input id="wf-name" required maxLength={80} autoFocus={!w.name} placeholder="New lead follow-up" value={w.name} onChange={(e) => change({ name: e.target.value })} />
      </div>

      <Block title="When">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="For">
            <select
              className={selectClass} value={w.entity} disabled={!!id}
              title={id ? "This can't change later: make a new workflow instead" : undefined}
              onChange={(e) => setEntity(e.target.value as FieldEntity)}
            >
              <option value="contact">Leads and contacts</option>
              <option value="company">Companies</option>
              <option value="deal">Deals</option>
            </select>
          </Field>
          <Field label="Starts when">
            <select className={selectClass} value={trigger.type} onChange={(e) => setKind(e.target.value as Trigger["type"])}>
              <option value="added">One is added</option>
              <option value="changed">Something about it changes</option>
              <option value="quiet">Nothing happens on it for a while</option>
              {w.entity === "deal" && <option value="stage">It stays in the same stage</option>}
              <option value="date">A date comes near or has passed</option>
            </select>
          </Field>
        </div>
        {trigger.type === "changed" && (
          <Field label="Which fields">
            <PickMany
              label="Which fields" placeholder="Any field" value={trigger.fields}
              options={watchable.map((f) => ({ value: f.key, label: f.label }))}
              onChange={(chosen) => change({ trigger: { type: "changed", fields: chosen } })}
            />
          </Field>
        )}
        {(trigger.type === "quiet" || trigger.type === "stage") && (
          <Field label="After this many days" hint="Counted from when the workflow is turned on: what has been quiet for longer isn't touched.">
            <Input type="number" min={1} max={3650} required className="w-28" value={trigger.days || ""} onChange={(e) => change({ trigger: { ...trigger, days: Number(e.target.value) } })} />
          </Field>
        )}
        {trigger.type === "date" && (
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Date"><FieldSelect label="Date" fields={dates} value={trigger.field} onChange={(field) => change({ trigger: { ...trigger, field } })} /></Field>
            <Field label="Days">
              <Input type="number" min={0} max={3650} required value={String(Math.abs(trigger.days))} onChange={(e) => change({ trigger: { ...trigger, days: Number(e.target.value) * (trigger.days < 0 ? -1 : 1) } })} />
            </Field>
            <Field label="Before or after">
              <select className={selectClass} value={trigger.days < 0 ? "before" : "after"} onChange={(e) => change({ trigger: { ...trigger, days: (e.target.value === "before" ? -1 : 1) * (Math.abs(trigger.days) || 1) } })}>
                <option value="before">Before it</option>
                <option value="after">After it</option>
              </select>
            </Field>
          </div>
        )}
      </Block>

      <Block title="Only if">
        <ConditionsEditor
          key={w.entity} source={w.entity} value={w.conditions} onChange={(conditions) => change({ conditions })}
          always={`No conditions: it runs for all ${ENTITIES[w.entity][1]}.`} counts={`${ENTITIES[w.entity][1]} meet this now`}
        />
      </Block>

      <Block title="Then">
        <ol className="space-y-3">
          {steps.map(({ key, step }, i) => (
            <li key={key} className="rounded-lg border bg-background p-3">
              <div className="mb-2 flex items-center gap-2">
                <span className="flex size-5 items-center justify-center rounded-full bg-secondary text-[11px] font-semibold tabular-nums">{i + 1}</span>
                <h3 className="flex-1 text-[13.5px] font-medium">{STEP[step.type]}</h3>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp /></Button>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move step ${i + 1} down`} disabled={i === steps.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Button>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove step ${i + 1}`} onClick={() => setSteps(steps.filter((s) => s.key !== key))}><Trash2 /></Button>
              </div>
              <StepForm
                step={step} entity={w.entity} projects={projects}
                onChange={(next) => setSteps(steps.map((s) => (s.key === key ? { key, step: next } : s)))}
              />
            </li>
          ))}
        </ol>
        <select
          aria-label="Add a step" className={cn(selectClass, "w-auto font-medium")} value="" disabled={steps.length >= 30}
          onChange={(e) => setSteps([...steps, { key: Math.max(-1, ...steps.map((s) => s.key)) + 1, step: NEW_STEP[e.target.value as Step["type"]] }])}
        >
          <option value="">+ Add a step</option>
          {(Object.keys(STEP) as Step["type"][]).filter((t) => t !== "deal" || w.entity !== "deal").map((t) => <option key={t} value={t}>{STEP[t]}</option>)}
        </select>
        <p className="text-xs text-muted-foreground">
          In texts, these words are replaced by the record&apos;s own: {PLACEHOLDERS[w.entity].map((p) => `{{${p}}}`).join(" ")}
        </p>
      </Block>

      <Block title="Options">
        <Toggle id="wf-once" label="Only once for each record" checked={w.once} onChange={(once) => change({ once })}
          hint="A record that went through it never does again." />
        {steps.some((s) => s.step.type === "wait") && (
          <Toggle id="wf-recheck" label="After waiting, check “Only if” again" checked={w.recheck} onChange={(recheck) => change({ recheck })}
            hint="It stops for a record that no longer meets the conditions." />
        )}
        <Toggle id="wf-on" label="On" checked={w.enabled} onChange={(enabled) => change({ enabled })}
          hint="Turning it off also stops records that are waiting in it." />
      </Block>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button asChild variant="outline"><Link href={base}>Cancel</Link></Button>
        <Button type="submit" disabled={busy}>Save workflow</Button>
      </div>
    </form>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="space-y-3 rounded-xl border bg-card p-4">
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}
function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block min-w-0 space-y-1.5">
      <span className="block text-[13px] font-medium">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}
function Toggle({ id, label, hint, checked, onChange }: { id: string; label: string; hint: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <Label htmlFor={id}>{label}</Label>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

function StepForm({ step, entity, projects, onChange }: { step: Step; entity: FieldEntity; projects: { id: string; name: string }[]; onChange: (step: Step) => void }) {
  const { people, pipelines, fields: rows } = useCrm();
  const choices = useChoices();
  const who = (value: string, set: (who: string) => void, groups: boolean) => (
    <select className={selectClass} value={value} onChange={(e) => set(e.target.value)}>
      <option value="owner">The record&apos;s owner</option>
      {groups ? (
        <>
          <option value="admins">All admins</option>
          <option value="team">Everyone</option>
        </>
      ) : <option value="">Nobody</option>}
      {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
  );
  switch (step.type) {
    case "assign":
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="How to choose">
            <select className={selectClass} value={step.how} onChange={(e) => onChange({ ...step, how: e.target.value as "turns" })}>
              {Object.entries(HOW_TO_PICK).filter(([k]) => k !== "company" || entity !== "company").map(([k, t]) => <option key={k} value={k}>{t}</option>)}
            </select>
          </Field>
          {step.how !== "company" && (
            <Field label="People">
              <PickMany label="People" options={people.map((p) => ({ value: p.id, label: p.name }))} value={step.people} onChange={(chosen) => onChange({ ...step, people: chosen })} placeholder="Choose one or more" />
            </Field>
          )}
          <label className="flex items-center gap-2 text-[13px]">
            <Switch checked={step.only_empty ?? false} onCheckedChange={(only_empty) => onChange({ ...step, only_empty })} /> Only if it has no owner
          </label>
          {step.how !== "company" && (
            <label className="flex items-center gap-2 text-[13px]">
              <Switch checked={step.in_hours ?? false} onCheckedChange={(in_hours) => onChange({ ...step, in_hours })} /> Only people who are working now
            </label>
          )}
        </div>
      );
    case "set": {
      const fields = settable(entity, rows);
      const field = fields.find((f) => f.key === step.field);
      const options = field && choices(field);
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Field"><FieldSelect label="Field to change" empty="Choose…" fields={fields} value={step.field} onChange={(key) => onChange({ ...step, field: key, value: "" })} /></Field>
          {field && (
            <Field label="New value" hint={field.key === "close_date" ? "A number of days from then." : "Leave it empty to clear the field."}>
              {options ? (
                <select
                  className={selectClass} value={String(step.value ?? "")} required={["stage", "lifecycle"].includes(field.kind)}
                  onChange={(e) => onChange({ ...step, value: field.kind === "yesno" && e.target.value ? e.target.value === "true" : e.target.value })}
                >
                  <option value="">{["stage", "lifecycle"].includes(field.kind) ? "Choose…" : "Empty"}</option>
                  {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              ) : (
                <Input
                  type={isNumber(field.kind) || field.key === "close_date" ? "number" : field.kind === "date" ? "date" : "text"} step="any" min={field.key === "amount" || field.key === "close_date" ? 0 : undefined}
                  value={String(step.value ?? "")}
                  // Numbers of the workspace's own fields are kept as numbers.
                  onChange={(e) => onChange({ ...step, value: isNumber(field.kind) && field.key.startsWith("p:") && e.target.value ? Number(e.target.value) : e.target.value })}
                />
              )}
            </Field>
          )}
        </div>
      );
    }
    case "followup":
    case "task":
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          {step.type === "task" && (
            <div className="sm:col-span-2">
              <Field label="Project">
                <select required className={selectClass} value={step.project_id} onChange={(e) => onChange({ ...step, project_id: e.target.value })}>
                  <option value="">Choose…</option>
                  {step.project_id && !projects.some((p) => p.id === step.project_id) && <option value={step.project_id}>A project that&apos;s gone or archived</option>}
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Field>
            </div>
          )}
          <div className="sm:col-span-2">
            <Field label="Title"><Input required maxLength={300} placeholder="Call {{name}}" value={step.title} onChange={(e) => onChange({ ...step, title: e.target.value })} /></Field>
          </div>
          <div className="sm:col-span-2">
            <Field label="Details"><Textarea rows={2} maxLength={5000} value={step.text ?? ""} onChange={(e) => onChange({ ...step, text: e.target.value })} /></Field>
          </div>
          <Field label="For">{who(step.who, (v) => onChange({ ...step, who: v }), false)}</Field>
          <Field label="Due after how many days">
            <Input type="number" min={0} max={3650} required value={String(step.days ?? 0)} onChange={(e) => onChange({ ...step, days: Number(e.target.value) })} />
          </Field>
          {step.type === "task" && (
            <Field label="Priority">
              <select className={selectClass} value={step.priority ?? "none"} onChange={(e) => onChange({ ...step, priority: e.target.value })}>
                {["none", "low", "medium", "high", "urgent"].map((p) => <option key={p} value={p}>{p[0].toUpperCase() + p.slice(1)}</option>)}
              </select>
            </Field>
          )}
        </div>
      );
    case "deal":
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name"><Input maxLength={300} value={step.title} onChange={(e) => onChange({ ...step, title: e.target.value })} /></Field>
          <Field label="Stage" hint="Skipped if there's already an open deal in this pipeline.">
            <select required className={selectClass} value={step.stage_id} onChange={(e) => onChange({ ...step, stage_id: e.target.value })}>
              <option value="">Choose…</option>
              {pipelines.map((p) => (
                <optgroup key={p.id} label={p.name}>{p.stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>
              ))}
            </select>
          </Field>
          <Field label="Amount (USD)"><Input type="number" min={0} step="0.01" value={step.amount ?? ""} onChange={(e) => onChange({ ...step, amount: e.target.value })} /></Field>
        </div>
      );
    case "note":
      return <Field label="Note"><Textarea required rows={2} maxLength={5000} value={step.text} onChange={(e) => onChange({ ...step, text: e.target.value })} /></Field>;
    case "tell":
      return (
        <div className="grid gap-3">
          <Field label="Who" hint="In the app and by email, as each person chose in their notification settings.">{who(step.who, (v) => onChange({ ...step, who: v }), true)}</Field>
          <Field label="Message"><Textarea required rows={2} maxLength={5000} placeholder="{{name}} needs attention" value={step.text} onChange={(e) => onChange({ ...step, text: e.target.value })} /></Field>
        </div>
      );
    case "wait":
      return (
        <div className="grid grid-cols-2 gap-3 sm:w-72">
          <Field label="Days"><Input type="number" min={0} max={3650} required value={String(step.days)} onChange={(e) => onChange({ ...step, days: Number(e.target.value) })} /></Field>
          <Field label="Hours"><Input type="number" min={0} max={23} required value={String(step.hours)} onChange={(e) => onChange({ ...step, hours: Number(e.target.value) })} /></Field>
        </div>
      );
    case "check":
      return <ConditionsEditor source={entity} value={step.conditions} onChange={(conditions) => onChange({ ...step, conditions })} always="Add what must be true for the next steps to happen." />;
  }
}
