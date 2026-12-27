"use client";

import { useState } from "react";
import { ChevronDown, Inbox, UserRoundPlus } from "lucide-react";
import { useChat } from "@/components/chat/chat-context";
import { Face } from "@/components/chat/parts";
import { useAway, useTeam } from "@/components/support/parts";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/** Who takes care of a conversation, and a list to give it to someone else. null is the team inbox. */
export function Assignee({ value, onChange }: { value: string | null; onChange: (id: string | null) => void }) {
  const { me, nameOf, online } = useChat();
  const team = useTeam();
  const away = useAway();
  const [open, setOpen] = useState(false);
  const isOn = (id: string) => online.has(id) && !away.data?.includes(id);
  // You first, then whoever can answer now.
  const people = [...team].sort((a, b) => Number(b.id === me) - Number(a.id === me) || Number(isOn(b.id)) - Number(isOn(a.id)));
  const pick = (id: string | null) => {
    setOpen(false);
    if (id !== value) onChange(id);
  };
  const name = value ? nameOf(value) : "Unassigned";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" aria-label={`Assigned to: ${value ? name : "nobody"}. Change`} title={value ? `Assigned to ${name}` : "Nobody has this yet"} className="max-w-56 min-w-0 font-medium">
          {value ? <Face id={value} className="size-4.5 text-[8px]" dot={false} /> : <UserRoundPlus className="text-muted-foreground" />}
          <span className={cn("truncate", !value && "text-muted-foreground")}>{name}</span>
          <ChevronDown aria-hidden className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-0">
        {/* By name only: the values are ids. */}
        <Command filter={(_, q, names) => (names?.some((n) => n.toLowerCase().includes(q.trim().toLowerCase())) ? 1 : 0)}>
          <CommandInput autoFocus placeholder="Assign to…" />
          <CommandList>
            <CommandEmpty>Nobody by that name.</CommandEmpty>
            <CommandGroup>
              <CommandItem value="team-inbox" data-checked={value === null} keywords={["Team inbox", "Unassigned", "Nobody"]} onSelect={() => pick(null)}>
                <span className="flex size-6 shrink-0 items-center justify-center rounded-[28%] bg-secondary text-secondary-foreground"><Inbox className="size-3.5" /></span>
                <Who name="Team inbox" note="Anyone can pick it up" />
              </CommandItem>
            </CommandGroup>
            <CommandGroup heading="Team">
              {people.map((p) => (
                <CommandItem key={p.id} value={p.id} data-checked={value === p.id} keywords={[nameOf(p.id)]} onSelect={() => pick(p.id)}>
                  <Face id={p.id} className="size-6 text-[10px]" dot={isOn(p.id)} />
                  <Who name={nameOf(p.id)} note={[p.id === me && "You", isOn(p.id) ? "Online" : "Offline"].filter(Boolean).join(" · ")} />
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

const Who = ({ name, note }: { name: string; note: string }) => (
  <span className="min-w-0 flex-1">
    <span className="block truncate leading-5">{name}</span>
    <span className="block truncate text-xs leading-4 text-muted-foreground">{note}</span>
  </span>
);
