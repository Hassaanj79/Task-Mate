"use client";

import { useEffect, useState } from "react";
import { ChevronDown, Plus, X } from "lucide-react";
import { useCrm } from "@/components/crm/crm-context";
import { selectClass } from "@/components/crm/parts";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { countMatching } from "@/lib/actions/crm-automation";
import { ACTIVITY, KIND, LIFECYCLE } from "@/lib/crm/labels";
import {
  isFact, isNumber, needsValue, OP, opsFor, queryFields,
  type Conditions, type Op, type QueryField, type Rule, type Source,
} from "@/lib/crm/query";
import { cn } from "@/lib/utils";

// "Only when…": the conditions of workflows, routing rules and reports.

type Option = { value: string; label: string };

/** The values a field can have, when that's a fixed list. */
export function useChoices(me = false) {
  const { people, pipelines } = useCrm();
  const list = (words: Record<string, string>): Option[] => Object.entries(words).map(([value, label]) => ({ value, label }));
  return (f: QueryField): Option[] | null => {
    switch (f.kind) {
      case "person": return [...(me ? [{ value: "me", label: "Whoever is looking" }] : []), ...people.map((p) => ({ value: p.id, label: p.name }))];
      case "pipeline": return pipelines.map((p) => ({ value: p.id, label: p.name }));
      case "stage":
        return pipelines.flatMap((p) => p.stages.map((s) => ({ value: s.id, label: pipelines.length > 1 ? `${p.name}: ${s.name}` : s.name })));
      case "stage_kind": return list(KIND);
      case "lifecycle": return list(LIFECYCLE);
      case "activity": return list(ACTIVITY);
      case "followup": return list({ open: "To do", late: "Late", done: "Done" });
      case "yesno": return list({ true: "Yes", false: "No" });
      case "choice": return (f.options ?? []).map((o) => ({ value: o, label: o }));
      default: return null;
    }
  };
}

export function FieldSelect({
  fields, value, onChange, label, empty,
}: {
  fields: QueryField[];
  value: string;
  onChange: (key: string) => void;
  label: string;
  /** The text for no field at all. */
  empty?: string;
}) {
  const facts = fields.filter((f) => isFact(f.key));
  const of = fields.filter((f) => !f.key.startsWith("company:") && !isFact(f.key));
  const company = fields.filter((f) => f.key.startsWith("company:") && !isFact(f.key));
  const option = (f: QueryField) => <option key={f.key} value={f.key}>{f.label}</option>;
  return (
    <select aria-label={label} className={selectClass} value={value} onChange={(e) => onChange(e.target.value)}>
      {empty !== undefined && <option value="">{empty}</option>}
      {value && !fields.some((f) => f.key === value) && <option value={value}>A deleted field</option>}
      {company.length + facts.length === 0 ? of.map(option) : (
        <>
          <optgroup label="The record">{of.map(option)}</optgroup>
          {company.length > 0 && <optgroup label="Its company">{company.map(option)}</optgroup>}
          {facts.length > 0 && <optgroup label="GetRepair account">{facts.map(option)}</optgroup>}
        </>
      )}
    </select>
  );
}

/** Any number of these, in a drop-down with checkboxes. */
export function PickMany({
  options, value, onChange, label, placeholder = "Choose…",
}: {
  options: Option[];
  value: string[];
  onChange: (value: string[]) => void;
  label: string;
  placeholder?: string;
}) {
  const names = value.map((v) => options.find((o) => o.value === v)?.label ?? "Something deleted");
  // In the order they were chosen; what's gone stays until it's unticked.
  const all = [...options, ...value.filter((v) => !options.some((o) => o.value === v)).map((v) => ({ value: v, label: "Something deleted" }))];
  return (
    <Popover modal>
      <PopoverTrigger asChild>
        <button type="button" aria-label={label} className={cn(selectClass, "flex items-center gap-1 text-left")}>
          <span className={cn("min-w-0 flex-1 truncate", names.length === 0 && "text-muted-foreground")}>
            {names.join(", ") || placeholder}
          </span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="max-h-72 w-64 gap-0 overflow-y-auto p-1">
        {all.length === 0 && <p className="p-3 text-center text-[13px] text-muted-foreground">Nothing to choose from.</p>}
        {all.map((o) => (
          <label key={o.value} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] hover:bg-muted">
            <Checkbox
              checked={value.includes(o.value)}
              onCheckedChange={(on) => onChange(on === true ? [...value, o.value] : value.filter((v) => v !== o.value))}
            />
            <span className="min-w-0 break-words">{o.label}</span>
          </label>
        ))}
      </PopoverContent>
    </Popover>
  );
}

const asList = (v: Rule["value"]) => (Array.isArray(v) ? v : v ? [v] : []);

