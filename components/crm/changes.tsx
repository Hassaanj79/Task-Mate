"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import { useCrm } from "@/components/crm/crm-context";
import { TextLink } from "@/components/crm/parts";
import { allFields } from "@/lib/crm/fields";
import { changedText, ENTITY, fieldLabel, VIA } from "@/lib/crm/labels";
import type { Change } from "@/lib/crm/service";
import { relativeTime } from "@/lib/format";

const SECTION: Partial<Record<Change["entity"], string>> = {
  company: "companies",
  contact: "contacts",
  deal: "deals",
};
const REFERENCE = new Set(["owner_id", "company_id", "contact_id", "deal_id", "pipeline_id", "stage_id"]);

const LOOK = { created: [Plus, "green"], updated: [Pencil, "blue"], deleted: [Trash2, "red"] } as const;

type Names = Map<string, string>;

function Fields({ change, names }: { change: Change; names: Names }) {
  const { fields } = useCrm();
  const { entity } = change;
  const known = entity === "company" || entity === "contact" || entity === "deal" ? allFields(entity, fields) : [];
  const labelOf = (name: string) =>
    known.find((f) => (f.prop ?? f.key.replace(/_id$/, "")) === name.replace(/_id$/, ""))?.label ?? fieldLabel(name);
  // Field sets (properties, getrepair) are shown field by field.
  const rows = Object.entries(change.changes).flatMap(([field, [before, after]]) => {
    if (field === "properties" || field === "getrepair") {
      const a = (before ?? {}) as Record<string, unknown>;
      const b = (after ?? {}) as Record<string, unknown>;
      return [...new Set([...Object.keys(a), ...Object.keys(b)])]
        // Sent without a value is the same as not sent.
        .filter((k) => (a[k] ?? null) !== (b[k] ?? null))
        .map((k) => [k, a[k], b[k]] as const);
    }
    return [[field, before, after] as const];
  });
  const show = (field: string, value: unknown) => {
    if (change.entity === "field" && field === "rules") return value ? (value === change.changes.rules?.[0] ? "earlier rules" : "new rules") : "none";
    if (typeof value === "string" && REFERENCE.has(field))
      return names.get(value) ?? (field === "owner_id" ? "a former member" : "a deleted record");
    const text = changedText(field, value);
    return text.length > 200 ? `${text.slice(0, 200)}…` : text;
  };
  if (rows.length === 0) return null;
  return (
    <ul className="mt-1 space-y-0.5 text-xs">
      {rows.map(([field, before, after]) => (
        <li key={field} className="break-words">
          <span className="font-medium">{labelOf(field)}:</span>{" "}
          {change.action === "updated" ? (
            <>
              <span className="text-muted-foreground line-through">{show(field, before)}</span>
              {" → "}
              {show(field, after)}
            </>
          ) : (
            show(field, change.action === "deleted" ? before : after)
          )}
        </li>
      ))}
    </ul>
  );
}

export function ChangeItem({
  change: c,
  names,
  base,
  withRecord = false,
  brief = false,
}: {
  change: Change;
  /** Names of the people, stages and records the changes mention, by id. */
  names: Names;
  base: string;
  withRecord?: boolean;
  /** Leaves out what a new or deleted record contained. */
  brief?: boolean;
}) {
  const section = SECTION[c.entity];
  const [Icon, tone] = LOOK[c.action];
  return (
    <article className="flex gap-3 py-3">
      <span
        data-tone={tone}
        className="tone-soft mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full"
      >
        <Icon className="size-3.5" />
      </span>
      <div className="min-w-0 flex-1 text-[13px]">
        <p>
          <span className="font-medium">{c.actor?.name ??
              (c.via === "system" ? "The system"
              : c.via === "workflow" || c.via === "routing" ? `${VIA[c.via]} “${c.api_key}”`
              : "Former member")}</span>{" "}
          {c.action} {withRecord ? `the ${ENTITY[c.entity]} ` : `this ${ENTITY[c.entity]}`}
          {withRecord &&
            (section && c.action !== "deleted" ? (
              <TextLink href={`${base}/${section}/${c.record_id}`}>{c.label}</TextLink>
            ) : (
              <span className="font-medium">{c.label}</span>
            ))}
          <span className="text-xs text-muted-foreground">
            {c.actor && VIA[c.via] && ` ${VIA[c.via]}`}
            {c.actor && c.api_key && `, key “${c.api_key}”`}
            {" · "}
            <time dateTime={c.created_at} title={c.created_at} suppressHydrationWarning>
              {relativeTime(c.created_at)}
            </time>
          </span>
        </p>
        {(!brief || c.action === "updated") && <Fields change={c} names={names} />}
      </div>
    </article>
  );
}
