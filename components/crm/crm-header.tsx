"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Building2, CircleDollarSign, Plus, Search, UserRound } from "lucide-react";
import { toast } from "sonner";
import { useShell } from "@/components/app/shell-context";
import { useCrm } from "@/components/crm/crm-context";
import type { FormKind } from "@/components/crm/fields";
import { RecordDialog } from "@/components/crm/record-dialog";
import { Button } from "@/components/ui/button";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { searchAll } from "@/lib/actions/crm";

const KINDS = [
  { kind: "contact", label: "Contacts", path: "contacts", icon: UserRound },
  { kind: "company", label: "Companies", path: "companies", icon: Building2 },
  { kind: "deal", label: "Deals", path: "deals", icon: CircleDollarSign },
] as const;

/** Find anything, or add something, from every CRM page; in the top bar. */
export function CrmHeaderActions() {
  const [searching, setSearching] = useState(false);
  const [adding, setAdding] = useState<FormKind | null>(null);
  const { orgSlug, pipelines , canEdit } = useCrm();
  const { actionsSlot } = useShell();
  const router = useRouter();

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const typing = (e.target as HTMLElement).closest?.("input, textarea, select, [contenteditable], [role=dialog]");
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || typing) return;
      e.preventDefault();
      setSearching(true);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!actionsSlot) return null;
  return createPortal(
    <div className="mr-1 flex items-center gap-1.5">
      <Button variant="outline" size="sm" aria-label="Search the CRM" title="Search the CRM ( / )" onClick={() => setSearching(true)}>
        <Search /> <span className="max-2xl:hidden">Search</span>
      </Button>
      {/* Not modal: a modal menu that opens a dialog can leave the page unclickable. */}
      {canEdit && (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button size="sm">
              <Plus /> New
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-40">
            {KINDS.filter((k) => k.kind !== "deal" || pipelines.length > 0).map(({ kind, icon: Icon }) => (
              <DropdownMenuItem key={kind} onSelect={() => setAdding(kind)} className="capitalize">
                <Icon /> {kind}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {searching && <SearchDialog onClose={() => setSearching(false)} />}
      {adding && (
        <RecordDialog
          kind={adding}
          onClose={() => setAdding(null)}
          onSaved={(id) => {
            toast.success(`${adding[0].toUpperCase()}${adding.slice(1)} added`);
            router.push(`/${orgSlug}/crm/${KINDS.find((k) => k.kind === adding)!.path}/${id}`);
          }}
        />
      )}
    </div>,
    actionsSlot,
  );
}

type Found = Record<FormKind, { id: string; name: string; note: string }[]>;

function SearchDialog({ onClose }: { onClose: () => void }) {
  const { orgSlug } = useCrm();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    const timer = setTimeout(async () => {
      const result = await searchAll(orgSlug, q);
      if (!current) return;
      setError(result.error);
      if (result.error === null) setFound(result.data);
    }, 200);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [q, orgSlug]);

  const nothing = found && KINDS.every((k) => found[k.kind].length === 0);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="top-[18%] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl" showCloseButton={false}>
        <DialogTitle className="sr-only">Search the CRM</DialogTitle>
        <DialogDescription className="sr-only">Find contacts, companies and deals.</DialogDescription>
        <Command shouldFilter={false}>
          <CommandInput autoFocus placeholder="Name, email, phone, website or city" value={q} onValueChange={setQ} />
          <CommandList className="max-h-[55dvh]">
            {found &&
              KINDS.map(
                ({ kind, label, path, icon: Icon }) =>
                  found[kind].length > 0 && (
                    <CommandGroup key={kind} heading={q.trim() ? label : `Recent ${label.toLowerCase()}`}>
                      {found[kind].map((r) => (
                        <CommandItem
                          key={r.id}
                          value={r.id}
                          onSelect={() => {
                            onClose();
                            router.push(`/${orgSlug}/crm/${path}/${r.id}`);
                          }}
                        >
                          <Icon className="text-muted-foreground" />
                          <span className="truncate">{r.name}</span>
                          <span className="ml-auto max-w-52 truncate text-xs text-muted-foreground">{r.note}</span>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  ),
              )}
            {(!found || nothing) && (
              <p className="py-10 text-center text-sm text-muted-foreground">
                {error ?? (found ? "Nothing found." : "Searching…")}
              </p>
            )}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
