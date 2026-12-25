"use client";

import { useState, useTransition } from "react";
import { Columns3, Filter as FilterIcon, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDelete } from "@/components/crm/confirm";
import { useCrm } from "@/components/crm/crm-context";
import { FilterPanel, useFilters, type Filter } from "@/components/crm/filters";
import { LifecyclePill, selectClass, StagePill, TextLink } from "@/components/crm/parts";
import { Pages } from "@/components/crm/pages-nav";
import { RecordDialog, type FormKind } from "@/components/crm/record-dialog";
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
import { LIFECYCLE, money, PAGE_SIZE } from "@/lib/crm/labels";
import type { Company, Contact, Deal } from "@/lib/crm/service";
import type { CrmView, Lifecycle } from "@/lib/crm/types";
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
const COLUMNS = {
  owner: { key: "owner", label: "Owner", cell: (r) => r.owner?.name },
  lifecycle: { key: "lifecycle", label: "Kind", cell: (r) => <LifecyclePill value={r.lifecycle as Lifecycle} /> },
  company: {
    key: "company",
    label: "Company",
    cell: (r, base) => r.company && <TextLink href={`${base}/companies/${r.company.id}`}>{r.company.name}</TextLink>,
  },
  created: {
    key: "created",
    label: "Added",
    sort: "newest",
    cell: (r) => r.created_at && shortDay(dayKey(r.created_at)),
  },
  updated: {
    key: "updated",
    label: "Changed",
    sort: "updated",
    cell: (r) => r.updated_at && shortDay(dayKey(r.updated_at)),
  },
} satisfies Record<string, Column>;

const CONTACT_COLUMNS: Column[] = [
  text("email", "Email"),
  text("phone", "Phone"),
  COLUMNS.company,
  COLUMNS.owner,
  COLUMNS.created,
  COLUMNS.lifecycle,
  text("job_title", "Job title"),
  COLUMNS.updated,
];

const SECTIONS: Record<
  ListSection,
  { kind: FormKind; path: string; one: string; search: string; columns: Column[]; shown: string[] }
> = {
  leads: {
    kind: "contact",
    path: "contacts",
    one: "lead",
    search: "Name, email or phone",
    columns: CONTACT_COLUMNS.filter((c) => c.key !== "lifecycle"),
    shown: ["email", "phone", "company", "owner", "created"],
  },
  contacts: {
    kind: "contact",
    path: "contacts",
    one: "contact",
    search: "Name, email or phone",
    columns: CONTACT_COLUMNS,
    shown: ["email", "phone", "company", "lifecycle", "owner"],
  },
  companies: {
    kind: "company",
    path: "companies",
    one: "company",
    search: "Name, domain, phone or city",
    columns: [
      text("domain", "Domain"),
      text("phone", "Phone"),
      text("city", "City"),
      text("state", "State"),
      COLUMNS.lifecycle,
      COLUMNS.owner,
      text("industry", "Industry"),
      COLUMNS.created,
      COLUMNS.updated,
    ],
    shown: ["domain", "phone", "city", "state", "lifecycle", "owner"],
  },
  deals: {
    kind: "deal",
    path: "deals",
    one: "deal",
    search: "Deal name",
    columns: [
      { key: "stage", label: "Stage", cell: (r) => r.stage && <StagePill stage={r.stage} /> },
      { key: "pipeline", label: "Pipeline", cell: (r) => r.pipeline?.name },
      {
        key: "amount",
        label: "Amount",
        sort: "amount",
        number: true,
        cell: (r) => (r.amount == null ? null : money(r.amount)),
      },
      COLUMNS.company,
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
      COLUMNS.owner,
      COLUMNS.created,
      COLUMNS.updated,
    ],
    shown: ["stage", "pipeline", "amount", "company", "close_date", "owner"],
  },
};

