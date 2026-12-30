"use client";

import { EmptyState } from "@/components/app/empty-state";
import { useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Columns3, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDelete } from "@/components/crm/confirm";
import { useCrm } from "@/components/crm/crm-context";
import type { FormKind } from "@/components/crm/fields";
import { Pages } from "@/components/crm/pages-nav";
import { Badge, InlineSelect, TextLink } from "@/components/crm/parts";
import { usePeek } from "@/components/crm/peek";
import { LifecycleSelect, OwnerSelect, phoneLink, shown as shownValue, StageSelect } from "@/components/crm/quick-edit";
import { RecordDialog } from "@/components/crm/record-dialog";
import { Toolbar, useFilters, type Filter, type Preset } from "@/components/crm/toolbar";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { shortDay } from "@/components/reports/format";
import { deleteRecords, updateRecords } from "@/lib/actions/crm";
import { dayKey } from "@/lib/dates";
import { allFields, shownFields } from "@/lib/crm/fields";
import { LIFECYCLE, money, PAGE_SIZE } from "@/lib/crm/labels";
import type { Company, Contact, Deal } from "@/lib/crm/service";
import type { CrmField, CrmView } from "@/lib/crm/types";
import { cn } from "@/lib/utils";

export type ListSection = "leads" | "contacts" | "companies" | "deals";
type AnyRow = { id: string; name: string } & Partial<Omit<Company, "id" | "name">> &
  Partial<Omit<Contact, "id" | "name">> &
  Partial<Omit<Deal, "id" | "name">>;

type Column = {
  key: string;
  label: string;
  /** The sort value in the address; none means it can't be sorted. */
  sort?: string;
  number?: boolean;
  cell: (row: AnyRow, base: string) => React.ReactNode;
};

const text = (key: keyof AnyRow, label: string): Column => ({
  key,
  label,
  cell: (r) => r[key] as string | null,
});
const outside = (key: "email" | "phone", label: string, href: (v: string) => string): Column => ({
  key,
  label,
  cell: (r) =>
    r[key] && (
      <a href={href(r[key])} className="underline-offset-4 hover:text-primary hover:underline">
        {r[key]}
      </a>
    ),
});
const phone = outside("phone", "Phone", phoneLink);
const owner = (kind: FormKind): Column => ({
  key: "owner",
  label: "Owner",
  cell: (r) => <OwnerSelect kind={kind} id={r.id} owner={r.owner} />,
});
const lifecycle = (kind: "company" | "contact"): Column => ({
  key: "lifecycle",
  label: "Kind",
  cell: (r) => <LifecycleSelect kind={kind} id={r.id} value={r.lifecycle!} />,
});
const company: Column = {
  key: "company",
  label: "Company",
  cell: (r, base) => r.company && <TextLink href={`${base}/companies/${r.company.id}`}>{r.company.name}</TextLink>,
};
const created: Column = {
  key: "created",
  label: "Added",
  sort: "newest",
  cell: (r) => r.created_at && shortDay(dayKey(r.created_at)),
};
const updated: Column = {
  key: "updated",
  label: "Changed",
  sort: "updated",
  cell: (r) => r.updated_at && shortDay(dayKey(r.updated_at)),
};

const CONTACT_COLUMNS: Column[] = [
  company,
  outside("email", "Email", (v) => `mailto:${v}`),
  phone,
  lifecycle("contact"),
  owner("contact"),
  text("job_title", "Job title"),
  created,
  updated,
];

const SECTIONS: Record<
  ListSection,
  { kind: FormKind; path: string; one: string; search: string; columns: Column[]; shown: string[] }
