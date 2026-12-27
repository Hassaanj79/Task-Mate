"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Repeat } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PropertyRow } from "@/components/task/property-row";
import { setRecurrence } from "@/lib/actions/power";
import { fetchRecurrence, qk } from "@/lib/queries";
import { REPEAT_UNITS, WEEKDAYS, repeatText, type RepeatRule } from "@/lib/recurrence";
import { cn } from "@/lib/utils";
import type { RepeatUnit } from "@/lib/database.types";

const NEW_RULE: RepeatRule = {
  unit: "week",
  every: 1,
  weekdays: [],
  from_completion: false,
  until: null,
};

/** The "Repeat" row of the task panel. */
export function RepeatPicker({
  taskId,
  orgId,
  projectId,
  canWrite,
}: {
  taskId: string;
  orgId: string;
  projectId: string;
  canWrite: boolean;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const { data } = useQuery({
    queryKey: qk.recurrence(taskId),
    queryFn: () => fetchRecurrence(taskId),
  });
  if (!data) return null;
  const text = data.rule ? repeatText(data.rule) : "Doesn't repeat";

  async function save(rule: RepeatRule | null) {
    const res = await setRecurrence(taskId, orgId, rule);
    if (res.error) toast.error(res.error);
    else setOpen(false);
    queryClient.invalidateQueries({ queryKey: qk.recurrence(taskId) });
    queryClient.invalidateQueries({ queryKey: qk.extras(projectId) });
    queryClient.invalidateQueries({ queryKey: qk.activity(taskId) });
  }

  return (
    <PropertyRow icon={Repeat} label="Repeat">
      {canWrite ? (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={`Repeat: ${text}`}
              className={cn(
                "min-h-8 w-full rounded-lg px-2 text-left hover:bg-muted",
                !data.rule && "text-muted-foreground",
              )}
            >
              {text}
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-80 gap-3">
            <RuleForm initial={data.rule} onSave={save} />
          </PopoverContent>
        </Popover>
      ) : (
        <span className="px-2">{text}</span>
      )}
    </PropertyRow>
  );
}

function RuleForm({
  initial,
  onSave,
}: {
  initial: RepeatRule | null;
  onSave: (rule: RepeatRule | null) => Promise<void>;
}) {
  const [rule, setRule] = useState<RepeatRule>(initial ?? NEW_RULE);
  const [every, setEvery] = useState(String(rule.every));
  const [pending, setPending] = useState(false);
  const set = (p: Partial<RepeatRule>) => setRule((r) => ({ ...r, ...p }));
  const submit = async (next: RepeatRule | null) => {
    setPending(true);
    await onSave(next);
    setPending(false);
  };

  return (
    <>
      <div className="flex items-center gap-2">
        <span>Every</span>
        <Input
          type="number"
          min={1}
          max={365}
          aria-label="Repeat every"
          value={every}
          onChange={(e) => setEvery(e.target.value)}
          className="h-8 w-16"
        />
        <Select value={rule.unit} onValueChange={(u) => set({ unit: u as RepeatUnit })}>
          <SelectTrigger className="h-8 flex-1" aria-label="Repeat unit">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {REPEAT_UNITS.map((u) => (
              <SelectItem key={u} value={u}>
                {Number(every) === 1 ? u : `${u}s`}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {rule.unit === "week" && (
        <div role="group" aria-label="On these days" className="flex gap-1">
          {WEEKDAYS.map((name, i) => {
            const on = rule.weekdays.includes(i + 1);
            return (
              <button
                key={name}
                type="button"
                aria-pressed={on}
                aria-label={name}
                onClick={() =>
                  set({
                    weekdays: on
                      ? rule.weekdays.filter((d) => d !== i + 1)
                      : [...rule.weekdays, i + 1],
                  })
                }
                className={cn(
                  "flex-1 rounded-md border py-1 text-xs",
                  on ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
                )}
              >
                {name.slice(0, 2)}
              </button>
            );
          })}
        </div>
      )}

      <label className="grid gap-1">
        <span className="text-xs text-muted-foreground">Count from</span>
        <Select
          value={rule.from_completion ? "done" : "due"}
          onValueChange={(v) => set({ from_completion: v === "done" })}
        >
          <SelectTrigger className="h-8 w-full" aria-label="Count from">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="due">The due date</SelectItem>
            <SelectItem value="done">The day it&apos;s finished</SelectItem>
          </SelectContent>
        </Select>
      </label>

      <label className="grid gap-1">
        <span className="text-xs text-muted-foreground">Until (optional)</span>
        <Input
          type="date"
          aria-label="Repeat until"
          value={rule.until ?? ""}
          onChange={(e) => set({ until: e.target.value || null })}
          className="h-8"
        />
      </label>

      <p className="text-xs text-muted-foreground">
        The next task is created when this one is finished.
      </p>
      <div className="flex justify-between gap-2">
        {initial ? (
          <Button variant="ghost" size="sm" disabled={pending} onClick={() => submit(null)}>
            Stop repeating
          </Button>
        ) : (
          <span />
        )}
        <Button
          size="sm"
          disabled={pending}
          onClick={() => submit({ ...rule, every: Number(every) })}
        >
          Save
        </Button>
      </div>
    </>
  );
}
