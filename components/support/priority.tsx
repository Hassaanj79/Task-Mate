"use client";

import { ChevronDown } from "lucide-react";
import { PRIORITIES, PRIORITY, PrioritySignal } from "@/components/support/parts";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { Priority } from "@/lib/support/types";

/** How urgent a conversation is, and a list to change it. */
export function PriorityPicker({ value, onChange }: { value: Priority; onChange: (to: Priority) => void }) {
  const { label, tone } = PRIORITY[value];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Priority: ${label}. Change`} title={`Priority: ${label}`} data-tone={tone}
        className="tone-soft flex h-7 shrink-0 items-center gap-1.5 rounded-[min(var(--radius-md),10px)] px-2 text-[0.8rem] font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <PrioritySignal value={value} />{label}<ChevronDown aria-hidden className="size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuRadioGroup value={value} onValueChange={(to) => to !== value && onChange(to as Priority)}>
          {PRIORITIES.map((p) => <DropdownMenuRadioItem key={p} value={p} className="gap-2"><PrioritySignal value={p} />{PRIORITY[p].label}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
