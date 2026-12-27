"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import type { Face } from "@/lib/support/types";
import { cn } from "@/lib/utils";

/** Those who are online now. */
export function Team({ faces, className }: { faces: Face[]; className?: string }) {
  if (!faces.length) return null;
  return (
    <ul aria-label="Online now" className="flex gap-1.5">
      {faces.map((f, i) => (
        <li key={i} className="relative">
          <Person key={f.avatar} face={f} className={className} />
          {f.online && <span aria-hidden className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-white bg-[#17915a]" />}
        </li>
      ))}
    </ul>
  );
}

export function Person({ face, className }: { face: Face; className?: string }) {
  const [broken, setBroken] = useState(false);
  const box = cn("flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--c)] font-semibold text-[var(--ink)]", className);
  if (face.avatar && !broken)
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={face.avatar} alt={face.name} title={face.name} onError={() => setBroken(true)} className={cn(box, "object-cover")} />;
  return <span role="img" aria-label={face.name} title={face.name} className={box}>{face.name.slice(0, 1).toUpperCase()}</span>;
}

export const Spinner = () => (
  <div role="status" aria-label="Loading" className="flex flex-1 items-center justify-center p-10"><Loader2 className="size-5 animate-spin text-[#9b9a95] motion-reduce:animate-none" /></div>
);

/** The time, moving along. */
export function useNow(every: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(timer);
  }, [every]);
  return now;
}
