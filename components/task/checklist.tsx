"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import {
  addChecklistItems,
  deleteChecklistItem,
  updateChecklistItem,
} from "@/lib/actions/power";
import { fetchChecklist, qk } from "@/lib/queries";
import { cn } from "@/lib/utils";
import type { ChecklistItem } from "@/lib/database.types";

export function Checklist({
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
  const key = qk.checklist(taskId);
  const [title, setTitle] = useState("");
  const { data: items } = useQuery({ queryKey: key, queryFn: () => fetchChecklist(taskId) });

  if (!items || (items.length === 0 && !canWrite)) return null;

  async function save(
    change: ((old: ChecklistItem[]) => ChecklistItem[]) | null,
    run: () => Promise<{ error: string | null }>,
  ) {
    if (change) {
      await queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData<ChecklistItem[] | null>(key, (old) => old && change(old));
    }
    const res = await run();
    if (res.error) toast.error(res.error);
    queryClient.invalidateQueries({ queryKey: key });
    queryClient.invalidateQueries({ queryKey: qk.extras(projectId) });
    return !res.error;
  }

  const patch = (id: string, fields: Partial<Pick<ChecklistItem, "title" | "done" | "position">>) =>
    save(
      (old) =>
        old
          .map((i) => (i.id === id ? { ...i, ...fields } : i))
          .sort((a, b) => a.position - b.position),
      () => updateChecklistItem(id, fields),
    );

  function move(index: number, dir: -1 | 1) {
    const list = items!;
    // Halfway between the two items it lands between.
    const near = list[index + dir];
    const far = list[index + 2 * dir];
    const position = far
      ? (Number(near.position) + Number(far.position)) / 2
      : Number(near.position) + dir * 1000;
    void patch(list[index].id, { position });
  }

  async function add(lines: string[]) {
    const clean = lines.map((l) => l.trim()).filter(Boolean);
    if (clean.length === 0) return;
    setTitle("");
    if (!(await save(null, () => addChecklistItems(taskId, orgId, clean)))) setTitle(clean[0]);
  }

  const done = items.filter((i) => i.done).length;

  return (
    <>
      <div role="group" aria-label="Checklist">
        <h3 className="mb-2 text-sm font-medium">
          Checklist
          {items.length > 0 && (
            <span className="ml-2 text-xs font-normal text-muted-foreground">
              {done} / {items.length}
            </span>
          )}
        </h3>
        {items.length > 0 && (
          <div className="mb-2 h-1 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary transition-[width]"
              style={{ width: `${(done / items.length) * 100}%` }}
            />
          </div>
        )}
        {items.map((item, i) => (
          <div
            key={item.id}
            className="group -mx-1.5 flex items-center gap-2 rounded-md px-1.5 py-0.5 hover:bg-accent/50"
          >
            <Checkbox
              checked={item.done}
              disabled={!canWrite}
              aria-label={item.title}
              onCheckedChange={(v) => patch(item.id, { done: v === true })}
            />
            <input
              key={item.title}
              defaultValue={item.title}
              readOnly={!canWrite}
              maxLength={500}
              aria-label={`Edit ${item.title}`}
              onBlur={(e) => {
                const next = e.target.value.trim();
                if (!next) e.target.value = item.title;
                else if (next !== item.title) void patch(item.id, { title: next });
              }}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              className={cn(
                "min-w-0 flex-1 bg-transparent py-1 text-sm outline-none",
                item.done && "text-muted-foreground line-through",
              )}
            />
            {canWrite && (
              <span className="flex opacity-0 transition group-focus-within:opacity-100 group-hover:opacity-100">
                <RowButton label={`Move ${item.title} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                  <ArrowUp className="size-3.5" />
                </RowButton>
                <RowButton
                  label={`Move ${item.title} down`}
                  disabled={i === items.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <ArrowDown className="size-3.5" />
                </RowButton>
                <RowButton
                  label={`Delete ${item.title}`}
                  onClick={() =>
                    save(
                      (old) => old.filter((x) => x.id !== item.id),
                      () => deleteChecklistItem(item.id),
                    )
                  }
                >
                  <Trash2 className="size-3.5" />
                </RowButton>
              </span>
            )}
          </div>
        ))}
        {canWrite && (
          <div className="flex items-center gap-2">
            <Plus className="size-4 text-muted-foreground" />
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Add a checklist item"
              className="h-8 border-0 px-0 shadow-none focus-visible:ring-0"
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                void add([title]);
              }}
              // A pasted list becomes one item per line.
              onPaste={(e) => {
                const lines = e.clipboardData.getData("text").split(/\r?\n/);
                if (lines.filter((l) => l.trim()).length < 2) return;
                e.preventDefault();
                void add(lines.map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+(?:\[[ x]\]\s*)?/i, "")));
              }}
            />
          </div>
        )}
      </div>
      <Separator />
    </>
  );
}

function RowButton({
  label,
  children,
  ...props
}: { label: string } & React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      aria-label={label}
      className="rounded p-1 text-muted-foreground hover:text-foreground disabled:opacity-30"
      {...props}
    >
      {children}
    </button>
  );
}
