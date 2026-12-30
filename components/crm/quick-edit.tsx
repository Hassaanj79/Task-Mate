"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Check, ExternalLink, X } from "lucide-react";
import { toast } from "sonner";
import { useCrm } from "@/components/crm/crm-context";
import {
  FieldInput,
  startValues,
  toInput,
  type FormKind,
  type FormRecord,
  type Preset,
  type Value,
} from "@/components/crm/fields";
import { Badge, InlineSelect, LifecyclePill, StagePill } from "@/components/crm/parts";
import { RecordDialog } from "@/components/crm/record-dialog";
import { asksToWin, WinDialog } from "@/components/crm/win-dialog";
import { shortDay } from "@/components/reports/format";
import { Button } from "@/components/ui/button";
import { saveRecord } from "@/lib/actions/crm";
import { shownFields, type Field } from "@/lib/crm/fields";
import { LIFECYCLE, money, phoneLink } from "@/lib/crm/labels";
import type { Contact, Deal, Stage } from "@/lib/crm/service";
import type { Lifecycle } from "@/lib/crm/types";
import { cn } from "@/lib/utils";

// Changing one thing about a record where it's shown, without opening a form.

function useSave(kind: FormKind, id: string, onSaved?: () => void) {
  const { orgSlug } = useCrm();
  const [busy, start] = useTransition();
  const save = (input: object) =>
    start(async () => {
      const { error } = await saveRecord(orgSlug, kind, id, input);
      if (error) toast.error(error);
      else onSaved?.();
    });
  return [busy, save] as const;
}

type One = { id: string; onSaved?: () => void };

export function OwnerSelect({
  kind,
  id,
  owner,
  onSaved,
}: One & { kind: FormKind; owner: { id: string; name: string } | null | undefined }) {
  const { people, canEdit } = useCrm();
  const [busy, save] = useSave(kind, id, onSaved);
  if (!canEdit)
    return owner ? (
      <span className="flex min-w-0 items-center gap-1.5 py-0.5">
        <Badge id={owner.id} name={owner.name} size="sm" />
        <span className="truncate">{owner.name}</span>
      </span>
    ) : (
      <span className="text-muted-foreground">Nobody</span>
    );
  return (
    <InlineSelect
      label="Owner"
      value={owner?.id ?? ""}
      disabled={busy}
      options={[{ value: "", label: "Nobody" }, ...people.map((p) => ({ value: p.id, label: p.name }))]}
      onChange={(v) => save({ owner: v || null })}
      className="-mx-1.5 px-1.5 py-0.5 hover:bg-secondary"
    >
      {owner ? (
        <>
          <Badge id={owner.id} name={owner.name} size="sm" />
          <span className="truncate">{owner.name}</span>
        </>
      ) : (
        <span className="text-muted-foreground">Assign</span>
      )}
    </InlineSelect>
  );
}

export function LifecycleSelect({
  kind,
  id,
  value,
  onSaved,
}: One & { kind: "company" | "contact"; value: Lifecycle }) {
  const { canEdit } = useCrm();
  const [busy, save] = useSave(kind, id, onSaved);
  if (!canEdit) return <LifecyclePill value={value} />;
  return (
    <InlineSelect
      label="Kind"
      value={value}
      disabled={busy}
      options={Object.entries(LIFECYCLE).map(([key, label]) => ({ value: key, label }))}
      onChange={(lifecycle) => save({ lifecycle })}
      className="rounded-full hover:brightness-95"
    >
      <LifecyclePill value={value} />
    </InlineSelect>
  );
}

