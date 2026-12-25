"use client";

import { useState } from "react";
import { useSprints } from "@/components/sprints/use-sprints";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { addTarget, updateTarget } from "@/lib/actions/goals";
import { cn } from "@/lib/utils";
import type { OrgDirectory } from "@/lib/org-directory";
import type { GoalTarget } from "@/lib/database.types";

const KINDS: { id: GoalTarget["kind"]; title: string; hint: string }[] = [
  { id: "number", title: "Number", hint: "Repairs, revenue, days…" },
  { id: "check", title: "Done or not", hint: "One thing to finish" },
  { id: "tasks", title: "Tasks", hint: "Follows a project or sprint" },
];

type Props = {
  directory: OrgDirectory;
  goalId: string;
  /** The target to edit, or null for a new one. */
  target: GoalTarget | null;
  onClose: () => void;
  onSaved: () => void;
};

/** Render it only while it's open, so every opening starts afresh. */
export function TargetDialog(props: Props) {
  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent>
        <TargetForm {...props} />
      </DialogContent>
    </Dialog>
  );
}

function TargetForm({ directory, goalId, target, onClose, onSaved }: Props) {
  const { sprints } = useSprints(directory.orgId);
  const [kind, setKind] = useState<GoalTarget["kind"]>(target?.kind ?? "number");
  const [name, setName] = useState(target?.name ?? "");
  const [unit, setUnit] = useState(target?.unit ?? "");
  const [start, setStart] = useState(String(target?.start_value ?? 0));
  const [goal, setGoal] = useState(target ? String(target.target_value) : "");
  /** "project:<id>" or "sprint:<id>" */
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const projects = directory.projects.filter((p) => !p.archived);
  const open = sprints.filter((s) => !s.completed_at);

  function choose(value: string) {
    setSource(value);
    const [type, id] = value.split(":");
    const picked = (type === "project" ? projects : open).find((x) => x.id === id);
    if (!name.trim() && picked) setName(`Finish ${picked.name}`.slice(0, 200));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const [type, id] = source.split(":");
    const input = {
      name,
      kind,
      unit,
      start_value: Number(start),
      target_value: Number(goal),
      project_id: type === "project" ? id : null,
      sprint_id: type === "sprint" ? id : null,
    };
    const result = target
      ? await updateTarget(target.id, input)
      : await addTarget(directory.orgId, goalId, input);
    setBusy(false);
    if (result.error) return setError(result.error);
    onClose();
    onSaved();
  }

  return (
    <form onSubmit={save} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{target ? "Edit target" : "Add a target"}</DialogTitle>
        <DialogDescription>How you&apos;ll know the goal is reached.</DialogDescription>
      </DialogHeader>
      {!target && (
        <div role="radiogroup" aria-label="Kind of target" className="grid grid-cols-3 gap-2">
          {KINDS.map((k) => (
            <button
              key={k.id}
              type="button"
              role="radio"
              aria-checked={kind === k.id}
              onClick={() => setKind(k.id)}
              className={cn(
                "rounded-lg border p-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                kind === k.id ? "border-primary bg-accent" : "hover:bg-muted",
              )}
            >
              <span className="block text-sm font-medium">{k.title}</span>
              <span className="block text-xs text-muted-foreground">{k.hint}</span>
            </button>
          ))}
        </div>
      )}
      {kind === "tasks" && !target && (
        <div className="grid gap-1.5 text-sm font-medium">
          Tasks of
          <Select value={source} onValueChange={choose}>
            <SelectTrigger className="w-full" aria-label="Tasks of">
              <SelectValue placeholder="Choose a project or sprint" />
            </SelectTrigger>
            <SelectContent>
              {projects.length > 0 && (
                <SelectGroup>
                  <SelectLabel>Projects</SelectLabel>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={`project:${p.id}`}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
              {open.length > 0 && (
                <SelectGroup>
                  <SelectLabel>Sprints</SelectLabel>
                  {open.map((s) => (
                    <SelectItem key={s.id} value={`sprint:${s.id}`}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
            </SelectContent>
          </Select>
          <p className="text-xs font-normal text-muted-foreground">
            Everyone in the workspace sees how many of its tasks are done, even in a private
            project.
          </p>
        </div>
      )}
      <label className="grid gap-1.5 text-sm font-medium">
        Name
        <Input
          value={name}
          maxLength={200}
          required
          placeholder={kind === "number" ? "Repairs per month" : "Sign the lease"}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      {kind === "number" && (
        <div className="grid grid-cols-3 gap-3">
          <label className="grid min-w-0 gap-1.5 text-sm font-medium">
            Start
            <Input
              type="number"
              step="any"
              required
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </label>
          <label className="grid min-w-0 gap-1.5 text-sm font-medium">
            Target
            <Input
              type="number"
              step="any"
              required
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
            />
          </label>
          <label className="grid min-w-0 gap-1.5 text-sm font-medium">
            Unit
            <Input
              value={unit}
              maxLength={20}
              placeholder="$, %, repairs"
              onChange={(e) => setUnit(e.target.value)}
            />
          </label>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || (kind === "tasks" && !target && !source)}>
          {target ? "Save" : "Add target"}
        </Button>
      </DialogFooter>
    </form>
  );
}
