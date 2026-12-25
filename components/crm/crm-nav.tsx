"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCrm } from "@/components/crm/crm-context";
import { cn } from "@/lib/utils";

const TABS = [
  ["", "Home"],
  ["leads", "Leads"],
  ["contacts", "Contacts"],
  ["companies", "Companies"],
  ["deals", "Deals"],
  ["activities", "Activities"],
  ["reports", "Reports"],
  ["changes", "Change log"],
] as const;

export function CrmNav() {
  const { orgSlug, isAdmin } = useCrm();
  const pathname = usePathname();
  const base = `/${orgSlug}/crm`;
  const tabs = isAdmin ? [...TABS, ["settings", "Settings"] as const] : TABS;
  return (
    <nav aria-label="CRM" className="flex shrink-0 gap-1 overflow-x-auto border-b bg-card px-3 md:px-4">
      {tabs.map(([path, label]) => {
        const href = path ? `${base}/${path}` : base;
        const active = path ? pathname === href || pathname.startsWith(`${href}/`) : pathname === base;
        return (
          <Link
            key={path}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-2.5 py-2.5 text-[13.5px] font-medium whitespace-nowrap transition",
              active
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
