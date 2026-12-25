"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { planned, shortDay } from "@/components/reports/format";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { bulkUpdateTasks } from "@/lib/actions/bulk";
import { fetchPlanning, qk } from "@/lib/queries";
import type { DirectoryProject } from "@/lib/org-directory";
import type { Sprint } from "@/lib/database.types";

const SHOWN = 100;

export function AddTasksDialog({
  orgId,
  sprint,
  sprints,
  projects,
  onClose,
  onAdded,
}: {
  orgId: string;
  sprint: Sprint;
  sprints: Sprint[];
  projects: DirectoryProject[];
  onClose: () => void;
  onAdded: () => void;
}) {
  const [text, setText] = useState("");
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const { data, error } = useQuery({
    queryKey: qk.planning(orgId, null),
    queryFn: () => fetchPlanning(orgId, null),
    staleTime: 0,
  });

  const projectName = new Map(projects.map((p) => [p.id, p.name]));
  const sprintName = new Map(sprints.map((s) => [s.id, s.name]));
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const found = (data ?? []).filter((t) => {
    if (t.parent_id || t.sprint_id === sprint.id) return false;
    const where = `${t.title} ${projectName.get(t.project_id) ?? ""}`.toLowerCase();
    return words.every((w) => where.includes(w));
  });

  async function add() {
    setBusy(true);
    const ids = [...chosen];
    let added = 0;
    let problem: string | null = null;
    for (let i = 0; i < ids.length && !problem; i += 100) {
      const result = await bulkUpdateTasks(orgId, ids.slice(i, i + 100), {
        kind: "sprint",
        sprintId: sprint.id,
      });
      problem = result.error;
      added += result.changed.length;
    }
    setBusy(false);
    if (added) onAdded();
    if (problem) return void toast.error(problem);
    toast.success(`Added ${added} task${added === 1 ? "" : "s"} to ${sprint.name}`);
    onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="grid-cols-[minmax(0,1fr)] sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Add tasks to {sprint.name}</DialogTitle>
          <DialogDescription>
            Open tasks from every project. Subtasks come along with their task.
          </DialogDescription>
        </DialogHeader>
        <Input
          autoFocus
          value={text}
          placeholder="Search by task or project"
          aria-label="Search tasks"
          onChange={(e) => setText(e.target.value)}
        />
        <div className="h-80 overflow-y-auto rounded-md border">
          {error ? (
            <p className="p-6 text-center text-sm text-muted-foreground">
              Couldn&apos;t load the tasks.
            </p>
          ) : !data ? (
            <Loader2 className="mx-auto mt-10 size-5 animate-spin text-muted-foreground" />
          ) : found.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">
              {words.length ? "No open task matches." : "Every open task is already in this sprint."}
            </p>
          ) : (
            <ul className="divide-y">
              {found.slice(0, SHOWN).map((t) => (
                <li key={t.id}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-muted/50">
                    <Checkbox
                      checked={chosen.has(t.id)}
                      onCheckedChange={(on) => {
                        const next = new Set(chosen);
                        if (on) next.add(t.id);
                        else next.delete(t.id);
                        setChosen(next);
                      }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{t.title}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {[
                          projectName.get(t.project_id),
                          t.due_date && `due ${shortDay(t.due_date)}`,
                          t.sprint_id && `now in ${sprintName.get(t.sprint_id) ?? "another sprint"}`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    {t.estimate_minutes !== null && (
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {planned(t.estimate_minutes)}
                      </span>
                    )}
                  </label>
                </li>
              ))}
              {found.length > SHOWN && (
                <li className="px-3 py-2 text-xs text-muted-foreground">
                  {found.length - SHOWN} more. Search to narrow them down.
                </li>
              )}
            </ul>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy || chosen.size === 0} onClick={add}>
            {chosen.size === 0
              ? "Add tasks"
              : `Add ${chosen.size} task${chosen.size === 1 ? "" : "s"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
