"use client";

import { useState } from "react";
import { Check, X } from "lucide-react";
import { useChat } from "@/components/chat/chat-context";
import { Face } from "@/components/chat/parts";
import { Input } from "@/components/ui/input";
import type { Person } from "@/lib/chat/api";
import { canEdit, canSee } from "@/lib/rbac";
import { cn } from "@/lib/utils";

/** Picks any number of people. */
export function PeoplePicker({
  among,
  value,
  onChange,
  onEnter,
  autoFocus,
}: {
  among: Person[];
  value: string[];
  onChange: (ids: string[]) => void;
  /** Enter with nothing typed. */
  onEnter?: () => void;
  autoFocus?: boolean;
}) {
  const { nameOf } = useChat();
  const [q, setQ] = useState("");
  const wanted = q.trim().toLowerCase();
  const found = among
    // Without chat they could never read it.
    .filter((p) => canSee(p, "chat"))
    .filter((p) => `${nameOf(p.id)} ${p.email}`.toLowerCase().includes(wanted))
    .sort((a, b) => nameOf(a.id).localeCompare(nameOf(b.id)));
  function toggle(id: string) {
    onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
    setQ("");
  }
  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {value.map((id) => (
            <li key={id} className="flex items-center gap-1.5 rounded-full bg-secondary py-0.5 pr-1 pl-2 text-xs font-medium">
              {nameOf(id)}
              <button type="button" aria-label={`Remove ${nameOf(id)}`} onClick={() => toggle(id)} className="rounded-full p-0.5 hover:bg-card">
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Input
        autoFocus={autoFocus}
        value={q}
        placeholder="Search by name or email"
        aria-label="Search people"
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          if (wanted && found[0]) toggle(found[0].id);
          else if (!wanted) onEnter?.();
        }}
      />
      <ul className="max-h-56 overflow-y-auto rounded-lg border p-1">
        {found.map((p) => {
          const on = value.includes(p.id);
          return (
            <li key={p.id}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => toggle(p.id)}
                className={cn("flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-secondary", on && "bg-accent")}
              >
                <Face id={p.id} className="size-6" />
                <span className="truncate font-medium">{nameOf(p.id)}</span>
                {!canEdit(p, "chat") && <span className="text-xs text-muted-foreground">Can only read</span>}
                {on && <Check className="ml-auto size-4 shrink-0 text-primary" />}
              </button>
            </li>
          );
        })}
        {found.length === 0 && <li className="px-2 py-3 text-center text-[13px] text-muted-foreground">Nobody found.</li>}
      </ul>
    </div>
  );
}
