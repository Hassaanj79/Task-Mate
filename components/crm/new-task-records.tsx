"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Contact, Plus, X } from "lucide-react";
import { useLevel } from "@/components/app/shell-context";
import { RecordSearch } from "@/components/crm/link-picker";
import { Badge } from "@/components/crm/parts";
import { useProject } from "@/components/project/project-context";
import { PropertyRow } from "@/components/task/property-row";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { taskRecords } from "@/lib/actions/crm-links";
import type { RecordKind } from "@/lib/crm/links";
import { cn } from "@/lib/utils";

export type PickedRecord = { type: RecordKind; id: string; name: string };

const KINDS: [RecordKind, string][] = [
  ["company", "Company"],
  ["contact", "Contact"],
  ["deal", "Deal"],
];
const NO_TASK = "00000000-0000-0000-0000-000000000000";

/** In the "New task" window: who the task is for. Linked once the task exists. */
export function NewTaskRecords({
  value,
  onChange,
}: {
  value: PickedRecord[];
  onChange: (records: PickedRecord[]) => void;
}) {
  const { orgSlug } = useProject();
  const may = useLevel("crm") === 2;
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<RecordKind>("company");
  // There is no such task: this only asks whether tasks can be linked at all.
  const { data: ready } = useQuery({
    queryKey: ["crm-links", "ready", orgSlug],
    queryFn: async () => {
      const result = await taskRecords(orgSlug, NO_TASK);
      if (result.error !== null) throw new Error(result.error);
      return result.data !== null;
    },
    staleTime: 5 * 60_000,
    enabled: may,
  });
  if (!may || ready === undefined) return null;

  return (
    <PropertyRow icon={Contact} label="Customer">
      {!ready ? (
        <p className="pl-2 text-xs text-muted-foreground">
          Not switched on yet: the database update 0035_crm_links.sql still has to be applied.
        </p>
      ) : (
        <div className="flex min-h-8 min-w-0 flex-wrap items-center gap-1.5 py-1 pl-2">
          {value.map((r) => (
            <span
              key={r.id}
              className="flex max-w-full items-center gap-1.5 rounded-lg border bg-card py-0.5 pr-0.5 pl-1 text-[13px]"
            >
              <Badge id={r.id} name={r.name} square={r.type !== "contact"} size="sm" />
              <span className="truncate font-medium">{r.name}</span>
              {r.type === "deal" && <span className="text-xs text-muted-foreground">Deal</span>}
              <button
                type="button"
                aria-label={`Remove ${r.name}`}
                title="Remove"
                onClick={() => onChange(value.filter((x) => x.id !== r.id))}
                className="rounded p-1 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <Button
                variant="ghost"
                size="xs"
                aria-label="Link a company, contact or deal"
                className="-ml-1 text-muted-foreground"
              >
                <Plus /> {value.length === 0 && "Link a customer"}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-80 gap-0 p-0" align="start">
              <div role="group" aria-label="What to link" className="flex gap-1 border-b p-1.5">
                {KINDS.map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={kind === k}
                    onClick={() => setKind(k)}
                    className={cn(
                      "flex-1 rounded-md px-2 py-1 text-[13px] font-medium",
                      kind === k ? "bg-secondary" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <RecordSearch
                key={kind}
                kind={kind}
                onPick={(r) => {
                  setOpen(false);
                  onChange([...value.filter((x) => x.id !== r.id), { type: kind, ...r }]);
                }}
              />
            </PopoverContent>
          </Popover>
        </div>
      )}
    </PropertyRow>
  );
}
