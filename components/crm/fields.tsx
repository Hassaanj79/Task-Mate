"use client";

import { useCrm, type CrmData } from "@/components/crm/crm-context";
import { LinkPicker, type Linked } from "@/components/crm/link-picker";
import { selectClass } from "@/components/crm/parts";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { allFields, type Field } from "@/lib/crm/fields";
import { LIFECYCLE } from "@/lib/crm/labels";
import type { Company, Contact, Deal } from "@/lib/crm/service";

// The fields of each kind of record, for the form and for editing in place.

export type FormKind = "company" | "contact" | "deal";
export type FormRecord = Company | Contact | Deal;

export type Value = string | Linked;
type Values = Record<string, Value>;
/** What a new record starts with, e.g. the company it's added from. */
export type Preset = Partial<Record<"company_id" | "contact_id", Linked>> & {
  /** A company's name. */
  name?: string;
  lifecycle?: string;
  stage?: string;
};

export function startValues(kind: FormKind, record: FormRecord | null, preset: Preset, crm: CrmData): Values {
  const values: Values = {};
  const source = { ...record } as Record<string, unknown>;
  // The hidden ones too: a new record still gets its owner and stage.
  for (const { key, type, prop } of allFields(kind, crm.fields)) {
    if (prop) source[key] = record?.properties[prop];
    if (type === "company" || type === "contact")
      values[key] = (record ? (source[type] as Linked) : preset[key as "company_id"]) ?? null;
    else if (type === "owner")
      values[key] = record ? ((source.owner as { id: string } | null)?.id ?? "") : crm.me;
    else if (type === "stage")
      values[key] = record
        ? (record as Deal).stage.id
        : (preset.stage ?? crm.pipelines[0]?.stages[0]?.id ?? "");
    else if (type === "lifecycle") values[key] = String(source[key] ?? preset.lifecycle ?? "lead");
    else if (key === "name" && !record) values[key] = preset.name ?? "";
    else values[key] = source[key] == null ? "" : String(source[key]);
  }
  return values;
}

/** Only what was changed, so two people editing different fields don't undo each other. */
export function toInput(kind: FormKind, values: Values, before: Values | null, crm: CrmData) {
  const input: Record<string, unknown> = {};
  const properties: Record<string, unknown> = {};
  for (const { key, type, prop } of allFields(kind, crm.fields)) {
    const value = values[key];
    if (before && JSON.stringify(before[key]) === JSON.stringify(value)) continue;
    let sent: unknown = value === "" ? null : value;
    if (type === "company" || type === "contact") sent = (value as Linked)?.id ?? null;
    else if (value !== "" && (type === "number" || type === "money")) sent = Number(value);
    else if (value !== "" && type === "yesno") sent = value === "true";
    if (prop) properties[prop] = sent;
    else input[key] = sent;
  }
  if (Object.keys(properties).length > 0) input.properties = properties;
  return input;
}

export function FieldInput({
  field,
  value,
  onChange,
  autoFocus,
  onNew,
}: {
  field: Field;
  value: Value;
  onChange: (value: Value) => void;
  autoFocus?: boolean;
  /** Lets a company or contact be added from the search. */
  onNew?: (name: string) => void;
}) {
  const { people, pipelines } = useCrm();
  const id = `crm-${field.key}`;
  switch (field.type) {
    case "company":
    case "contact":
      return (
        <LinkPicker
          kind={field.type}
          label={field.label}
          value={value as Linked}
          onChange={onChange}
          startOpen={autoFocus}
          onNew={onNew}
        />
      );
    case "area":
      return (
        <Textarea
          id={id}
          autoFocus={autoFocus}
          aria-label={field.label}
          required={field.required}
          rows={3}
          maxLength={10000}
          value={value as string}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case "select":
    case "yesno": {
      const options: [string, string][] =
        field.type === "yesno" ? [["true", "Yes"], ["false", "No"]] : (field.options ?? []).map((o) => [o, o]);
      // A choice that has since been taken off the list stays until it's changed.
      if (value && !options.some(([key]) => key === value)) options.push([value as string, value as string]);
      return (
        <select
          id={id}
          autoFocus={autoFocus}
          aria-label={field.label}
          required={field.required}
          className={selectClass}
          value={value as string}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">{field.required ? "Choose…" : "Empty"}</option>
          {options.map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      );
    }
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
          type={{ money: "number", url: "text" }[field.type as string] ?? field.type}
          autoFocus={autoFocus}
          aria-label={field.label}
          required={field.required}
          maxLength={10000}
          {...(field.type === "number" && { step: "any" })}
          {...(field.type === "money" && { min: 0, step: "0.01" })}
          value={value as string}
          onChange={(e) => onChange(e.target.value)}
        />
      );
  }
}
