"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Bookmark, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useCrm } from "@/components/crm/crm-context";
import { selectClass } from "@/components/crm/parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { deleteView, saveView } from "@/lib/actions/crm";
import type { CrmView, ViewSection } from "@/lib/crm/types";
import { cn } from "@/lib/utils";

/** Filters live in the address, so a filtered page can be shared or saved. */
export function useFilters() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  function set(changes: Record<string, string | null>) {
    const next = new URLSearchParams(search);
    if (!("page" in changes)) next.delete("page");
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    router.push(next.size ? `${pathname}?${next}` : pathname);
  }
  return { search, set, pathname };
}

export type Filter = {
  key: string;
  label: string;
  /** Without options it's a date. */
  options?: { value: string; label: string }[];
};

export function FilterPanel({
  section,
  filters,
  views,
  searchLabel,
}: {
  section: ViewSection;
  filters: Filter[];
  views: CrmView[];
  /** What the search box looks through; none hides it. */
  searchLabel?: string;
}) {
  const { search, set } = useFilters();
  const active = filters.some((f) => search.get(f.key)) || !!search.get("q");
  return (
    <div className="space-y-4 p-3 md:p-4">
      {searchLabel && (
        <form
          // Starts afresh when the address changes, e.g. on Clear.
          key={search.get("q") ?? ""}
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            set({ q: String(new FormData(e.currentTarget).get("q")).trim() || null });
          }}
        >
          <Input name="q" type="search" aria-label="Search" placeholder={searchLabel} defaultValue={search.get("q") ?? ""} />
        </form>
      )}
      <Views section={section} views={views} canSave={active} />
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold text-muted-foreground">Filter by</h2>
          {active && (
            <Button
              variant="link"
              size="xs"
              onClick={() => set({ q: null, ...Object.fromEntries(filters.map((f) => [f.key, null])) })}
            >
              Clear
            </Button>
          )}
        </div>
        {filters.map((f) => (
          <label key={f.key} className="block text-[13px] font-medium">
            <span className="mb-1 block">{f.label}</span>
            {f.options ? (
              <select
                className={cn(selectClass, search.get(f.key) && "border-ring")}
                value={search.get(f.key) ?? ""}
                onChange={(e) => set({ [f.key]: e.target.value || null })}
              >
                <option value="">Any</option>
                {f.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : (
              <Input
                type="date"
                value={search.get(f.key) ?? ""}
                onChange={(e) => set({ [f.key]: e.target.value || null })}
              />
            )}
          </label>
        ))}
      </div>
    </div>
  );
}

function Views({ section, views, canSave }: { section: ViewSection; views: CrmView[]; canSave: boolean }) {
  const { orgSlug, me, isAdmin } = useCrm();
  const router = useRouter();
  const { search, pathname } = useFilters();
  const [naming, setNaming] = useState(false);
  const current = new URLSearchParams(search);
  current.delete("page");

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const result = await saveView(
      orgSlug,
      section,
      String(form.get("name")),
      current.toString(),
      form.get("shared") === "on",
    );
    if (result.error !== null) return toast.error(result.error);
    setNaming(false);
  }

  return (
    <div className="space-y-1.5">
      {views.length > 0 && <h2 className="text-xs font-semibold text-muted-foreground">Saved views</h2>}
      {views.map((v) => (
        <div key={v.id} className="group flex items-center gap-1">
          <button
            type="button"
            onClick={() => router.push(`${pathname}?${v.params}`)}
            className={cn(
              "min-w-0 flex-1 truncate rounded-md px-2 py-1 text-left text-[13px] hover:bg-muted",
              current.toString() === v.params && "bg-accent font-medium text-accent-foreground",
            )}
          >
            {v.name}
          </button>
          {(v.created_by === me || (v.shared && isAdmin)) && (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Delete the view ${v.name}`}
              onClick={async () => {
                const { error } = await deleteView(orgSlug, v.id);
                if (error) toast.error(error);
              }}
            >
              <Trash2 />
            </Button>
          )}
        </div>
      ))}
      {naming ? (
        <form onSubmit={save} className="space-y-2 rounded-lg border p-2">
          <Input name="name" autoFocus required maxLength={60} aria-label="View name" placeholder="View name" />
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" name="shared" /> For the whole team
          </label>
          <div className="flex gap-1.5">
            <Button size="xs" type="submit">
              Save
            </Button>
            <Button size="xs" type="button" variant="ghost" onClick={() => setNaming(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        canSave && (
          <Button variant="outline" size="xs" onClick={() => setNaming(true)}>
            <Bookmark /> Save this view
          </Button>
        )
      )}
    </div>
  );
}
