"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Bookmark, ChevronDown, LoaderCircle, Search, X } from "lucide-react";
import { toast } from "sonner";
import { useCrm } from "@/components/crm/crm-context";
import { InlineSelect } from "@/components/crm/parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { deleteView, saveView } from "@/lib/actions/crm";
import type { CrmView, ViewSection } from "@/lib/crm/types";
import { cn } from "@/lib/utils";

/** Filters live in the address, so a filtered page can be shared or saved. */
export function useFilters() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const [pending, start] = useTransition();
  function go(next: URLSearchParams, replace = false) {
    const href = next.size ? `${pathname}?${next}` : pathname;
    start(() => (replace ? router.replace(href) : router.push(href)));
  }
  function set(changes: Record<string, string | null>, replace = false) {
    const next = new URLSearchParams(search);
    if (!("page" in changes)) next.delete("page");
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    go(next, replace);
  }
  return { search, set, go, pathname, pending };
}

export type Filter = {
  key: string;
  label: string;
  options: { value: string; label: string }[];
  /** There's always a choice, e.g. a pipeline: the first option is the default. */
  required?: boolean;
  /** What no choice is called; "Any person" if left out. */
  any?: string;
};
/** A one-click view: the parameters it sets. */
export type Preset = { label: string; params: Record<string, string> };

// Parameters that change how a page looks, not what it shows.
const LAYOUT = ["cols", "sort", "view", "page", "pipeline"];

export function Toolbar({
  filters,
  presets = [],
  section,
  views = [],
  searchLabel,
  summary,
  children,
}: {
  filters: Filter[];
  presets?: Preset[];
  /** Where views are saved; none means they can't be. */
  section?: ViewSection;
  views?: CrmView[];
  /** What the search box looks through; none hides it. */
  searchLabel?: string;
  summary?: string;
  /** Buttons on the right. */
  children?: React.ReactNode;
}) {
  const { search, set, go, pending } = useFilters();
  const filtering = [...search.keys()].filter((k) => !LAYOUT.includes(k));
  const current = new URLSearchParams(search);
  current.delete("page");

  function show(params: Record<string, string>) {
    const next = new URLSearchParams(params);
    for (const key of LAYOUT) if (key !== "page" && search.get(key)) next.set(key, search.get(key)!);
    go(next);
  }
  const isShown = (params: Record<string, string>) =>
    filtering.length === Object.keys(params).length &&
    Object.entries(params).every(([k, v]) => search.get(k) === v);
  const someView = views.some((v) => v.params === current.toString());

  return (
    <div className="shrink-0 space-y-2.5 border-b bg-background px-3 py-3 md:px-5">
      {(presets.length > 0 || section || children) && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="-mx-1 flex min-w-0 items-center gap-1 overflow-x-auto px-1">
            {presets.map((p) => (
              <Chip key={p.label} active={!someView && isShown(p.params)} onClick={() => show(p.params)}>
                {p.label}
              </Chip>
            ))}
            {views.map((v) => (
              <SavedView
                key={v.id}
                view={v}
                active={v.params === current.toString()}
                onOpen={() => go(new URLSearchParams(v.params))}
              />
            ))}
            {section && filtering.length > 0 && !someView && !presets.some((p) => isShown(p.params)) && (
              <SaveView section={section} params={current.toString()} />
            )}
          </div>
          <div className="ml-auto flex items-center gap-2">{children}</div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {searchLabel && (
          <SearchBox
            label={searchLabel}
            value={search.get("q") ?? ""}
            pending={pending}
            onSearch={(q) => set({ q: q || null }, true)}
          />
        )}
        {filters.map((f) => (
          <FilterPill key={f.key} filter={f} value={search.get(f.key)} onChange={(v) => set({ [f.key]: v })} />
        ))}
        {filtering.length > 0 && (
          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => show({})}>
            Clear
          </Button>
        )}
        {summary && <p className="ml-auto text-[13px] text-muted-foreground tabular-nums">{summary}</p>}
      </div>
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "h-7 rounded-full px-3 text-[13px] font-medium whitespace-nowrap transition outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
        active ? "bg-foreground text-background" : "text-muted-foreground hover:bg-secondary hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function SavedView({ view, active, onOpen }: { view: CrmView; active: boolean; onOpen: () => void }) {
  const { orgSlug, me, isAdmin } = useCrm();
  return (
    <span className="flex items-center">
      <Chip active={active} onClick={onOpen}>
        <Bookmark className="-ml-0.5 mr-1 inline size-3" />
        {view.name}
      </Chip>
      {active && (view.created_by === me || (view.shared && isAdmin)) && (
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={`Delete the view ${view.name}`}
          onClick={async () => {
            const { error } = await deleteView(orgSlug, view.id);
            if (error) toast.error(error);
          }}
        >
          <X />
        </Button>
      )}
    </span>
  );
}

function SaveView({ section, params }: { section: ViewSection; params: string }) {
  const { orgSlug } = useCrm();
  const [open, setOpen] = useState(false);
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const { error } = await saveView(
      orgSlug,
      section,
      String(form.get("name")),
      params,
      form.get("shared") === "on",
    );
    if (error) toast.error(error);
    else setOpen(false);
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="text-primary hover:text-primary">
          <Bookmark /> Save this view
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64">
        <form onSubmit={save} className="space-y-3">
          <Input name="name" autoFocus required maxLength={60} aria-label="View name" placeholder="View name" />
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" name="shared" className="accent-(--primary-solid)" /> For the whole team
          </label>
          <Button size="sm" type="submit" className="w-full">
            Save
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}

function SearchBox({
  label,
  value,
  pending,
  onSearch,
}: {
  label: string;
  value: string;
  pending: boolean;
  onSearch: (q: string) => void;
}) {
  const [text, setText] = useState(value);
  const [sent, setSent] = useState(value);
  // The search was changed by something else: a view, Clear or the Back button.
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (value !== sent) {
      setSent(value);
      setText(value);
    }
  }
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const Icon = pending ? LoaderCircle : Search;
  return (
    <div role="search" className="relative w-full sm:w-64">
      <Icon
        className={cn(
          "pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground",
          pending && "animate-spin",
        )}
      />
      <Input
        type="search"
        aria-label="Search"
        placeholder={label}
        className="bg-card pl-8 text-[13px] md:text-[13px]"
        value={text}
        onChange={(e) => {
          const q = e.target.value;
          setText(q);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => {
            setSent(q.trim());
            onSearch(q.trim());
          }, 300);
        }}
      />
    </div>
  );
}

function FilterPill({
  filter: { key, label, options, required, any = `Any ${label.toLowerCase()}` },
  value,
  onChange,
}: {
  filter: Filter;
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const chosen = options.find((o) => o.value === value) ?? (required ? options[0] : undefined);
  const on = !!value && !required;
  return (
    <InlineSelect
      label={label}
      value={value ?? ""}
      options={required ? options : [{ value: "", label: any }, ...options]}
      onChange={(v) => onChange(v || null)}
      className={cn(
        "h-8 rounded-lg border bg-card px-2.5 text-[13px] hover:border-border-strong",
        on && "border-primary/40 bg-accent text-accent-foreground",
      )}
    >
      {!required && <span className={on ? "opacity-75" : ""}>{label}</span>}
      {/* A date chosen earlier may no longer be among the options. */}
      {(chosen || value) && <span className="max-w-40 truncate font-medium">{chosen?.label ?? value}</span>}
      <ChevronDown className="size-3.5 opacity-50" data-filter={key} />
    </InlineSelect>
  );
}
