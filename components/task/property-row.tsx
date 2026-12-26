import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** Inputs and selects in a property row: plain until hovered or focused. */
export const plainControl =
  "h-8 w-full border-transparent bg-transparent px-2 shadow-none hover:bg-muted disabled:cursor-default disabled:bg-transparent disabled:opacity-100 dark:bg-transparent dark:hover:bg-muted dark:disabled:bg-transparent";

/** One property of a task: icon and name on the left, its control on the right. */
export function PropertyRow({
  icon: Icon,
  label,
  children,
}: {
  icon: LucideIcon;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-9 min-w-0 items-center gap-2 text-sm">
      <span className="flex w-28 shrink-0 items-center gap-2 text-muted-foreground">
        <Icon className="size-4 shrink-0" />
        <span className="truncate" title={label}>
          {label}
        </span>
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** A titled block of the task window. */
export function Section({
  title,
  count,
  className,
  children,
}: {
  title: string;
  /** Shown small beside the title, e.g. "2 / 5". */
  count?: string | null;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title} className={cn("min-w-0", className)}>
      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
        {title}
        {count && (
          <span className="rounded-full bg-secondary px-1.5 py-0.5 text-[11px] font-medium leading-none text-muted-foreground tabular-nums">
            {count}
          </span>
        )}
      </h3>
      {children}
    </section>
  );
}