export function ListView({
  section,
  rows,
  total,
  page,
  filters,
  views,
  actions,
}: {
  section: ListSection;
  rows: (Company | Contact | Deal)[];
  total: number;
  page: number;
  filters: Filter[];
  views: CrmView[];
  actions?: React.ReactNode;
}) {
  const { orgSlug } = useCrm();
  const base = `/${orgSlug}/crm`;
  const { search, set } = useFilters();
  const config = SECTIONS[section];
  const [adding, setAdding] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  // Rows chosen on another page or before a filter don't count.
  const selected = rows.filter((r) => chosen.has(r.id)).map((r) => r.id);

  const shown = search.get("cols")?.split(",") ?? config.shown;
  const columns = config.columns.filter((c) => shown.includes(c.key));
  const sort = search.get("sort") ?? "newest";

  function toggleColumn(key: string) {
    const next = config.columns.map((c) => c.key).filter((k) => (k === key ? !shown.includes(k) : shown.includes(k)));
    set({ cols: next.join(",") || "none" });
  }

  const sortable = (c: { label: string; sort?: string }) =>
    c.sort ? (
      <button
        type="button"
        onClick={() => set({ sort: c.sort === "newest" ? null : c.sort! })}
        className="hover:text-foreground"
      >
        {c.label}
        {sort === c.sort && <span aria-hidden> {c.sort === "name" || c.sort === "close_date" ? "↑" : "↓"}</span>}
      </button>
    ) : (
      c.label
    );
  const sortState = (value?: string) =>
    value && sort === value ? (value === "name" || value === "close_date" ? "ascending" : "descending") : undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <aside
        aria-label="Filters"
        className={cn(
          "shrink-0 overflow-y-auto border-b bg-card md:block md:w-60 md:border-r md:border-b-0",
          !filtersOpen && "hidden",
        )}
      >
        <FilterPanel section={section} filters={filters} views={views} searchLabel={config.search} />
      </aside>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex min-h-12 flex-wrap items-center gap-2 border-b px-3 py-2 md:px-4">
          {selected.length > 0 ? (
            <Bulk kind={config.kind} ids={selected} onDone={() => setChosen(new Set())} />
          ) : (
            <>
              <Button
                variant="outline"
                size="sm"
                className="md:hidden"
                aria-expanded={filtersOpen}
                onClick={() => setFiltersOpen(!filtersOpen)}
              >
                <FilterIcon /> Filters
              </Button>
              <p className="text-[13px] text-muted-foreground">
                {total.toLocaleString("en-US")} {total === 1 ? "record" : "records"}
              </p>
              <div className="ml-auto flex items-center gap-2">
                {actions}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm">
                      <Columns3 /> <span className="max-sm:sr-only">Columns</span>
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48">
                    {config.columns.map((c) => (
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
                <Button size="sm" onClick={() => setAdding(true)}>
                  <Plus /> New {config.one}
                </Button>
              </div>
            </>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {rows.length === 0 ? (
            <p className="px-6 py-20 text-center text-sm text-muted-foreground">
              {search.size > 0 ? "Nothing matches these filters." : `No ${section} yet. Add the first one.`}
            </p>
          ) : (
            <table className="w-full text-[13px]">
              <thead className="sticky top-0 z-10 bg-background">
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="w-10 py-2 pl-3 md:pl-4">
                    <Checkbox
                      aria-label="Choose all on this page"
                      checked={selected.length === rows.length ? true : selected.length > 0 ? "indeterminate" : false}
                      onCheckedChange={(on) => setChosen(new Set(on === true ? rows.map((r) => r.id) : []))}
                    />
                  </th>
                  <th scope="col" className="px-2 py-2 font-medium" aria-sort={sortState("name")}>
                    {sortable({ label: "Name", sort: "name" })}
                  </th>
                  {columns.map((c) => (
                    <th
                      key={c.key}
                      scope="col"
                      aria-sort={sortState(c.sort)}
                      className={cn("px-2 py-2 font-medium whitespace-nowrap", c.number && "text-right")}
                    >
                      {sortable(c)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className={cn("border-b hover:bg-muted/50", chosen.has(r.id) && "bg-muted")}>
                    <td className="py-2 pl-3 md:pl-4">
                      <Checkbox
                        aria-label={`Choose ${r.name}`}
                        checked={chosen.has(r.id)}
                        onCheckedChange={() => {
                          const next = new Set(chosen);
                          if (!next.delete(r.id)) next.add(r.id);
                          setChosen(next);
                        }}
                      />
                    </td>
                    <td className="max-w-72 truncate px-2 py-2">
                      <TextLink href={`${base}/${config.path}/${r.id}`}>{r.name}</TextLink>
                    </td>
                    {columns.map((c) => (
                      <td
                        key={c.key}
                        className={cn("max-w-56 truncate px-2 py-2", c.number && "text-right tabular-nums")}
                      >
                        {c.cell(r as AnyRow, base) || <span className="text-muted-foreground/60">–</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <Pages page={page} pages={Math.ceil(total / PAGE_SIZE)} />
      </div>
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

  return (
    <>
      <span className="text-[13px] font-medium">{records} chosen</span>
      <select
        aria-label="Set owner"
        className={cn(selectClass, "w-36")}
        value=""
        disabled={busy}
        onChange={(e) => {
          const owner = e.target.value === "none" ? null : e.target.value;
          apply(() => updateRecords(orgSlug, kind, ids, { owner }), `Owner set on ${records}`);
        }}
      >
        <option value="">Set owner…</option>
        <option value="none">Nobody</option>
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      {kind !== "deal" && (
        <select
          aria-label="Set kind"
          className={cn(selectClass, "w-36")}
          value=""
          disabled={busy}
          onChange={(e) => {
            const lifecycle = e.target.value;
            apply(() => updateRecords(orgSlug, kind, ids, { lifecycle }), `Kind set on ${records}`);
          }}
        >
          <option value="">Set kind…</option>
          {Object.entries(LIFECYCLE).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      )}
      {isAdmin && (
        <Button variant="destructive" size="sm" disabled={busy} onClick={() => setDeleting(true)}>
          <Trash2 /> Delete
        </Button>
      )}
      <Button variant="ghost" size="sm" onClick={onDone}>
        Cancel
      </Button>
      {deleting && (
        <ConfirmDelete
          title={`Delete ${records}?`}
          text="They can't be brought back. The change log keeps what they contained."
          onClose={() => setDeleting(false)}
          onConfirm={() => apply(() => deleteRecords(orgSlug, kind, ids), `Deleted ${records}`)}
        />
      )}
    </>
  );
}
