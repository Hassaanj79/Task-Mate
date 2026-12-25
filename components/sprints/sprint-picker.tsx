"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useSprints } from "@/components/sprints/use-sprints";
import { sprintDates } from "@/lib/sprints";

const NONE = "none";

/** The "Sprint" row of the task panel. */
export function SprintPicker({
  orgId,
  value,
  inherited,
  disabled,
  onChange,
}: {
  orgId: string;
  value: string | null;
  /** A subtask: it follows its parent. */
  inherited: boolean;
  disabled: boolean;
  onChange: (sprintId: string | null) => void;
}) {
  const { sprints, available } = useSprints(orgId);
  if (!available || (inherited && !value) || (!value && sprints.length === 0)) return null;
  return (
    <>
      <span className="text-muted-foreground">Sprint</span>
      {inherited ? (
        <span className="truncate py-1" title="Subtasks follow their parent task">
          {sprints.find((s) => s.id === value)?.name}
        </span>
      ) : (
        <Select
          value={value ?? NONE}
          disabled={disabled}
          onValueChange={(v) => onChange(v === NONE ? null : v)}
        >
          <SelectTrigger className="h-8 w-full" aria-label="Sprint">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>No sprint</SelectItem>
            {sprints
              .filter((s) => !s.completed_at || s.id === value)
              .map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                  <span className="text-muted-foreground">
                    {s.completed_at ? "finished" : sprintDates(s)}
                  </span>
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
      )}
    </>
  );
}