export function StageSelect({ id, deal, onSaved }: One & { deal: Pick<Deal, "stage" | "properties" | "products"> }) {
  const { pipelines, canEdit } = useCrm();
  const { stage } = deal;
  const [winning, setWinning] = useState<Stage | null>(null);
  const [busy, save] = useSave("deal", id, () => {
    setWinning(null);
    onSaved?.();
  });
  if (!canEdit)
    return <StagePill stage={stage} stages={pipelines.find((p) => p.stages.some((s) => s.id === stage.id))?.stages ?? []} />;
  return (
    <>
    <InlineSelect
      label="Stage"
      value={stage.id}
      disabled={busy}
      options={pipelines.flatMap((p) => p.stages.map((s) => ({ value: s.id, label: s.name, group: p.name })))}
      onChange={(next) => {
        const to = pipelines.flatMap((p) => p.stages).find((s) => s.id === next);
        if (to && asksToWin(deal, to)) setWinning(to);
        else save({ stage: next });
      }}
      className="rounded-full hover:brightness-95"
    >
      <StagePill
        stage={stage}
        stages={pipelines.find((p) => p.stages.some((s) => s.id === stage.id))?.stages ?? []}
      />
    </InlineSelect>
      {winning && (
        <WinDialog
          deal={{ ...deal, id }}
          stage={winning}
          busy={busy}
          onClose={() => setWinning(null)}
          onMove={(won) => save({ stage: winning.id, ...won })}
        />
      )}
    </>
  );
}

/** Every field of a record; each can be changed by clicking it. */
export function EditableDetails({
  kind,
  record,
  section,
  onSaved,
}: {
  kind: FormKind;
  record: FormRecord;
  /** Only the fields of this section, or null for those without one. Left out: all of them. */
  section?: string | null;
  onSaved?: () => void;
}) {
  const crm = useCrm();
  const values = startValues(kind, record, {}, crm);
  const fields = shownFields(kind, crm.fields, kind === "contact" ? (record as Contact).lifecycle : undefined)
    .filter((f) => section === undefined || f.section?.toLowerCase() === section?.toLowerCase());
  const empty = fields.filter((f) => !values[f.key] && f.type !== "owner" && !f.always).map((f) => f.key);
  // One or two empty fields aren't worth hiding.
  const [all, setAll] = useState(empty.length <= 2);
  const hides = !all && empty.length > 0;
  return (
    <>
      <dl className="text-[13px]">
        {fields
          .filter((f) => !hides || !empty.includes(f.key))
          .map((f) => (
            <Row key={f.key} field={f} kind={kind} record={record} onSaved={onSaved} />
          ))}
      </dl>
      {hides && (
        <Button variant="ghost" size="xs" className="-ml-2 text-muted-foreground" onClick={() => setAll(true)}>
          Show {empty.length} empty {empty.length === 1 ? "field" : "fields"}
        </Button>
      )}
    </>
  );
}

