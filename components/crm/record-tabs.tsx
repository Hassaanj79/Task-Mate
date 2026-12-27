"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Lines } from "@/components/app/screen-skeleton";
import { useNavigating } from "@/lib/navigating";
import { cn } from "@/lib/utils";

/** A record's activity and change history, with the one that's showing. */
export function RecordTabs({ timeline, children }: { timeline: boolean; children: React.ReactNode }) {
  const here = usePathname();
  const next = useNavigating();
  const history = next?.path === here ? next.search.get("tab") === "timeline" : timeline;
  return (
    <>
      <nav aria-label="Record" className="flex w-fit rounded-lg bg-secondary p-0.5 text-[13px] font-medium">
        {(
          [
            [here, "Activity", !history],
            [`${here}?tab=timeline`, "Change history", history],
          ] as const
        ).map(([href, label, active]) => (
          <Link
            key={label}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-md px-3 py-1",
              active ? "bg-card shadow-xs" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </Link>
        ))}
      </nav>
      {history === timeline ? children : <Lines />}
    </>
  );
}
