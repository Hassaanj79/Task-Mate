"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { ConditionsEditor, missing, ready } from "@/components/crm/conditions";
import { useCrm } from "@/components/crm/crm-context";
import { selectClass } from "@/components/crm/parts";
import { Button } from "@/components/ui/button";
import { allFields } from "@/lib/crm/fields";
import { NO_CONDITIONS } from "@/lib/crm/query";
import type { FieldEntity, FieldRules } from "@/lib/crm/types";
import { cn } from "@/lib/utils";

// "Health is Risky when…": what fills in a field with choices by itself.

const MANY: Record<FieldEntity, string> = { company: "companies", contact: "leads and contacts", deal: "deals" };

export const NO_RULES: FieldRules = { only: NO_CONDITIONS, set: [{ value: "", conditions: NO_CONDITIONS }], otherwise: null };

/** A field to start from, for companies that use GetRepair. */
export const HEALTH: { label: string; options: string[]; section: string; rules: FieldRules } = {
  label: "Health",
  options: ["Good", "Watch", "Risky"],
  section: "Health",
  rules: {
    // Without a status GetRepair sent nothing: then there's nothing to judge by.
    only: { match: "all", rules: [{ field: "lifecycle", op: "is", value: ["customer", "trialing"] }, { field: "g:status", op: "filled" }] },
    set: [
      { value: "Risky", conditions: { match: "any", rules: [{ field: "g:last_login", op: "older_days", value: "14" }] } },
      {
        value: "Watch",
        conditions: {
          match: "any",
          rules: [
            { field: "g:last_login", op: "older_days", value: "7" },
            { field: "g:last_login", op: "empty" },
            { field: "g:tickets_30d", op: "less", value: "1" },
          ],
        },
      },
    ],
    otherwise: "Good",
  },
};

/** What still has to be filled in, or null. */
export function rulesMissing(rules: FieldRules, options: string[]): string | null {
  if (rules.set.length === 0) return "Add at least one rule.";
  for (const { value, conditions } of rules.set) {
    if (!options.includes(value)) return "Choose a value for each rule.";
    if (conditions.rules.length === 0) return `Say when it's ${value}: add a condition.`;
    const wrong = missing(conditions);
    if (wrong) return wrong;
  }
  if (rules.otherwise && !options.includes(rules.otherwise)) return "Choose what it is otherwise.";
  return missing(rules.only);
}
export const readyRules = (r: FieldRules): FieldRules => ({
  only: ready(r.only),
  set: r.set.map((s) => ({ value: s.value, conditions: ready(s.conditions) })),
  otherwise: r.otherwise || null,
});

export function RulesEditor({
  entity, fieldKey, options, value, onChange,
}: {
  entity: FieldEntity;
  /** The property it's kept in; a new field has none yet. */
  fieldKey?: string;
  options: string[];
  value: FieldRules;
  onChange: (value: FieldRules) => void;
}) {
  const { fields } = useCrm();
  // These would make rules go round in circles.
  const without = [
    "updated_at",
    ...(fieldKey ? [`p:${fieldKey}`] : []),
    ...allFields(entity, fields).filter((f) => f.rules).map((f) => `p:${f.prop}`),
  ];
  const { set } = value;
  const change = (i: number, patch: Partial<FieldRules["set"][number]>) =>
    onChange({ ...value, set: set.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  function move(i: number, by: number) {
    const next = [...set];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    onChange({ ...value, set: next });
  }
  // One that has since been taken off the list stays visible.
  const choices = (now: string | null) => [...new Set([...options, ...(now ? [now] : [])])].map((o) => <option key={o} value={o}>{o}</option>);
  return (
    <div className="space-y-3">
      <section aria-label="Which records" className="space-y-2 rounded-lg border p-3">
        <h3 className="text-[13px] font-medium">Only for</h3>
        <ConditionsEditor
          source={entity} value={value.only} without={without} onChange={(only) => onChange({ ...value, only })}
          always={`All ${MANY[entity]}.`} counts={MANY[entity]}
        />
      </section>
      <ol className="space-y-3">
        {set.map((s, i) => (
          <li key={i} className="space-y-2 rounded-lg border p-3">
            <div className="flex items-center gap-1.5 text-[13px] font-medium">
              <span className="shrink-0">{i === 0 ? "It's" : "Or else it's"}</span>
              <select
                aria-label={`Value of rule ${i + 1}`} className={cn(selectClass, "w-auto min-w-28")} value={s.value}
                onChange={(e) => change(i, { value: e.target.value })}
              >
                <option value="">Choose…</option>
                {choices(s.value)}
              </select>
              <span className="flex-1">when</span>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move rule ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp /></Button>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move rule ${i + 1} down`} disabled={i === set.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Button>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove rule ${i + 1}`} disabled={set.length === 1} onClick={() => onChange({ ...value, set: set.filter((_, j) => j !== i) })}><Trash2 /></Button>
            </div>
            <ConditionsEditor
              source={entity} value={s.conditions} without={without} onChange={(conditions) => change(i, { conditions })}
              always="Add what must be true." counts={s.conditions.rules.length > 0 ? `${MANY[entity]} meet this now` : undefined}
            />
          </li>
        ))}
      </ol>
      <Button
        type="button" variant="outline" size="sm" disabled={set.length >= 20}
        onClick={() => onChange({ ...value, set: [...set, { value: "", conditions: NO_CONDITIONS }] })}
      >
        <Plus /> Add rule
      </Button>
      <label className="flex items-center gap-2 text-[13px] font-medium">
        Otherwise it&apos;s
        <select
          className={cn(selectClass, "w-auto min-w-28")} value={value.otherwise ?? ""}
          onChange={(e) => onChange({ ...value, otherwise: e.target.value || null })}
        >
          <option value="">Empty</option>
          {choices(value.otherwise)}
        </select>
      </label>
      <p className="text-xs text-muted-foreground">
        The first rule that fits counts. They&apos;re checked every five minutes, and nobody can change the field by hand.
      </p>
    </div>
  );
}
