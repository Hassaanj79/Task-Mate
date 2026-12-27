import Link from "next/link";
import { LIFECYCLE, KIND } from "@/lib/crm/labels";
import { stageTone } from "@/lib/crm/tones";
import type { Lifecycle, StageKind } from "@/lib/crm/types";
import { initials, orgColor } from "@/lib/format";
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
  if (value === "trialing") return <span data-tone="violet" className="tone-soft inline-block rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap">{LIFECYCLE[value]}</span>;
  const tone = { lead: "info", customer: "good", former: "warn", other: "neutral" } as const;
  return <Pill tone={tone[value]}>{LIFECYCLE[value]}</Pill>;
}

export function StagePill({ stage, stages }: {
  stage: { id: string; name: string; kind: StageKind };
  /** Those of its pipeline, for its colour. */
  stages: { id: string; kind: StageKind }[];
}) {
  return (
    <span
      title={KIND[stage.kind]}
      data-tone={stageTone(stage, stages)}
      className="tone-soft inline-block rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap"
    >
      {stage.name}
    </span>
  );
}

/** Names of records: plain until pointed at, so a page full of them stays calm. */
export function TextLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="font-medium underline-offset-4 hover:text-primary hover:underline">
      {children}
    </Link>
  );
}

/** Initials on a colour of its own. Companies are square, people round. */
export function Badge({
  id,
  name,
  square = false,
  size = "md",
}: {
  id: string;
  name: string;
  square?: boolean;
  size?: "sm" | "md" | "lg";
}) {
  const color = orgColor(id);
  return (
    <span
      aria-hidden
      style={{ background: `color-mix(in oklch, ${color} 86%, black)` }}
      className={cn(
        "inline-flex shrink-0 items-center justify-center font-semibold text-white",
        { sm: "size-5.5 text-[9.5px]", md: "size-7 text-[10.5px]", lg: "size-11 text-[15px]" }[size],
        square ? (size === "lg" ? "rounded-xl" : "rounded-lg") : "rounded-full",
      )}
    >
      {initials(name)}
    </span>
  );
}

/** Looks like its children, works like a drop-down. */
export function InlineSelect({
  label,
  value,
  options,
  onChange,
  disabled,
  className,
  children,
}: {
  label: string;
  value: string;
  options: { value: string; label: string; group?: string }[];
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const groups = [...new Set(options.map((o) => o.group))];
  const items = (group?: string) =>
    options
      .filter((o) => o.group === group)
      .map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ));
  return (
    <span
      className={cn(
        "relative inline-flex max-w-full items-center gap-1.5 rounded-md whitespace-nowrap transition focus-within:ring-3 focus-within:ring-ring/40",
        disabled && "opacity-50",
        className,
      )}
    >
      {children}
      <select
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        onClick={(e) => e.stopPropagation()}
        className="absolute inset-0 size-full cursor-pointer appearance-none text-base opacity-0 md:text-sm"
      >
        {/* The value can be something that's no longer a choice. */}
        {!options.some((o) => o.value === value) && <option value={value} />}
        {groups.map((g) =>
          g ? (
            <optgroup key={g} label={g}>
              {items(g)}
            </optgroup>
          ) : (
            items()
          ),
        )}
      </select>
    </span>
  );
}

export const selectClass =
  "h-8 w-full min-w-0 rounded-lg border border-input bg-card px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/20 disabled:opacity-50 dark:bg-input/30";
