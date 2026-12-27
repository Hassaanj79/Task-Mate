import type { LucideIcon } from "lucide-react";
import type { Tone } from "@/lib/crm/tones";
import { cn } from "@/lib/utils";

/** The coloured square with an icon beside a title. Without a tone, it has the colour of the page. */
export function ToneIcon({ icon: Icon, tone, className }: { icon: LucideIcon; tone?: Tone; className?: string }) {
  return (
    <span
      aria-hidden
      data-tone={tone}
      className={cn("tone-fill inline-flex size-6.5 shrink-0 items-center justify-center rounded-[28%] shadow-xs", className)}
    >
      <Icon className="size-3.5" />
    </span>
  );
}