> = {
  leads: {
    kind: "contact",
    path: "contacts",
    one: "lead",
    search: "Search leads",
    columns: CONTACT_COLUMNS,
    shown: ["company", "email", "phone", "lifecycle", "owner", "created"],
  },
  contacts: {
    kind: "contact",
    path: "contacts",
    one: "contact",
    search: "Search contacts",
    columns: CONTACT_COLUMNS,
    shown: ["company", "email", "phone", "lifecycle", "owner"],
  },
  companies: {
    kind: "company",
    path: "companies",
    one: "company",
    search: "Search companies",
    columns: [
      text("domain", "Website"),
      phone,
      text("city", "City"),
      text("state", "State"),
      lifecycle("company"),
      owner("company"),
      {
        key: "payments",
        label: "Payments",
        number: true,
        cell: (r) => (typeof r.properties?.payments === "number" ? money(r.properties.payments) : null),
      },
      text("industry", "Industry"),
      created,
      updated,
    ],
    shown: ["domain", "phone", "city", "state", "lifecycle", "owner", "payments"],
  },
  deals: {
    kind: "deal",
    path: "deals",
    one: "deal",
    search: "Search deals",
    columns: [
      { key: "stage", label: "Stage", cell: (r) => r.stage && <StageSelect id={r.id} deal={{ stage: r.stage, properties: r.properties ?? {} }} /> },
      {
        key: "amount",
        label: "Amount",
        sort: "amount",
        number: true,
        cell: (r) => (r.amount == null ? null : money(r.amount)),
      },
      company,
      {
        key: "contact",
        label: "Contact",
        cell: (r, base) =>
          r.contact && <TextLink href={`${base}/contacts/${r.contact.id}`}>{r.contact.name}</TextLink>,
      },
      {
        key: "close_date",
        label: "Expected close",
        sort: "close_date",
        cell: (r) => r.close_date && shortDay(r.close_date),
      },
      owner("deal"),
      { key: "pipeline", label: "Pipeline", cell: (r) => r.pipeline?.name },
      created,
      updated,
    ],
    shown: ["stage", "amount", "company", "close_date", "owner", "pipeline"],
  },
};

/** The built-in columns as the workspace renamed or hid them, and one for each of its own fields. */
function withFields(columns: Column[], section: ListSection, kind: FormKind, rows: CrmField[]): Column[] {
  const lifecycle = section === "leads" ? "lead" : undefined;
  const shownKeys = shownFields(kind, rows, lifecycle);
  const fieldOf = (key: string) => (key === "company" || key === "contact" ? `${key}_id` : key);
  const every = allFields(kind, rows);
  const kept = columns.flatMap((c) => {
    const field = every.find((f) => f.key === fieldOf(c.key));
    if (!field) return [c];
    if (!shownKeys.some((f) => f.key === field.key)) return [];
    return [field.renamed ? { ...c, label: field.label } : c];
  });
  const own = shownKeys
    .filter((f) => f.id)
    .map((f): Column => ({
      key: f.key,
      label: f.label,
      number: f.type === "number" || f.type === "money",
      cell: (r) => {
        const value = r.properties?.[f.prop!];
        return value == null ? null : shownValue(f, String(value));
      },
    }));
  // Before the dates it was added and changed.
  return [...kept.filter((c) => c !== created && c !== updated), ...own, created, updated];
}

/** Names and expected dates run upwards; the rest have the newest or largest first. */
const ascends = (sort: string) => sort === "name" || sort === "close_date";

