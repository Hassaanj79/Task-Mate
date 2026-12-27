"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

export type Slice = { name: string; value: number; color: string; onPick?: () => void };

const plain = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const share = (v: number, all: number) => {
  const p = (v / all) * 100;
  return p > 0 && p < 1 ? "<1%" : `${plain.format(p)}%`;
};

/** Parts of a whole, with every part named and counted beside it. */
export function Ring({ slices, total, format }: { slices: Slice[]; total: string; format: (v: number) => string }) {
  const [active, setActive] = useState<number | null>(null);
  const all = slices.reduce((n, s) => n + s.value, 0);
  const starts = slices.map((_, i) => (slices.slice(0, i).reduce((n, s) => n + s.value, 0) / all) * 100);
  const gap = slices.length > 1 ? 0.8 : 0;
  const at = active === null ? null : slices[active];
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3" onPointerLeave={() => setActive(null)}>
      <div className="relative mx-auto size-40 shrink-0">
        <svg viewBox="0 0 160 160" className="size-full -rotate-90" aria-hidden>
          {slices.map((s, i) => (
            <circle
              key={i} cx={80} cy={80} r={67} fill="none" stroke={s.color} strokeWidth={22} pathLength={100}
              strokeDasharray={`${Math.max(0.4, (s.value / all) * 100 - gap)} 100`} strokeDashoffset={-starts[i]}
              opacity={active === null || active === i ? 1 : 0.4}
              className={cn(s.onPick && "cursor-pointer")}
              onPointerEnter={() => setActive(i)} onClick={s.onPick}
            />
          ))}
        </svg>
        <div className="pointer-events-none absolute inset-7 flex flex-col items-center justify-center text-center">
          <span className="max-w-full truncate text-lg leading-tight font-semibold tracking-tight">{at ? format(at.value) : total}</span>
          <span className="max-w-full truncate text-xs text-muted-foreground">{at ? share(at.value, all) : "In all"}</span>
        </div>
      </div>
      <ul className="min-w-0 flex-1 basis-44 space-y-0.5">
        {slices.map((s, i) => (
          <li key={i} onPointerEnter={() => setActive(i)}>
            <button
              type="button" disabled={!s.onPick} onClick={s.onPick} onFocus={() => setActive(i)} onBlur={() => setActive(null)}
              className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto_2.25rem] items-center gap-2 rounded-md px-2 py-1 text-left text-[13px] outline-none enabled:hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <span aria-hidden className="size-2.5 rounded-[3px]" style={{ background: s.color }} />
              <span className="truncate" title={s.name}>{s.name}</span>
              <span className="font-medium tabular-nums">{format(s.value)}</span>
              <span className="text-right text-xs text-muted-foreground tabular-nums">{share(s.value, all)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
