"use client";

import { EmptyState } from "@/components/app/empty-state";
import { useState } from "react";
import { Plus } from "lucide-react";
import { ActivityComposer, ActivityItem } from "@/components/crm/activities";
import { Pages } from "@/components/crm/pages-nav";
import { Toolbar, type Filter, type Preset } from "@/components/crm/toolbar";
import { Button } from "@/components/ui/button";
import { PAGE_SIZE } from "@/lib/crm/labels";
import type { Activity } from "@/lib/crm/service";
import type { CrmView } from "@/lib/crm/types";

export function ActivitiesScreen({
  activities,
  total,
  page,
  filters,
  presets,
  views,
}: {
  activities: Activity[];
  total: number;
  page: number;
  filters: Filter[];
  presets: Preset[];
  views: CrmView[];
}) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Toolbar
        section="activities"
        filters={filters}
        presets={presets}
        views={views}
        summary={`${total.toLocaleString("en-US")} ${total === 1 ? "activity" : "activities"}`}
      >
        <Button variant="outline" size="sm" aria-expanded={adding} onClick={() => setAdding(!adding)}>
          <Plus /> New activity
        </Button>
      </Toolbar>
      <div className="min-h-0 flex-1 overflow-y-auto p-3 md:p-5">
        <div className="mx-auto max-w-3xl space-y-3">
          {adding && <ActivityComposer about={{}} onDone={() => setAdding(false)} />}
          {activities.length === 0 ? (
            <EmptyState title="Nothing here" text="Calls, emails, notes and follow-ups show up on this page." />
          ) : (
            <div className="divide-y rounded-xl border bg-card px-4 py-1">
              {activities.map((a) => (
                <ActivityItem key={a.id} activity={a} showLinks />
              ))}
            </div>
          )}
        </div>
      </div>
      <Pages page={page} pages={Math.ceil(total / PAGE_SIZE)} />
    </div>
  );
}
