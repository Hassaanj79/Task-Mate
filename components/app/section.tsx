import type { Tone } from "@/lib/crm/tones";
import { cn } from "@/lib/utils";

/** The box around a list of rows. */
export const listClass = "divide-y overflow-hidden rounded-xl border bg-card";

/** One part of a list, with its name above it. */
export function Section({ title, count, tone, action, className, children }: {
  title: string;
  count?: number;
  /** Its own colour, when it means something; otherwise that of the page. */
  tone?: Tone;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title} className={className}>
      <div data-tone={tone} className="mb-2 flex min-h-7 items-center gap-2">
        <span aria-hidden className="tone-dot size-2 rounded-full" />
        <h2 className="text-sm font-semibold">{title}</h2>
        {count !== undefined && (
          <span className="tone-soft rounded-full px-1.5 text-xs leading-5 font-semibold tabular-nums">{count}</span>
        )}
        {action && <div className="ml-auto">{action}</div>}
      </div>
      {children}
    </section>
  );
}

/** A choice of what a page shows, such as a tab or a view. */
export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "h-7 shrink-0 rounded-full px-3 text-[13px] font-medium whitespace-nowrap transition outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
        active ? "tone-strong shadow-xs" : "text-muted-foreground hover:bg-secondary hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}
