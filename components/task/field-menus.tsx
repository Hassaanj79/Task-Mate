"use client";

import { useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { PriorityFlag } from "@/components/task/task-bits";
import { DateField } from "@/components/task/date-field";
import { Dot } from "@/components/views/view-toolbar";
import { PRIORITIES } from "@/lib/constants";
import { addDays } from "@/lib/dates";
import type { TaskPriority, TaskStatus } from "@/lib/database.types";

// Menus for changing one field, opened from whatever trigger is passed in.
// Shared by list cells and the bulk action bar.

export function StatusMenu({
  statuses,
  onPick,
  children,
}: {
  statuses: TaskStatus[];
  onPick: (id: string) => void;
  children: React.ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-72">
        {statuses.map((s) => (
          <DropdownMenuItem key={s.id} onSelect={() => onPick(s.id)}>
            <Dot color={s.color} name={s.name} />
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function PriorityMenu({
  onPick,
  children,
}: {
  onPick: (p: TaskPriority) => void;
  children: React.ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {PRIORITIES.map((p) => (
          <DropdownMenuItem key={p.value} onSelect={() => onPick(p.value)}>
            <PriorityFlag priority={p.value} showLabel />
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function DateMenu({
  label,
  value,
  today,
  onPick,
  children,
}: {
  label: string;
  value: string | null;
  today: string;
  onPick: (day: string | null) => void;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const pick = (day: string | null) => {
    setOpen(false);
    onPick(day);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="start" className="w-56">
        <DateField
          aria-label={label}
          value={value}
          onCommit={(day) => day && onPick(day)}
          onKeyDown={(e) => e.key === "Enter" && setOpen(false)}
          className="h-8"
        />
        <div className="grid grid-cols-2 gap-1">
          <Button variant="ghost" size="sm" onClick={() => pick(today)}>
            Today
          </Button>
          <Button variant="ghost" size="sm" onClick={() => pick(addDays(today, 1))}>
            Tomorrow
          </Button>
          <Button variant="ghost" size="sm" onClick={() => pick(addDays(today, 7))}>
            In a week
          </Button>
          <Button variant="ghost" size="sm" onClick={() => pick(null)}>
            Clear
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
