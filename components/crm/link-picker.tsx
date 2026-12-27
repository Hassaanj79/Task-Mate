"use client";

import { useEffect, useState } from "react";
import { ChevronsUpDown, X } from "lucide-react";
import { useParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Command, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { lookUp } from "@/lib/actions/crm";
import { findTasks } from "@/lib/actions/crm-links";

export type Linked = { id: string; name: string } | null;

/** Chooses the company, contact or deal a record belongs to. */
export function LinkPicker({
  kind,
  value,
  onChange,
  label,
}: {
  kind: "company" | "contact" | "deal";
  value: Linked;
  onChange: (value: Linked) => void;
  label: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="flex min-w-0 gap-1">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            aria-label={`${label}: ${value?.name ?? "none"}`}
            className="min-w-0 flex-1 justify-between font-normal"
          >
            <span className={value ? "truncate" : "truncate text-muted-foreground"}>
              {value?.name ?? "None"}
            </span>
            <ChevronsUpDown className="size-4 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-72 p-0" align="start">
          <RecordSearch
            kind={kind}
            onPick={(r) => {
              onChange(r);
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
      {value && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Remove ${label.toLowerCase()}`}
          onClick={() => onChange(null)}
        >
          <X className="size-4" />
        </Button>
      )}
    </div>
  );
}

type Found = { id: string; name: string; note: string };

/** Finds a company, contact, deal or task by name, email and so on. */
export function RecordSearch({
  kind,
  onPick,
}: {
  kind: "company" | "contact" | "deal" | "task";
  onPick: (record: { id: string; name: string }) => void;
}) {
  // Also used in the task window, outside the CRM.
  const { orgSlug } = useParams<{ orgSlug: string }>();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    const timer = setTimeout(async () => {
      const result = await (kind === "task" ? findTasks(orgSlug, q) : lookUp(orgSlug, kind, q));
      if (!current) return;
      setError(result.error);
      setFound(result.error === null ? result.data : []);
    }, 200);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [q, kind, orgSlug]);

  return (
    // The database does the searching, not the list.
    <Command shouldFilter={false}>
      <CommandInput autoFocus placeholder="Search…" value={q} onValueChange={setQ} />
      <CommandList>
        {found?.map((r) => (
          <CommandItem key={r.id} value={r.id} onSelect={() => onPick({ id: r.id, name: r.name })}>
            <span className="truncate">{r.name}</span>
            <span className="ml-auto max-w-32 truncate text-xs text-muted-foreground">{r.note}</span>
          </CommandItem>
        ))}
        {(!found || found.length === 0) && (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {error ?? (found ? "Nothing found." : "Searching…")}
          </p>
        )}
      </CommandList>
    </Command>
  );
}
