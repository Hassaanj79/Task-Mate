"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { dayKey } from "@/lib/dates";

// Date input that works in calendar days (YYYY-MM-DD). While a year is being
// typed the browser reports dates like 0002-12-25; those are not committed.
export function DateField({
  value,
  onCommit,
  ...props
}: {
  value: string | null;
  onCommit: (day: string | null) => void;
} & Omit<React.ComponentProps<typeof Input>, "value" | "onChange" | "type">) {
  const saved = value ? dayKey(value) : "";
  const [draft, setDraft] = useState(saved);
  const [lastSaved, setLastSaved] = useState(saved);
  if (saved !== lastSaved) {
    setLastSaved(saved);
    setDraft(saved);
  }

  return (
    <Input
      {...props}
      type="date"
      value={draft}
      onChange={(e) => {
        const day = e.target.value;
        setDraft(day);
        if (day === "") onCommit(null);
        else if (day >= "1970-01-01" && day.length === 10) onCommit(day);
      }}
      onBlur={() => setDraft(saved)}
    />
  );
}
