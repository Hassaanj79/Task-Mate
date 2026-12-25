"use client";

import { useState } from "react";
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
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToday } from "@/components/views/use-project-view";
import { createGoal, updateGoal, type GoalInput } from "@/lib/actions/goals";
import { displayName } from "@/lib/format";
import type { OrgDirectory } from "@/lib/org-directory";
import type { Goal } from "@/lib/database.types";

const NOBODY = "none";

type Props = {
  directory: OrgDirectory;
  /** The goal to edit, or null for a new one. */
  goal: Goal | null;
  currentUserId: string;
  onClose: () => void;
  onSaved: (id: string) => void;
};

/** Render it only while it's open, so every opening starts afresh. */
export function GoalDialog(props: Props) {
  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent>
        <GoalForm {...props} />
      </DialogContent>
    </Dialog>
  );
}

function GoalForm({ directory, goal, currentUserId, onClose, onSaved }: Props) {
  const today = useToday();
  const [form, setForm] = useState<GoalInput>(() => ({
    name: goal?.name ?? "",
    description: goal?.description ?? "",
    owner_id: goal ? goal.owner_id : currentUserId,
    start_date: goal?.start_date ?? today,
    due_date: goal?.due_date ?? null,
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (next: Partial<GoalInput>) => setForm({ ...form, ...next });
  const owners = directory.members.filter(
    (m) => directory.workerIds.includes(m.id) || m.id === goal?.owner_id,
  );
  const owner = owners.some((m) => m.id === form.owner_id) ? form.owner_id! : NOBODY;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    let id = goal?.id ?? null;
    let problem: string | null;
    if (goal) problem = (await updateGoal(goal.id, form)).error;
    else {
      const result = await createGoal(directory.orgId, form);
      problem = result.error;
      if (result.error === null) id = result.id;
    }
    setBusy(false);
    if (problem || !id) return setError(problem);
    onClose();
    onSaved(id);
  }

  return (
    <form onSubmit={save} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{goal ? "Edit goal" : "New goal"}</DialogTitle>
        <DialogDescription>
          Something to reach, measured by the targets you add to it.
        </DialogDescription>
      </DialogHeader>
      <label className="grid gap-1.5 text-sm font-medium">
        Name
        <Input
          value={form.name}
          maxLength={200}
          required
          placeholder="Open the second store"
          onChange={(e) => set({ name: e.target.value })}
        />
      </label>
      <div className="grid gap-1.5 text-sm font-medium">
        Owner
        <Select
          value={owner}
          onValueChange={(v) => set({ owner_id: v === NOBODY ? null : v })}
        >
          <SelectTrigger className="w-full" aria-label="Owner">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NOBODY}>Nobody</SelectItem>
            {owners.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                {displayName(m)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="grid min-w-0 gap-1.5 text-sm font-medium">
          Start
          <Input
            type="date"
            value={form.start_date}
            required
            onChange={(e) => set({ start_date: e.target.value })}
          />
        </label>
        <label className="grid min-w-0 gap-1.5 text-sm font-medium">
          Due (optional)
          <Input
            type="date"
            value={form.due_date ?? ""}
            min={form.start_date}
            onChange={(e) => set({ due_date: e.target.value || null })}
          />
        </label>
      </div>
      <label className="grid gap-1.5 text-sm font-medium">
        Description (optional)
        <Textarea
          value={form.description}
          maxLength={5000}
          rows={3}
          placeholder="Why it matters"
          onChange={(e) => set({ description: e.target.value })}
        />
      </label>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {goal ? "Save" : "Create goal"}
        </Button>
      </DialogFooter>
    </form>
  );
}
