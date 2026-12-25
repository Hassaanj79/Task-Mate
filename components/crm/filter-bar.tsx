"use client";

import { useFilters, type Filter } from "@/components/crm/filters";
import { selectClass } from "@/components/crm/parts";
import { cn } from "@/lib/utils";

/** A row of drop-downs that filter the page. */
export function FilterBar({ filters }: { filters: (Filter & { any?: string | null })[] }) {
  const { search, set } = useFilters();
  return (
    <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2 md:px-4">
      {filters.map((f) => (
        <label key={f.key} className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
          {f.label}
          <select
            className={cn(selectClass, "w-auto max-w-48 text-foreground")}
            value={search.get(f.key) ?? ""}
            onChange={(e) => set({ [f.key]: e.target.value || null })}
          >
            {/* any: null when the first option is the default */}
            {f.any !== null && <option value="">{f.any ?? "Any"}</option>}
            {f.options?.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  );
}
