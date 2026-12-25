"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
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
import { Textarea } from "@/components/ui/textarea";
import { useToday } from "@/components/views/use-project-view";
import { createSprint, updateSprint } from "@/lib/actions/sprints";
import { qk } from "@/lib/queries";
import { nextSprint } from "@/lib/sprints";
import type { Sprint } from "@/lib/database.types";

type Props = {
  orgId: string;
  /** The sprint to edit, or null for a new one. */
  sprint: Sprint | null;
  sprints: Sprint[];
  onClose: () => void;
  onCreated?: (id: string) => void;
};

/** Render it only while it's open, so every opening starts afresh. */
export function SprintDialog(props: Props) {
  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent>
        <SprintForm {...props} />
      </DialogContent>
    </Dialog>
  );
}

function SprintForm({ orgId, sprint, sprints, onClose, onCreated }: Props) {
  const today = useToday();
  const queryClient = useQueryClient();
  const [form, setForm] = useState(() =>
    sprint
      ? {
          name: sprint.name,
          goal: sprint.goal ?? "",
          start_date: sprint.start_date,
          end_date: sprint.end_date,
        }
      : nextSprint(sprints, today),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (next: Partial<typeof form>) => setForm({ ...form, ...next });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    let created: string | null = null;
    let problem: string | null;
    if (sprint) problem = (await updateSprint(sprint.id, form)).error;
    else {
      const result = await createSprint(orgId, form);
      problem = result.error;
      if (result.error === null) created = result.id;
    }
    setBusy(false);
    if (problem) return setError(problem);
    void queryClient.invalidateQueries({ queryKey: qk.sprints(orgId) });
    onClose();
    if (created) onCreated?.(created);
  }

  return (
    <form onSubmit={save} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{sprint ? "Edit sprint" : "New sprint"}</DialogTitle>
        <DialogDescription>
          A stretch of time for a set of tasks, from any project.
        </DialogDescription>
      </DialogHeader>
      <label className="grid gap-1.5 text-sm font-medium">
        Name
        <Input
          value={form.name}
          maxLength={80}
          required
          onChange={(e) => set({ name: e.target.value })}
        />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="grid min-w-0 gap-1.5 text-sm font-medium">
          First day
          <Input
            type="date"
            value={form.start_date}
            required
            onChange={(e) => set({ start_date: e.target.value })}
          />
        </label>
        <label className="grid min-w-0 gap-1.5 text-sm font-medium">
          Last day
          <Input
            type="date"
            value={form.end_date}
            min={form.start_date}
            required
            onChange={(e) => set({ end_date: e.target.value })}
          />
        </label>
      </div>
      <label className="grid gap-1.5 text-sm font-medium">
        Goal (optional)
        <Textarea
          value={form.goal}
          maxLength={1000}
          rows={3}
          placeholder="What should be true when it ends?"
          onChange={(e) => set({ goal: e.target.value })}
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
          {sprint ? "Save" : "Create sprint"}
        </Button>
      </DialogFooter>
    </form>
  );
}
