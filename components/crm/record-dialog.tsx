"use client";

import { useState } from "react";
import { useCrm, type CrmData } from "@/components/crm/crm-context";
import { LinkPicker, type Linked } from "@/components/crm/link-picker";
import { selectClass } from "@/components/crm/parts";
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
import { Textarea } from "@/components/ui/textarea";
import { saveRecord } from "@/lib/actions/crm";
import { LIFECYCLE } from "@/lib/crm/labels";
import type { Company, Contact, Deal } from "@/lib/crm/service";

export type FormKind = "company" | "contact" | "deal";
export type FormRecord = Company | Contact | Deal;

type Field = {
  key: string;
  label: string;
  type?: "text" | "email" | "tel" | "number" | "date" | "area" | "owner" | "lifecycle" | "company" | "contact" | "stage";
  wide?: boolean;
  required?: boolean;
};

const FIELDS: Record<FormKind, Field[]> = {
  company: [
    { key: "name", label: "Name", wide: true, required: true },
    { key: "domain", label: "Website domain" },
    { key: "phone", label: "Phone", type: "tel" },
    { key: "lifecycle", label: "Kind", type: "lifecycle" },
    { key: "owner", label: "Owner", type: "owner" },
    { key: "industry", label: "Industry" },
    { key: "address", label: "Address" },
    { key: "city", label: "City" },
    { key: "state", label: "State" },
    { key: "zip", label: "ZIP" },
    { key: "country", label: "Country" },
    { key: "description", label: "Description", type: "area", wide: true },
  ],
  contact: [
    { key: "first_name", label: "First name" },
    { key: "last_name", label: "Last name" },
    { key: "email", label: "Email", type: "email" },
    { key: "phone", label: "Phone", type: "tel" },
    { key: "company_id", label: "Company", type: "company" },
    { key: "job_title", label: "Job title" },
    { key: "lifecycle", label: "Kind", type: "lifecycle" },
    { key: "owner", label: "Owner", type: "owner" },
    { key: "description", label: "Description", type: "area", wide: true },
  ],
  deal: [
    { key: "name", label: "Name", wide: true, required: true },
    { key: "stage", label: "Stage", type: "stage", wide: true },
    { key: "amount", label: "Amount (USD)", type: "number" },
    { key: "close_date", label: "Expected close", type: "date" },
    { key: "company_id", label: "Company", type: "company" },
    { key: "contact_id", label: "Contact", type: "contact" },
    { key: "owner", label: "Owner", type: "owner" },
    { key: "description", label: "Description", type: "area", wide: true },
  ],
};

type Value = string | Linked;
type Values = Record<string, Value>;
/** What a new record starts with, e.g. the company it's added from. */
export type Preset = Partial<Record<"company_id" | "contact_id", Linked>> & { lifecycle?: string; stage?: string };

function startValues(kind: FormKind, record: FormRecord | null, preset: Preset, crm: CrmData): Values {
  const values: Values = {};
  const source = (record ?? {}) as Record<string, unknown>;
  for (const { key, type } of FIELDS[kind]) {
    if (type === "company" || type === "contact")
      values[key] = (record ? (source[type] as Linked) : preset[key as "company_id"]) ?? null;
    else if (type === "owner")
      values[key] = record ? ((source.owner as { id: string } | null)?.id ?? "") : crm.me;
    else if (type === "stage")
      values[key] = record
        ? (record as Deal).stage.id
        : (preset.stage ?? crm.pipelines[0]?.stages[0]?.id ?? "");
    else if (type === "lifecycle") values[key] = String(source[key] ?? preset.lifecycle ?? "lead");
    else values[key] = source[key] == null ? "" : String(source[key]);
  }
  return values;
}

/** Only what was changed, so two people editing different fields don't undo each other. */
function toInput(kind: FormKind, values: Values, before: Values | null) {
  const input: Record<string, unknown> = {};
  for (const { key, type } of FIELDS[kind]) {
    const value = values[key];
    if (before && JSON.stringify(before[key]) === JSON.stringify(value)) continue;
    if (type === "company" || type === "contact") input[key] = (value as Linked)?.id ?? null;
    else if (type === "number") input[key] = value === "" ? null : Number(value);
    else input[key] = value === "" ? null : value;
  }
  return input;
}

/** Render it only while it's open, so every opening starts afresh. */
export function RecordDialog({
  kind,
  record = null,
  preset = {},
  onClose,
  onSaved,
}: {
  kind: FormKind;
  /** The record to edit, or null for a new one. */
  record?: FormRecord | null;
  preset?: Preset;
  onClose: () => void;
  onSaved?: (id: string) => void;
}) {
  const crm = useCrm();
  const [start] = useState(() => startValues(kind, record, preset, crm));
  const [values, setValues] = useState(start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (key: string, value: Value) => setValues((v) => ({ ...v, [key]: value }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const input = toInput(kind, values, record ? start : null);
    if (record && Object.keys(input).length === 0) return onClose();
    setBusy(true);
    setError(null);
    const result = await saveRecord(crm.orgSlug, kind, record?.id ?? null, input);
    setBusy(false);
    if (result.error !== null) return setError(result.error);
    onClose();
    onSaved?.(result.data.id);
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <form onSubmit={save} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{record ? `Edit ${kind}` : `New ${kind}`}</DialogTitle>
            <DialogDescription className="sr-only">Details of the {kind}.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            {FIELDS[kind].map((f) => (
              <div key={f.key} className={f.wide ? "min-w-0 sm:col-span-2" : "min-w-0"}>
                <label htmlFor={`crm-${f.key}`} className="mb-1.5 block text-sm font-medium">
                  {f.label}
                </label>
                <FieldInput field={f} value={values[f.key]} onChange={(v) => set(f.key, v)} />
              </div>
            ))}
          </div>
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
              {record ? "Save" : `Add ${kind}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function FieldInput({
  field,
  value,
  onChange,
}: {
  field: Field;
  value: Value;
  onChange: (value: Value) => void;
}) {
  const { people, pipelines } = useCrm();
  const id = `crm-${field.key}`;
  switch (field.type) {
    case "company":
    case "contact":
      return <LinkPicker kind={field.type} label={field.label} value={value as Linked} onChange={onChange} />;
    case "area":
      return (
        <Textarea
          id={id}
          rows={3}
          maxLength={10000}
          value={value as string}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case "owner":
    case "lifecycle":
    case "stage":
      return (
        <select
          id={id}
          className={selectClass}
          value={value as string}
          onChange={(e) => onChange(e.target.value)}
        >
          {field.type === "owner" && (
            <>
              <option value="">Nobody</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </>
          )}
          {field.type === "lifecycle" &&
            Object.entries(LIFECYCLE).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          {field.type === "stage" &&
            pipelines.map((p) => (
              <optgroup key={p.id} label={p.name}>
                {p.stages.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </optgroup>
            ))}
        </select>
      );
    default:
      return (
        <Input
          id={id}
          type={field.type ?? "text"}
          required={field.required}
          {...(field.type === "number" && { min: 0, step: "0.01" })}
          value={value as string}
          onChange={(e) => onChange(e.target.value)}
        />
      );
  }
}
