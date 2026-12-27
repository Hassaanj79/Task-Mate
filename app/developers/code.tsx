"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

/** Something to copy, in one or more languages. */
export function Code({ samples, label }: { samples: { name: string; code: string }[]; /** What it is, for the copy button. */ label: string }) {
  const [at, setAt] = useState(0);
  const [copied, setCopied] = useState(false);
  const { code } = samples[at];
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Copy failed. Select the text and copy it.");
    }
  }
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <div className="flex items-center gap-1 border-b bg-muted/50 py-1.5 pr-1.5 pl-2">
        <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
          {samples.map((s, i) =>
            samples.length === 1 ? (
              <span key={s.name} className="px-2 text-xs font-medium text-muted-foreground">{s.name}</span>
            ) : (
              <button
                key={s.name} type="button" aria-pressed={i === at} onClick={() => setAt(i)}
                className={cn("shrink-0 rounded-md px-2.5 py-1 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring", i === at ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground")}
              >
                {s.name}
              </button>
            ),
          )}
        </div>
        <button type="button" onClick={copy} aria-label={`Copy: ${label}`} className="flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground outline-none hover:bg-background hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre tabIndex={0} className="max-h-[32rem] overflow-auto p-4 font-mono text-[13px] leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">{code}</pre>
    </div>
  );
}

/** A link to an endpoint opens it. */
export function OpenLinked() {
  useEffect(() => {
    const open = () => {
      const at = document.getElementById(decodeURIComponent(window.location.hash.slice(1)));
      if (!(at instanceof HTMLDetailsElement)) return;
      at.open = true;
      // Clear of the bar at the top.
      window.scrollTo({ top: at.getBoundingClientRect().top + window.scrollY - 72 });
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);
  return null;
}
