"use client";

import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { selectClass } from "@/components/crm/parts";
import { Button } from "@/components/ui/button";
import { LOOK, type Look } from "@/lib/crm/home-blocks";
import { cn } from "@/lib/utils";

// For pages people put together from blocks: dashboards and the home page.

const WIDTH = { 1: "Small", 2: "Half", 3: "Wide", 4: "Full width" };

export function Arrange({ name, width, first, last, look, onMove, onWidth, onRemove }: {
  name: string; width: number; first: boolean; last: boolean;
  /** How it's shown, where there is a choice. */
  look?: { value: Look | ""; options: Look[]; /** For reports: what they're set to themselves. */ any?: string; onChange: (look: Look | "") => void };
  onMove: (by: -1 | 1) => void; onWidth: (width: number) => void; onRemove: () => void;
}) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-1 border-t pt-3">
      <Button variant="outline" size="icon-sm" aria-label={`Move ${name} back`} disabled={first} onClick={() => onMove(-1)}><ArrowLeft /></Button>
      <Button variant="outline" size="icon-sm" aria-label={`Move ${name} on`} disabled={last} onClick={() => onMove(1)}><ArrowRight /></Button>
      {look && (
        <select aria-label={`Show ${name} as`} title="Show as" className={cn(selectClass, "w-auto min-w-24 flex-1")} value={look.value} onChange={(e) => look.onChange(e.target.value as Look | "")}>
          {look.any && <option value="">{look.any}</option>}
          {look.options.map((l) => <option key={l} value={l}>{LOOK[l]}</option>)}
        </select>
      )}
      <select aria-label={`Width of ${name}`} className={cn(selectClass, "w-auto min-w-24 flex-1")} value={width} onChange={(e) => onWidth(Number(e.target.value))}>
        {Object.entries(WIDTH).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
      </select>
      <Button variant="outline" size="icon-sm" aria-label={`Take ${name} off`} onClick={onRemove}><X /></Button>
    </div>
  );
}

export function PickList({ title, items, disabled }: {
  title: string;
  items: { key: string; name: string; note?: string; add: () => void }[];
  disabled?: boolean;
}) {
  if (items.length === 0) return null;
  return (
    <section>
      <h3 className="mb-1.5 text-[13px] font-medium">{title}</h3>
      <ul className="divide-y overflow-hidden rounded-lg border">
        {items.map((i) => (
          <li key={i.key}>
            <button type="button" disabled={disabled} onClick={i.add} className="w-full px-3 py-2 text-left outline-none hover:bg-muted focus-visible:bg-muted disabled:opacity-50">
              <span className="block truncate text-sm font-medium">{i.name}</span>
              {i.note && <span className="block truncate text-xs text-muted-foreground">{i.note}</span>}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
