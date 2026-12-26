"use client";

import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { JSONContent } from "@tiptap/react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useProject } from "@/components/project/project-context";
import { AssigneePicker } from "@/components/task/assignee-picker";
import { DateField } from "@/components/task/date-field";
import { LabelPicker } from "@/components/task/label-picker";
import { RichTextEditor } from "@/components/task/rich-text-editor";
import { PriorityFlag } from "@/components/task/task-bits";
import { PRIORITIES } from "@/lib/constants";
import { fetchStatuses, qk } from "@/lib/queries";
import { createTask } from "@/lib/actions/tasks";
import { openStatusId } from "@/lib/status";
import type { TaskPriority } from "@/lib/database.types";
import { toast } from "sonner";

const toggled = (ids: string[], id: string, on: boolean) =>
  on ? [...ids.filter((x) => x !== id), id] : ids.filter((x) => x !== id);

const hasText = (doc: JSONContent | null) =>
  doc !== null && JSON.stringify(doc).includes('"text":');

/** The "New task" window: everything about a task, saved in one go. */
export function QuickAddTask({
  open,
  onOpenChange,
  defaultStatusId,
  dueDate,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  defaultStatusId?: string;
  /** Calendar day (YYYY-MM-DD) the task is due. */
  dueDate?: string;
}) {
  const { orgId, projectId, projectName, members, setOpenTaskId } = useProject();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState<JSONContent | null>(null);
  const [round, setRound] = useState(0);
  const [statusId, setStatusId] = useState<string | undefined>(defaultStatusId);
  const [priority, setPriority] = useState<TaskPriority>("none");
  const [assignees, setAssignees] = useState<string[]>([]);
  const [labels, setLabels] = useState<string[]>([]);
  const [start, setStart] = useState<string | null>(null);
  const [due, setDue] = useState<string | null>(dueDate ?? null);
  const [another, setAnother] = useState(false);

  const { data: statuses = [] } = useQuery({
    queryKey: qk.statuses(projectId),
    queryFn: () => fetchStatuses(projectId),
    enabled: open,
  });
  const selected = statusId ?? openStatusId(statuses) ?? statuses[0]?.id;
  const written = title.trim() !== "" || hasText(description);

  async function submit() {
    if (!title.trim() || pending) return;
    setPending(true);
    let res: Awaited<ReturnType<typeof createTask>>;
    try {
      res = await createTask({
        orgId,
        projectId,
        statusId: selected ?? null,
        title: title.replace(/\s+/g, " "),
        preset: {
          priority,
          assignee_ids: assignees,
          label_ids: labels,
          start_date: start ?? undefined,
          due_date: due ?? undefined,
          description: hasText(description) ? description : undefined,
        },
      });
    } catch {
      res = { error: "Couldn't reach the server. Your task is still here; try again." };
    }
    setPending(false);
    if (res.error !== null) {
      toast.error(res.error);
      return;
    }
    const { id, unsaved } = res;
    queryClient.invalidateQueries({ queryKey: qk.tasks(projectId) });
    const action = { label: "Open", onClick: () => setOpenTaskId(id) };
    if (unsaved.length > 0)
      toast.warning(`Task created, but its ${unsaved.join(" and ")} didn't save.`, { action });
    else toast.success("Task created", { action });
    if (!another) {
      onOpenChange(false);
      return;
    }
    // Same status, people and dates for the next one.
    setTitle("");
    setDescription(null);
    setRound((n) => n + 1);
    titleRef.current?.focus();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        // A stray click mustn't throw away what was written.
        onPointerDownOutside={(e) => written && e.preventDefault()}
        className="top-[8vh] flex max-h-[84dvh] translate-y-0 flex-col gap-0 overflow-hidden rounded-2xl p-0 shadow-lg sm:max-w-[44rem]"
        onKeyDownCapture={(e) => {
          if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey)) return;
          e.preventDefault();
          e.stopPropagation();
          void submit();
        }}
      >
        <header className="flex h-12 shrink-0 items-center gap-2 border-b pl-5 pr-12">
          <DialogTitle className="text-sm font-semibold">New task</DialogTitle>
          <DialogDescription className="truncate rounded-md bg-secondary px-2 py-0.5 text-xs">
            in {projectName}
          </DialogDescription>
        </header>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
          <textarea
            ref={titleRef}
            autoFocus
            rows={1}
            maxLength={500}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-label="Title"
            placeholder="What needs to be done?"
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
              e.preventDefault();
              void submit();
            }}
            className="block field-sizing-content w-full resize-none bg-transparent text-xl font-semibold leading-snug tracking-[-0.02em] outline-none placeholder:text-muted-foreground/70"
          />
          <RichTextEditor
            key={round}
            label="Description"
            value={null}
            placeholder="Add details, steps or a list…"
            onChange={setDescription}
            className="min-h-32"
          />
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 px-5 pb-4 pt-2">
          <Select value={selected ?? ""} onValueChange={(v) => v && setStatusId(v)}>
            <SelectTrigger aria-label="Status">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              {statuses.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  <span
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: s.color ?? "#94a3b8" }}
                  />
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex h-8 max-w-56 items-center rounded-lg border px-1.5">
            <AssigneePicker
              value={assignees}
              members={members}
              showNames
              onToggle={(id, on) => setAssignees((ids) => toggled(ids, id, on))}
            />
          </div>
          <Select value={priority} onValueChange={(v) => setPriority(v as TaskPriority)}>
            <SelectTrigger aria-label="Priority">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PRIORITIES.map((p) => (
                <SelectItem key={p.value} value={p.value}>
                  <PriorityFlag priority={p.value} showLabel />
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <DateChip label="Start" value={start} onChange={setStart} />
          <DateChip label="Due" value={due} onChange={setDue} />
          <LabelPicker
            orgId={orgId}
            selectedIds={labels}
            onToggle={(id, on) => setLabels((ids) => toggled(ids, id, on))}
          />
        </div>

        <footer className="flex shrink-0 items-center justify-between gap-3 border-t bg-muted/50 px-5 py-3">
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <Checkbox checked={another} onCheckedChange={(v) => setAnother(v === true)} />
            Create another
          </label>
          <Button onClick={submit} disabled={pending || !title.trim()}>
            {pending && <Loader2 className="size-4 animate-spin" />}
            Create task
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

function DateChip({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | null;
  onChange: (day: string | null) => void;
}) {
  return (
    <label className="flex h-8 items-center gap-1 rounded-lg border pl-2.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <DateField
        aria-label={`${label} date`}
        value={value}
        onCommit={onChange}
        className="h-7 w-32 border-0 bg-transparent px-1 shadow-none focus-visible:ring-0 dark:bg-transparent"
      />
    </label>
  );
}
