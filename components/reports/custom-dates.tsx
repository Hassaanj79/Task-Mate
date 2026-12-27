"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { daysBetween, MAX_DAYS } from "@/lib/reports";

export function CustomDates({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (range: { from: string; to: string }) => void;
}) {
  const [range, setRange] = useState({ from, to });
  function apply() {
    if (!range.from || !range.to || (range.from === from && range.to === to)) return;
    if (range.from > range.to) toast.error("The first day can't be after the last day.");
    else if (daysBetween(range) > MAX_DAYS) toast.error(`Choose at most ${MAX_DAYS} days.`);
    else onChange(range);
  }
  const field = (key: "from" | "to", label: string) => (
    <Input
      type="date"
      aria-label={label}
      className="h-8 w-36"
      value={range[key]}
      onChange={(e) => setRange({ ...range, [key]: e.target.value })}
      onBlur={apply}
      onKeyDown={(e) => e.key === "Enter" && apply()}
    />
  );
  return (
    <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
      {field("from", "First day")} to {field("to", "Last day")}
    </span>
  );
}