function RuleRow({
  rule, fields, me, onChange, onRemove,
}: {
  rule: Rule;
  fields: QueryField[];
  me: boolean;
  onChange: (rule: Rule) => void;
  onRemove: () => void;
}) {
  const choices = useChoices(me);
  const field = fields.find((f) => f.key === rule.field);
  const options = field && choices(field);
  const ops = field ? opsFor(field.kind) : [rule.op];
  const plain = Array.isArray(rule.value) ? rule.value.join(", ") : (rule.value ?? "");
  const daysOp = rule.op.endsWith("_days");
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-1.5 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.2fr)_auto]">
      <FieldSelect
        label="Field" fields={fields} value={rule.field}
        onChange={(key) => {
          const next = fields.find((f) => f.key === key)!;
          onChange({ field: key, op: opsFor(next.kind)[0], value: next.kind === "date" ? "30" : undefined });
        }}
      />
      <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove this condition" className="sm:order-last" onClick={onRemove}>
        <X />
      </Button>
      <select
        aria-label="Comparison" className={selectClass} value={rule.op}
        onChange={(e) => {
          const op = e.target.value as Op;
          const same = (a: Op, b: Op) => a.endsWith("_days") === b.endsWith("_days") && ["before", "after"].includes(a) === ["before", "after"].includes(b);
          onChange({ ...rule, op, value: same(op, rule.op) ? rule.value : undefined });
        }}
      >
        {ops.map((op) => <option key={op} value={op}>{OP[op]}</option>)}
      </select>
      <div className="min-w-0 max-sm:col-span-2">
        {!needsValue(rule.op) ? null : options ? (
          <PickMany label="Value" options={options} value={asList(rule.value)} onChange={(value) => onChange({ ...rule, value })} />
        ) : (
          <Input
            aria-label={daysOp ? "Days" : "Value"} className="h-8" value={plain}
            type={daysOp || (field && isNumber(field.kind)) ? "number" : rule.op === "before" || rule.op === "after" ? "date" : "text"}
            min={daysOp ? 0 : undefined} step={daysOp ? 1 : "any"}
            placeholder={daysOp ? "Days" : rule.op === "is" && field?.kind === "text" ? "One or more, with commas" : "Value"}
            onChange={(e) => onChange({ ...rule, value: e.target.value })}
          />
        )}
      </div>
    </div>
  );
}

/** Commas in "is" and "is not" separate the values. */
export function ready(c: Conditions): Conditions {
  return {
    match: c.match,
    rules: c.rules.map(({ field, op, value }) => ({
      field, op,
      ...(needsValue(op) && {
        value: typeof value === "string" && (op === "is" || op === "is_not")
          ? value.split(",").map((v) => v.trim()).filter(Boolean)
          : (value ?? ""),
      }),
    })),
  };
}
/** What's missing, or null. */
export function missing(c: Conditions): string | null {
  return c.rules.some((r) => needsValue(r.op) && asList(r.value).every((v) => !v.trim())) ? "Fill in or remove the empty condition." : null;
}

export function ConditionsEditor({
  source, value, onChange, me = false, counts, always, without,
}: {
  source: Source;
  value: Conditions;
  onChange: (value: Conditions) => void;
  /** Offer "whoever is looking" for people. */
  me?: boolean;
  /** Say how many records match now. */
  counts?: string;
  /** What it says without conditions. */
  always: string;
  /** Fields that can't be used here. */
  without?: string[];
}) {
  const { fields: rows, orgSlug } = useCrm();
  const fields = queryFields(source, rows).filter((f) => !without?.includes(f.key));
  const [count, setCount] = useState<{ key: string; n: number } | null>(null);
  const key = JSON.stringify([source, ready(value)]);
  const complete = !missing(value);

  useEffect(() => {
    if (!counts || !complete) return;
    let current = true;
    const timer = setTimeout(async () => {
      const [of, conditions] = JSON.parse(key);
      const result = await countMatching(orgSlug, of, conditions);
      if (current && result.error === null) setCount({ key, n: result.data });
    }, 400);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [key, counts, complete, orgSlug]);

  const set = (rules: Rule[]) => onChange({ ...value, rules });
  return (
    <div className="space-y-2">
      {value.rules.length === 0 && <p className="text-[13px] text-muted-foreground">{always}</p>}
      {value.rules.length > 1 && (
        <p className="flex items-center gap-1.5 text-[13px]">
          Meets
          <select
            aria-label="How conditions combine" className={cn(selectClass, "w-auto")} value={value.match}
            onChange={(e) => onChange({ ...value, match: e.target.value as "all" })}
          >
            <option value="all">all</option>
            <option value="any">any</option>
          </select>
          of these:
        </p>
      )}
      {value.rules.map((rule, i) => (
        <RuleRow
          key={i} rule={rule} fields={fields} me={me}
          onChange={(r) => set(value.rules.map((x, j) => (j === i ? r : x)))}
          onRemove={() => set(value.rules.filter((_, j) => j !== i))}
        />
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button" variant="outline" size="sm" disabled={value.rules.length >= 30}
          onClick={() => set([...value.rules, { field: fields[0].key, op: opsFor(fields[0].kind)[0] }])}
        >
          <Plus /> Add condition
        </Button>
        {counts && complete && count?.key === key && (
          <span className="text-xs text-muted-foreground" role="status">
            {count.n.toLocaleString("en-US")} {counts}
          </span>
        )}
      </div>
    </div>
  );
}
