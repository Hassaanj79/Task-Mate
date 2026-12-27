"use client";

import Link from "next/link";
import { useFilters } from "@/components/crm/toolbar";
import { Button } from "@/components/ui/button";

/** Previous and next; nothing when it all fits on one page. */
export function Pages({ page, pages }: { page: number; pages: number }) {
  const { search, pathname } = useFilters();
  if (pages <= 1) return null;
  const href = (n: number) => {
    const next = new URLSearchParams(search);
    if (n > 1) next.set("page", String(n));
    else next.delete("page");
    return `${pathname}?${next}`;
  };
  return (
    <nav aria-label="Pages" className="flex items-center justify-end gap-3 border-t bg-background px-4 py-2 text-[13px]">
      {page > 1 && (
        <Button asChild variant="outline" size="sm">
          <Link href={href(page - 1)}>Previous</Link>
        </Button>
      )}
      <span className="text-muted-foreground">
        Page {page} of {pages}
      </span>
      {page < pages && (
        <Button asChild variant="outline" size="sm">
          <Link href={href(page + 1)}>Next</Link>
        </Button>
      )}
    </nav>
  );
}