function Row({
  field,
  kind,
  record,
  onSaved,
}: {
  field: Field;
  kind: FormKind;
  record: FormRecord;
  onSaved?: () => void;
}) {
  const crm = useCrm();
  const start = startValues(kind, record, {}, crm);
  const [editing, setEditing] = useState<Value | undefined>(undefined);
  /** The name typed for a new company or contact, while its form is open. */
  const [adding, setAdding] = useState<string | null>(null);
  const [busy, save] = useSave(kind, record.id, () => {
    setEditing(undefined);
    onSaved?.();
  });
  const value = start[field.key];

  function commit(next: Value) {
    const input = toInput(kind, { ...start, [field.key]: next }, start, crm);
    if (Object.keys(input).length === 0) setEditing(undefined);
    else save(input);
  }

  let content: React.ReactNode;
  if (field.type === "owner") content = <OwnerSelect kind={kind} id={record.id} owner={record.owner} onSaved={onSaved} />;
  else if (field.type === "stage") content = <StageSelect id={record.id} deal={record as Deal} onSaved={onSaved} />;
  else if (field.type === "lifecycle")
    content = (
      <LifecycleSelect
        kind={kind as "company"}
        id={record.id}
        value={value as Lifecycle}
        onSaved={onSaved}
      />
    );
  else if (field.rules)
    content = (
      <span title="Filled in by its rules, within five minutes of a change" className={cn("py-1 break-words", !value && "text-muted-foreground/70")}>
        {shown(field, value) || "Doesn't apply"}
      </span>
    );
  else if (editing !== undefined) {
    const picker = field.type === "company" || field.type === "contact";
    content = (
      <form
        className="flex items-start gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          commit(editing);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            setEditing(undefined);
          }
        }}
      >
        <div className="min-w-0 flex-1">
          <FieldInput
            field={field}
            value={editing}
            autoFocus
            onChange={(v) => {
              setEditing(v);
              if (picker) commit(v);
            }}
            onNew={(name) => {
              setEditing(undefined);
              setAdding(name);
            }}
          />
        </div>
        {!picker && (
          <Button type="submit" size="icon-sm" className="mt-0.5" aria-label="Save" disabled={busy}>
            <Check />
          </Button>
        )}
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          className="mt-0.5"
          aria-label="Cancel"
          onClick={() => setEditing(undefined)}
        >
          <X />
        </Button>
      </form>
    );
  } else {
    const link = linkFor(field, value, crm.orgSlug);
    content = (
      <span className="flex min-h-7 items-center gap-1">
        {!crm.canEdit ? (
          <span className={cn("min-w-0 flex-1 py-1 break-words whitespace-pre-wrap", !value && "text-muted-foreground/70")}>
            {shown(field, value) || "–"}
          </span>
        ) : <button
          type="button"
          aria-label={`Edit ${field.label.toLowerCase()}`}
          onClick={() => setEditing(value)}
          className={cn(
            "-mx-1.5 min-w-0 flex-1 rounded-md px-1.5 py-1 text-left break-words whitespace-pre-wrap outline-none hover:bg-secondary focus-visible:ring-3 focus-visible:ring-ring/40",
            !value && "text-muted-foreground/70",
          )}
        >
          {shown(field, value) || "Add"}
        </button>}
        {link &&
          (link.startsWith("/") ? (
            <Button asChild size="icon-xs" variant="ghost">
              <Link href={link} aria-label={`Open ${field.label.toLowerCase()}`}>
                <ExternalLink />
              </Link>
            </Button>
          ) : (
            <Button asChild size="icon-xs" variant="ghost">
              <a href={link} target="_blank" rel="noreferrer" aria-label={`Open ${field.label.toLowerCase()}`}>
                <ExternalLink />
              </a>
            </Button>
          ))}
      </span>
    );
  }
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2 border-b py-1 last:border-0">
      <dt className="pt-1.5 text-xs text-muted-foreground">{field.label}</dt>
      <dd className="flex min-h-7 min-w-0 flex-col justify-center">{content}</dd>
      {/* Outside the form above: its own submit would reach that one too. */}
      {adding !== null && (field.type === "company" || field.type === "contact") && (
        <RecordDialog
          kind={field.type}
          preset={newOne(kind, record, adding)}
          onClose={() => setAdding(null)}
          onSaved={(id) => save({ [field.key]: id })}
        />
      )}
    </div>
  );
}

/** What a company or contact added from another record starts with. */
function newOne(kind: FormKind, record: FormRecord, name: string): Preset {
  if (kind === "contact") return { name, lifecycle: (record as Contact).lifecycle };
  return { name, company_id: (record as Deal).company };
}

export function shown(field: Field, value: Value): string {
  if (!value) return "";
  if (typeof value === "object") return value.name;
  if (field.type === "money" && Number.isFinite(Number(value))) return money(Number(value));
  if (field.type === "number" && Number.isFinite(Number(value))) return Number(value).toLocaleString("en-US");
  if (field.type === "date" && /^\d{4}-\d\d-\d\d$/.test(value)) return shortDay(value);
  if (field.type === "yesno") return { true: "Yes", false: "No" }[value] ?? value;
  return value;
}

function linkFor(field: Field, value: Value, orgSlug: string): string | null {
  if (!value) return null;
  if (typeof value === "object")
    return `/${orgSlug}/crm/${field.type === "company" ? "companies" : "contacts"}/${value.id}`;
  if (field.type === "email") return `mailto:${value}`;
  if (field.type === "tel") return phoneLink(value);
  if (field.key === "domain") return webLink(value);
  if (field.type === "url") return /^https?:\/\//i.test(value) ? value : webLink(value);
  return null;
}

export { phoneLink };
/** Only a plain domain becomes a link. */
export const webLink = (domain: string) => (/^[a-z0-9.-]+$/i.test(domain) ? `https://${domain}` : null);
