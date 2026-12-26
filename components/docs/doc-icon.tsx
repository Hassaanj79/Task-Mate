"use client";

import { useState } from "react";
import { FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export function DocIcon({ icon, className }: { icon: string | null; className?: string }) {
  return icon ? (
    <span aria-hidden className={cn("inline-flex size-4 shrink-0 items-center justify-center text-sm leading-none", className)}>
      {icon}
    </span>
  ) : (
    <FileText className={cn("size-4 shrink-0 text-muted-foreground", className)} />
  );
}

const ICONS = [..."📄📝📘📗📕📒📋📌📎📅📊📈💡✅⭐🔥🚀🎯🛠🔧🔌📱💻🖨📦🚚🏠🏢👋👥🤝💬📣💰🧾🔒🔑🌍❤🎉"];

export function IconPicker({ icon, onPick }: { icon: string | null; onPick: (icon: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const pick = (value: string | null) => {
    onPick(value);
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        title="Change icon"
        aria-label="Change icon"
        className="flex size-12 items-center justify-center rounded-xl transition hover:bg-muted"
      >
        <DocIcon icon={icon} className="size-8 text-3xl" />
      </PopoverTrigger>
      <PopoverContent align="start">
        <div className="grid grid-cols-8 gap-0.5">
          {ICONS.map((i) => (
            <button
              key={i}
              type="button"
              onClick={() => pick(i)}
              className="flex size-8 items-center justify-center rounded-md text-lg hover:bg-muted"
            >
              {i}
            </button>
          ))}
        </div>
        {icon && (
          <Button size="sm" variant="ghost" onClick={() => pick(null)}>
            Remove icon
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
