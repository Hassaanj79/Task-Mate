"use client";

import { PageTitle } from "@/components/app/page-header";
import { useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, Pencil, Plus, Trash2, Zap } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDelete } from "@/components/crm/confirm";
import { useCrm } from "@/components/crm/crm-context";
import { HEALTH, NO_RULES, readyRules, RulesEditor, rulesMissing } from "@/components/crm/field-rules";
import { Pill, selectClass, TextLink } from "@/components/crm/parts";
import { Notice } from "@/components/reports/parts";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { addField, deleteField, editField, orderFields } from "@/lib/actions/crm";
import { allFields, canRequire, sectionsOf, storedKey, TYPE_LABEL, type Field } from "@/lib/crm/fields";
import { fieldLabel } from "@/lib/crm/labels";
import type { FieldEntity, FieldFor, FieldRules, FieldType } from "@/lib/crm/types";
import { cn } from "@/lib/utils";

const TABS = [
  { key: "leads", label: "Leads", entity: "contact", other: "others" },
  { key: "contacts", label: "Contacts", entity: "contact", other: "leads" },
  { key: "companies", label: "Companies", entity: "company", other: null },
  { key: "deals", label: "Deals", entity: "deal", other: null },
] as const;
const TYPES: FieldType[] = ["text", "area", "number", "money", "date", "select", "yesno", "url", "email", "tel"];
const FOR: Record<FieldFor, string> = {
  all: "Leads and contacts",
  leads: "Only leads",
  others: "Only contacts that aren't leads",
};
const records = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "record" : "records"}`;

type Counts = { entity: FieldEntity; key: string; records: number }[];
/** The field being edited, or what a new one starts with. */
type Form = { field: Field | null; key?: string; label?: string; health?: boolean };

export function FieldSettings({ counts }: { counts: Counts | null }) {
  const { orgSlug, fields: rows } = useCrm();
  const [tab, setTab] = useState<(typeof TABS)[number]>(TABS[0]);
  const [form, setForm] = useState<Form | null>(null);
  const [deleting, setDeleting] = useState<Field | null>(null);
  const [busy, start] = useTransition();
  const { entity } = tab;

  const every = allFields(entity, rows);
  const listed = every.filter((f) => f.applies !== tab.other);
  const countOf = (f: Field) => counts?.find((c) => c.entity === entity && c.key === f.prop)?.records ?? 0;
  const taken = new Set(every.map(storedKey));
  const found = (counts ?? []).filter((c) => c.entity === entity && !taken.has(c.key));

  const run = (work: () => Promise<{ error: string | null }>) =>
    start(async () => {
      const { error } = await work();
      if (error) toast.error(error);
    });

  function move(i: number, by: number) {
    // Swaps two neighbours of this tab; fields of the other tab stay where they are.
    const keys = every.map((f) => f.key);
    const a = keys.indexOf(listed[i].key);
    const b = keys.indexOf(listed[i + by].key);
    [keys[a], keys[b]] = [keys[b], keys[a]];
    run(() => orderFields(orgSlug, entity, keys));
  }

  if (!counts)
    return (
      <Notice>
        Changing fields isn&apos;t set up yet. Someone with access to the database needs to apply migration 0032.
      </Notice>
    );
  return (
    <div className="space-y-5">
      <PageTitle
        text="What the CRM keeps about each record. Only admins can change this."
        action={
          <Button size="sm" onClick={() => setForm({ field: null })}>
            <Plus /> Add field
          </Button>
        }
      />

      <div role="group" aria-label="Fields of" className="flex gap-1 overflow-x-auto border-b">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            aria-pressed={t === tab}
            onClick={() => setTab(t)}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-[13.5px] font-medium transition",
              t === tab ? "border-(--tone) text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      {entity === "contact" && (
        <p className="text-[13px] text-muted-foreground">
          A lead is a contact that isn&apos;t a customer yet, so they share their fields. Any field can be kept to
          one of the two.
        </p>
      )}

      {entity === "company" && !every.some((f) => f.rules || f.label.toLowerCase() === "health") && (
        <section className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4">
          <Zap className="size-4 shrink-0 text-primary" />
          <div className="min-w-0 flex-1 basis-60">
            <h2 className="text-[13.5px] font-medium">Customer health that fills itself in</h2>
            <p className="text-xs text-muted-foreground">
              Good, Watch or Risky, by the last login, tickets, Iris use or anything else GetRepair sends. You decide the rules.
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={() => setForm({ field: null, health: true })}>Set up Health</Button>
        </section>
      )}

      <ul className={cn("divide-y rounded-xl border bg-card transition-opacity", busy && "opacity-60")}>
        {listed.map((f, i) => (
          <li key={f.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 pr-2 pl-4">
            <div className={cn("min-w-0 flex-1 basis-44", f.hidden && "opacity-50")}>
              <p className="flex flex-wrap items-center gap-1.5 text-[13.5px] font-medium">
                <span className="break-words">{f.label}</span>
                {f.required && <Pill>Required</Pill>}
                {f.hidden && <Pill>Hidden</Pill>}
                {f.applies === "leads" && <Pill>Leads only</Pill>}
                {f.applies === "others" && <Pill>Not on leads</Pill>}
                {f.section && <Pill tone="info">{f.section}</Pill>}
                {f.rules && <Pill tone="good">Fills itself in</Pill>}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {TYPE_LABEL[f.type]}
                {f.type === "select" && `: ${f.options!.join(", ")}`}
                {!f.id && " · Built in"}
              </p>
              {f.rules && (
                <p className="text-xs">
                  <TextLink href={`/${orgSlug}/settings/crm/workflows/new?field=${f.id}`}>Create a task when it changes</TextLink>
                </p>
              )}
            </div>
            <div className="flex shrink-0">
              <Icon label={`Move ${f.label} up`} disabled={busy || i === 0} onClick={() => move(i, -1)}>
                <ArrowUp />
              </Icon>
              <Icon label={`Move ${f.label} down`} disabled={busy || i === listed.length - 1} onClick={() => move(i, 1)}>
                <ArrowDown />
              </Icon>
              <Icon label={`Edit ${f.label}`} onClick={() => setForm({ field: f })}>
                <Pencil />
              </Icon>
              <Icon
                label={f.locked ? `${f.label} can't be hidden` : `${f.hidden ? "Show" : "Hide"} ${f.label}`}
                disabled={busy || f.locked}
                onClick={() => run(() => editField(orgSlug, entity, f.key, { hidden: !f.hidden }))}
              >
                {f.hidden ? <EyeOff /> : <Eye />}
              </Icon>
              <Icon
                label={f.id ? `Delete ${f.label}` : `${f.label} is built in: hide it instead`}
                disabled={busy || !f.id}
                onClick={() => setDeleting(f)}
              >
                <Trash2 />
              </Icon>
            </div>
          </li>
        ))}
      </ul>

      {found.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold">Also on your records</h2>
          <p className="mb-2 text-[13px] text-muted-foreground">
            Brought in by an import or the API. Make a field of one to edit it and use it as a column.
          </p>
          <ul className="divide-y rounded-xl border bg-card">
            {found.map((c) => (
              <li key={c.key} className="flex items-center gap-3 py-2 pr-2 pl-4 text-[13.5px]">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{fieldLabel(c.key)}</span>
                  <span className="text-xs text-muted-foreground">{records(c.records)}</span>
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={`Make a field of ${fieldLabel(c.key)}`}
                  onClick={() => setForm({ field: null, key: c.key, label: fieldLabel(c.key).slice(0, 80) })}
                >
                  Make a field
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {form && <FieldDialog entity={entity} form={form} onClose={() => setForm(null)} />}
      {deleting && (
        <ConfirmDelete
          title={`Delete the field ${deleting.label}?`}
          text={
            countOf(deleting) > 0
              ? `Its value is removed from ${records(countOf(deleting))}. The change log keeps what they were. To keep the values, hide the field instead.`
              : "No record has a value for it."
          }
          onClose={() => setDeleting(null)}
          onConfirm={() => run(() => deleteField(orgSlug, deleting.id!))}
        />
      )}
    </div>
  );
}

function Icon({ label, ...props }: { label: string } & React.ComponentProps<typeof Button>) {
  return <Button type="button" variant="ghost" size="icon-sm" aria-label={label} title={label} {...props} />;
}

function FieldDialog({ entity, form, onClose }: { entity: FieldEntity; form: Form; onClose: () => void }) {
  const { orgSlug, fields: rows } = useCrm();
  const { field } = form;
  const builtIn = !!field && !field.id;
  const start = form.health ? HEALTH : null;
  const [label, setLabel] = useState(field?.label ?? form.label ?? start?.label ?? "");
  const [type, setType] = useState<Field["type"]>(field?.type ?? (start ? "select" : "text"));
  const [options, setOptions] = useState((field?.options ?? start?.options)?.join("\n") ?? "");
  const [required, setRequired] = useState(field?.required ?? false);
  const [applies, setApplies] = useState<FieldFor>(field?.applies ?? "all");
  const [section, setSection] = useState(field?.section ?? start?.section ?? "");
  const [rules, setRules] = useState<FieldRules | null>(field?.rules ?? start?.rules ?? null);
  const list = [...new Set(options.split("\n").map((o) => o.trim()).filter(Boolean))];
  /** Only the workspace's own fields with choices can have rules. */
  const canRule = type === "select" && !builtIn;
  const sections = sectionsOf(allFields(entity, rows));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A record can't exist without these, whatever is set here.
  const always = builtIn && field.locked;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const wrong = canRule && rules && rulesMissing(rules, list);
    if (wrong) return setError(wrong);
    const next = canRule && rules ? readyRules(rules) : null;
    const input = {
      ...(label.trim() !== field?.label && { label }),
      ...(type === "select" && { options: list }),
      ...(canRequire({ type }) && !always && { required: next ? false : required }),
      // Left out when nothing changed: it needs migration 0061.
      ...(JSON.stringify(next) !== JSON.stringify(field?.rules ? readyRules(field.rules) : null) && { rules: next }),
      ...(entity === "contact" && !always && { applies_to: applies }),
      ...(section.trim() !== (field?.section ?? "") && { section: section.trim() || null }),
    };
    setBusy(true);
    const result = field
      ? await editField(orgSlug, entity, field.key, input)
      : await addField(orgSlug, { ...input, entity, type, ...(form.key && { key: form.key }) });
    setBusy(false);
    if (result.error !== null) return setError(result.error);
    toast.success(next ? "Saved, and filled in for all records" : field ? "Field saved" : "Field added");
    onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={cn("max-h-[90dvh] overflow-y-auto", canRule && rules ? "sm:max-w-2xl" : "sm:max-w-md")}>
        <form onSubmit={save} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{field ? "Edit field" : "Add field"}</DialogTitle>
            <DialogDescription className="sr-only">Name, type and use of the field.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="field-label">Name</Label>
            <Input id="field-label" autoFocus required maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="field-type">Type</Label>
            <select
              id="field-type"
              className={cn(selectClass, "disabled:opacity-60")}
              value={type}
              disabled={!!field}
              onChange={(e) => setType(e.target.value as FieldType)}
            >
              {(field ? [field.type] : TYPES).map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABEL[t]}
                </option>
              ))}
            </select>
            {field && (
              <p className="text-xs text-muted-foreground">The type can&apos;t change once records use it.</p>
            )}
          </div>
          {type === "select" && (
            <div className="space-y-1.5">
              <Label htmlFor="field-options">Choices, one per line</Label>
              <Textarea id="field-options" required rows={5} value={options} onChange={(e) => setOptions(e.target.value)} />
              {field && (
                <p className="text-xs text-muted-foreground">
                  Records with a choice you remove or rename keep the old one until someone changes it.
                </p>
              )}
            </div>
          )}
          {canRule && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <Label htmlFor="field-rules">Fill it in by rules</Label>
                  <p className="text-xs text-muted-foreground">
                    {field && !field.rules && rules ? "This replaces the values records have now." : "For example Risky when the last login was more than 14 days ago."}
                  </p>
                </div>
                <Switch id="field-rules" checked={!!rules} onCheckedChange={(on) => setRules(on ? (field?.rules ?? NO_RULES) : null)} />
              </div>
              {rules && <RulesEditor entity={entity} fieldKey={field?.prop} options={list} value={rules} onChange={setRules} />}
              {field?.rules && !rules && <p className="text-xs text-muted-foreground">Records keep the value they have, and people can change it again.</p>}
            </div>
          )}
          {entity === "contact" && !always && (
            <div className="space-y-1.5">
              <Label htmlFor="field-for">Shown on</Label>
              <select id="field-for" className={selectClass} value={applies} onChange={(e) => setApplies(e.target.value as FieldFor)}>
                {Object.entries(FOR).map(([key, text]) => (
                  <option key={key} value={key}>
                    {text}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="field-section">Section</Label>
            <Input id="field-section" list="field-sections" maxLength={60} placeholder="Details" value={section} onChange={(e) => setSection(e.target.value)} />
            <datalist id="field-sections">{sections.map((s) => <option key={s} value={s} />)}</datalist>
            <p className="text-xs text-muted-foreground">
              For example Health. Fields with the same section share a card, which you can drag to any side of the page. Empty: with the details.
            </p>
          </div>
          {canRequire({ type }) && !always && !(canRule && rules) && (
            <div className="flex items-center justify-between gap-4">
              <div>
                <Label htmlFor="field-required">Required</Label>
                <p className="text-xs text-muted-foreground">
                  The form can&apos;t be saved without it. Imports and the API can.
                </p>
              </div>
              <Switch id="field-required" checked={required} onCheckedChange={setRequired} />
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {field ? "Save" : "Add field"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
