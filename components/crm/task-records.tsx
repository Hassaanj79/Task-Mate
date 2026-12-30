"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Contact, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { useLevel } from "@/components/app/shell-context";
import { RecordSearch } from "@/components/crm/link-picker";
import { Badge } from "@/components/crm/parts";
import { useProject } from "@/components/project/project-context";
import { PropertyRow } from "@/components/task/property-row";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { linkTask, taskRecords, unlinkTask } from "@/lib/actions/crm-links";
import type { RecordKind } from "@/lib/crm/links";
import { qk } from "@/lib/queries";
import { cn } from "@/lib/utils";

const KINDS: [RecordKind, string, string][] = [
  ["company", "Company", "companies"],
  ["contact", "Contact", "contacts"],
  ["deal", "Deal", "deals"],
];

/** In a task's window: the companies, contacts and deals it's for. Only for people who have the CRM. */
export function TaskRecords({ taskId }: { taskId: string }) {
  const { orgSlug } = useProject();
  const level = useLevel("crm");
  const changes = level === 2;
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<RecordKind>("company");
  const [busy, setBusy] = useState(false);
  const queryKey = ["crm-links", taskId];
  const { data: records } = useQuery({
    queryKey,
    queryFn: async () => {
      const result = await taskRecords(orgSlug, taskId);
      if (result.error !== null) throw new Error(result.error);
      return result.data;
    },
    enabled: level > 0,
  });
  // Not loaded, or the database doesn't have it yet (migration 0035).
  if (!records || (!changes && records.length === 0)) return null;

  async function change(work: Promise<{ error: string | null }>) {
    setBusy(true);
    const { error } = await work;
    setBusy(false);
    if (error) toast.error(error);
    void queryClient.invalidateQueries({ queryKey });
    void queryClient.invalidateQueries({ queryKey: qk.activity(taskId) });
  }

  return (
    <PropertyRow icon={Contact} label="CRM">
      <div className="flex min-h-8 min-w-0 flex-wrap items-center gap-1.5 py-1 pl-2">
        {records.map((r) => (
          <span key={r.link_id} className="flex max-w-full items-center gap-1.5 rounded-lg border bg-card py-0.5 pr-0.5 pl-1 text-[13px]">
            <Badge id={r.id} name={r.name} square={r.type !== "contact"} size="sm" />
            <Link
              href={`/${orgSlug}/crm/${KINDS.find(([k]) => k === r.type)![2]}/${r.id}`}
              title={`Open the ${r.type}`}
              className="truncate font-medium hover:text-primary hover:underline"
            >
              {r.name}
            </Link>
            {r.type === "deal" && <span className="text-xs text-muted-foreground">Deal</span>}
            {changes && (
              <button
                type="button"
                disabled={busy}
                aria-label={`Unlink ${r.name}`}
                title="Unlink"
                onClick={() => change(unlinkTask(orgSlug, r.link_id))}
                className="rounded p-1 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            )}
          </span>
        ))}
        {changes && (
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <Button
                variant="ghost"
                size="xs"
                disabled={busy}
                aria-label="Link a company, contact or deal"
                className="-ml-1 text-muted-foreground"
              >
                <Plus /> {records.length === 0 && "Link a company"}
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
                  void change(linkTask(orgSlug, { task_id: taskId, [`${kind}_id`]: r.id }));
                }}
              />
            </PopoverContent>
          </Popover>
        )}
      </div>
    </PropertyRow>
  );
}
