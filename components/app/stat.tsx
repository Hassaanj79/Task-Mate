import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import type { Tone } from "@/lib/crm/tones";
import { cn } from "@/lib/utils";

/** A number in full colour, for the home pages. Elsewhere, the quieter Tile. */
export function Stat({ href, label, value, note, icon: Icon, tone }: {
  /** The page with what it counts, if there is one. */
  href?: string;
  label: string;
  value: string;
  note: string;
  icon: LucideIcon;
  tone: Tone;
}) {
  const look = "tone-fill group relative block h-full overflow-hidden rounded-xl p-4 shadow-sm";
  const inside = (
    <>
      <Icon
        aria-hidden
        className="absolute -right-3 -bottom-4 size-22 opacity-15 transition-transform duration-300 ease-out motion-safe:group-hover:-translate-x-1.5 motion-safe:group-hover:-translate-y-1.5 motion-safe:group-hover:-rotate-6"
      />
      <p className="text-[13px] font-medium">{label}</p>
      <p className="mt-1.5 text-[28px] leading-none font-semibold tracking-tight tabular-nums">{value}</p>
      <p className="mt-2.5 text-xs">{note}</p>
    </>
  );
  return href ? (
    <Link href={href} data-tone={tone} className={cn(look, "transition-shadow hover:shadow-md")}>
      {inside}
    </Link>
  ) : (
    <div data-tone={tone} className={look}>
      {inside}
    </div>
  );
}
