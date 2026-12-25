import Link from "next/link";
import { LIFECYCLE, KIND } from "@/lib/crm/labels";
import type { Lifecycle, StageKind } from "@/lib/crm/types";
import { cn } from "@/lib/utils";

const TONE = {
  neutral: "bg-secondary text-secondary-foreground",
  info: "bg-info-muted text-info",
  good: "bg-success-muted text-success",
  warn: "bg-warning-muted text-warning",
};

export function Pill({ tone = "neutral", children }: { tone?: keyof typeof TONE; children: React.ReactNode }) {
  return (
    <span className={cn("inline-block rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", TONE[tone])}>
      {children}
    </span>
  );
}

export function LifecyclePill({ value }: { value: Lifecycle }) {
  const tone = { lead: "info", customer: "good", former: "warn", other: "neutral" } as const;
  return <Pill tone={tone[value]}>{LIFECYCLE[value]}</Pill>;
}

export function StagePill({ stage }: { stage: { name: string; kind: StageKind } }) {
  const tone = { open: "info", won: "good", lost: "neutral" } as const;
  return (
    <span title={KIND[stage.kind]}>
      <Pill tone={tone[stage.kind]}>{stage.name}</Pill>
    </span>
  );
}

export function TextLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="font-medium text-primary underline-offset-4 hover:underline">
      {children}
    </Link>
  );
}

export const selectClass =
  "h-8 w-full min-w-0 rounded-lg border border-input bg-card px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/20 disabled:opacity-50 dark:bg-input/30";
