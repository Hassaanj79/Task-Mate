"use client";

import { usePathname } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import { useMenuItem } from "@/components/app/modules";
import { cn } from "@/lib/utils";

/** Stands where a list would be: nothing here yet, nothing found, or it couldn't be loaded. */
export function EmptyState({ title, text, icon, className, children }: {
  title?: string;
  text?: React.ReactNode;
  /** The icon of the page in the menu if left out. */
  icon?: LucideIcon;
  className?: string;
  /** What to do about it. */
  children?: React.ReactNode;
}) {
  const item = useMenuItem(usePathname());
  const Icon = icon ?? item?.icon;
  return (
    <div className={cn("flex flex-col items-center rounded-xl border bg-card px-6 py-14 text-center", className)}>
      {Icon && (
        <span aria-hidden className="relative mb-5 flex size-14 items-center justify-center">
          <span className="tone-soft tone-border absolute inset-0 -translate-x-4 translate-y-0.5 -rotate-12 rounded-2xl border" />
          <span className="tone-soft tone-border absolute inset-0 translate-x-4 translate-y-0.5 rotate-12 rounded-2xl border" />
          <span className="tone-fill relative flex size-14 items-center justify-center rounded-2xl shadow-md">
            <Icon className="size-6" />
          </span>
        </span>
      )}
      {title && <p className="font-semibold">{title}</p>}
      {text && <p className={cn("max-w-md text-sm text-pretty text-muted-foreground", title && "mt-1")}>{text}</p>}
      {children && <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  );
}