export function ListView({
  section,
  rows,
  total,
  page,
  filters,
  presets,
  views,
  actions,
}: {
  section: ListSection;
  rows: (Company | Contact | Deal)[];
  total: number;
  page: number;
  filters: Filter[];
  presets: Preset[];
  views: CrmView[];
  actions?: React.ReactNode;
}) {
  const { orgSlug, fields, canEdit } = useCrm();
  const base = `/${orgSlug}/crm`;
  const openPeek = usePeek();
  const { search, set, pending } = useFilters();
  const config = SECTIONS[section];
  const [adding, setAdding] = useState(false);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  // Rows chosen on another page or before a filter don't count.
  const selected = rows.filter((r) => chosen.has(r.id)).map((r) => r.id);

  const shown = search.get("cols")?.split(",") ?? config.shown;
  const available = withFields(config.columns, section, config.kind, fields);
  const columns = available.filter((c) => shown.includes(c.key));
  const sort = search.get("sort") ?? "newest";
  const filtering = ["q", ...filters.map((f) => f.key)].some((k) => search.get(k));

  function toggleColumn(key: string) {
    const next = available.map((c) => c.key).filter((k) => (k === key ? !shown.includes(k) : shown.includes(k)));
    set({ cols: next.join(",") || "none" });
  }

  function heading({ label, sort: by }: { label: string; sort?: string }) {
    if (!by) return label;
    const Arrow = ascends(by) ? ArrowUp : ArrowDown;
    return (
      <button
        type="button"
        onClick={() => set({ sort: by === "newest" ? null : by })}
        className={cn("group/sort inline-flex items-center gap-1 hover:text-foreground", sort === by && "text-foreground")}
      >
        {label}
        <Arrow className={cn("size-3", sort !== by && "opacity-0 group-hover/sort:opacity-40")} aria-hidden />
      </button>
    );
  }
  const sortState = (by?: string) => (by && sort === by ? (ascends(by) ? "ascending" : "descending") : undefined);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <Toolbar
        section={section}
        filters={filters}
        presets={presets}
        views={views}
        searchLabel={config.search}
        summary={`${total.toLocaleString("en-US")} ${total === 1 ? config.one : section}`}
      >
        {actions}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" aria-label="Choose columns">
              <Columns3 /> <span className="max-sm:hidden">Columns</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-h-96 w-56 overflow-y-auto">
            {available.map((c) => (
              <DropdownMenuCheckboxItem
                key={c.key}
                checked={shown.includes(c.key)}
                onCheckedChange={() => toggleColumn(c.key)}
                onSelect={(e) => e.preventDefault()}
              >
                {c.label}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {canEdit && (
          <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
            <Plus /> New {config.one}
          </Button>
        )}
      </Toolbar>
      <div className={cn("min-h-0 flex-1 overflow-auto bg-card transition-opacity", pending && "opacity-60")}>
        {rows.length === 0 ? (
          <EmptyState className="border-0" title={filtering ? "Nothing matches these filters" : `No ${section} yet`}>
            {!filtering && canEdit && (
              <Button size="sm" onClick={() => setAdding(true)}>
                <Plus /> Add the first {config.one}
              </Button>
            )}
          </EmptyState>
        ) : (
          <table className="w-full text-[13px]">
            <thead className="tone-soft sticky top-0 z-10 shadow-[inset_0_-1px_0_var(--border)]">
              <tr className="text-left text-xs">
                <th className={canEdit ? "w-10 py-2.5 pl-3 md:pl-5" : "w-3 py-2.5"}>
                  {canEdit && <Checkbox
                    aria-label="Choose all on this page"
                    checked={selected.length === rows.length ? true : selected.length > 0 ? "indeterminate" : false}
                    onCheckedChange={(on) => setChosen(new Set(on === true ? rows.map((r) => r.id) : []))}
                  />}
                </th>
                <th scope="col" className="px-2.5 font-medium" aria-sort={sortState("name")}>
                  {heading({ label: "Name", sort: "name" })}
                </th>
                {columns.map((c) => (
                  <th
                    key={c.key}
                    scope="col"
                    aria-sort={sortState(c.sort)}
                    className={cn("px-2.5 font-medium whitespace-nowrap", c.number && "text-right")}
                  >
                    {heading(c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                // The whole row is a bigger target for the mouse; the name is the
                // button for the keyboard.
                <tr
                  key={r.id}
                  onClick={(e) => {
                    if (!(e.target as HTMLElement).closest("a, button, select, input, label"))
                      openPeek({ kind: config.kind, id: r.id });
                  }}
                  className={cn("h-11.5 cursor-pointer border-b hover:bg-muted/60", chosen.has(r.id) && "bg-accent/60")}
                >
                  <td className={cn(canEdit && "pl-3 md:pl-5")}>
                    {canEdit && <Checkbox
                      aria-label={`Choose ${r.name}`}
                      checked={chosen.has(r.id)}
                      onCheckedChange={() => {
                        const next = new Set(chosen);
                        if (!next.delete(r.id)) next.add(r.id);
                        setChosen(next);
                      }}
                    />}
                  </td>
                  <td className="max-w-72 min-w-44 px-2.5">
                    <button
                      type="button"
                      onClick={() => openPeek({ kind: config.kind, id: r.id })}
                      className="flex max-w-full items-center gap-2.5 rounded-md text-left font-medium outline-none hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/40"
                    >
                      <Badge id={r.id} name={r.name} square={config.kind !== "contact"} />
                      <span className="truncate">{r.name}</span>
                    </button>
                  </td>
                  {columns.map((c) => (
                    <td
                      key={c.key}
                      className={cn("max-w-60 truncate px-2.5", c.number && "text-right font-medium tabular-nums")}
                    >
                      {c.cell(r as AnyRow, base) || <span className="text-muted-foreground/50">–</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <Pages page={page} pages={Math.ceil(total / PAGE_SIZE)} />
      {selected.length > 0 && <Bulk kind={config.kind} ids={selected} onDone={() => setChosen(new Set())} />}
      {adding && (
        <RecordDialog
          kind={config.kind}
          onClose={() => setAdding(false)}
          onSaved={() => toast.success(`${config.one[0].toUpperCase()}${config.one.slice(1)} added`)}
        />
      )}
    </div>
  );
}

function Bulk({ kind, ids, onDone }: { kind: FormKind; ids: string[]; onDone: () => void }) {
  const { orgSlug, people, isAdmin } = useCrm();
  const [busy, start] = useTransition();
  const [deleting, setDeleting] = useState(false);
  const records = `${ids.length} ${ids.length === 1 ? "record" : "records"}`;

  const apply = (work: () => Promise<{ error: string | null }>, done: string) =>
    start(async () => {
      const { error } = await work();
      if (error) toast.error(error);
      else {
        toast.success(done);
        onDone();
      }
    });
  const button = "h-7 rounded-md px-2.5 text-[13px] font-medium hover:bg-background/15";

  return (
    <div
      role="region"
      aria-label="Change the chosen records"
      className="absolute bottom-14 left-1/2 z-20 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-1 overflow-x-auto rounded-xl bg-foreground py-1.5 pr-1.5 pl-3.5 text-background shadow-lg"
    >
      <span className="mr-2 text-[13px] font-medium whitespace-nowrap">{records} chosen</span>
      <InlineSelect
        label="Set owner"
        value=""
        disabled={busy}
        options={[
          { value: "", label: "Set owner…" },
          { value: "none", label: "Nobody" },
          ...people.map((p) => ({ value: p.id, label: p.name })),
        ]}
        onChange={(v) =>
          v && apply(() => updateRecords(orgSlug, kind, ids, { owner: v === "none" ? null : v }), `Owner set on ${records}`)
        }
        className={button}
      >
        Set owner
      </InlineSelect>
      {kind !== "deal" && (
        <InlineSelect
          label="Set kind"
          value=""
          disabled={busy}
          options={[
            { value: "", label: "Set kind…" },
            ...Object.entries(LIFECYCLE).map(([value, label]) => ({ value, label })),
          ]}
          onChange={(v) => v && apply(() => updateRecords(orgSlug, kind, ids, { lifecycle: v }), `Kind set on ${records}`)}
          className={button}
        >
          Set kind
        </InlineSelect>
      )}
      {isAdmin && (
        <button type="button" disabled={busy} onClick={() => setDeleting(true)} className={cn(button, "flex items-center gap-1.5")}>
          <Trash2 className="size-3.5" /> Delete
        </button>
      )}
      <button type="button" aria-label="Cancel" onClick={onDone} className={cn(button, "px-1.5")}>
        <X className="size-4" />
      </button>
      {deleting && (
        <ConfirmDelete
          title={`Delete ${records}?`}
          text="They can't be brought back. The change log keeps what they contained."
          onClose={() => setDeleting(false)}
          onConfirm={() => apply(() => deleteRecords(orgSlug, kind, ids), `Deleted ${records}`)}
        />
      )}
    </div>
  );
}
