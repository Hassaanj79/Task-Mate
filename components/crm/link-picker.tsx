"use client";

import { useEffect, useState } from "react";
import { ChevronsUpDown, X } from "lucide-react";
import { useCrm } from "@/components/crm/crm-context";
import { Button } from "@/components/ui/button";
import { Command, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { lookUp } from "@/lib/actions/crm";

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
  const { orgSlug } = useCrm();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ id: string; name: string; note: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let current = true;
    const timer = setTimeout(async () => {
      const result = await lookUp(orgSlug, kind, q);
      if (!current) return;
      setError(result.error);
      setFound(result.error === null ? result.data : []);
    }, 200);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [open, q, kind, orgSlug]);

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
          {/* The database does the searching, not the list. */}
          <Command shouldFilter={false}>
            <CommandInput placeholder="Search…" value={q} onValueChange={setQ} />
            <CommandList>
              {found?.map((r) => (
                <CommandItem
                  key={r.id}
                  value={r.id}
                  onSelect={() => {
                    onChange({ id: r.id, name: r.name });
                    setOpen(false);
                  }}
                >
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
