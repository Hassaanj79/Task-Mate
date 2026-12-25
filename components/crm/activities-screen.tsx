"use client";

import { useState } from "react";
import { Filter as FilterIcon, Plus } from "lucide-react";
import { ActivityComposer, ActivityItem } from "@/components/crm/activities";
import { FilterPanel, type Filter } from "@/components/crm/filters";
import { Pages } from "@/components/crm/pages-nav";
import { Button } from "@/components/ui/button";
import { PAGE_SIZE } from "@/lib/crm/labels";
import type { Activity } from "@/lib/crm/service";
import type { CrmView } from "@/lib/crm/types";
import { cn } from "@/lib/utils";

export function ActivitiesScreen({
  activities,
  total,
  page,
  filters,
  views,
}: {
  activities: Activity[];
  total: number;
  page: number;
  filters: Filter[];
  views: CrmView[];
}) {
  const [adding, setAdding] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  return (
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <aside
        aria-label="Filters"
        className={cn(
          "shrink-0 overflow-y-auto border-b bg-card md:block md:w-60 md:border-r md:border-b-0",
          !filtersOpen && "hidden",
        )}
      >
        <FilterPanel section="activities" filters={filters} views={views} />
      </aside>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex min-h-12 items-center gap-2 border-b px-3 py-2 md:px-4">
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
            {total.toLocaleString("en-US")} {total === 1 ? "activity" : "activities"}
          </p>
          <Button size="sm" className="ml-auto" aria-expanded={adding} onClick={() => setAdding(!adding)}>
            <Plus /> New activity
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 md:px-4">
          {adding && (
            <div className="max-w-2xl pt-4">
              <ActivityComposer about={{}} onDone={() => setAdding(false)} />
            </div>
          )}
          {activities.length === 0 && (
            <p className="py-20 text-center text-sm text-muted-foreground">Nothing here.</p>
          )}
          <div className="max-w-3xl divide-y">
            {activities.map((a) => (
              <ActivityItem key={a.id} activity={a} showLinks />
            ))}
          </div>
        </div>
        <Pages page={page} pages={Math.ceil(total / PAGE_SIZE)} />
      </div>
    </div>
  );
}
