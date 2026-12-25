"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { useProject } from "@/components/project/project-context";
import { setDependency } from "@/lib/actions/power";
import { fetchDependencies, qk, searchTasks, type LinkedTask } from "@/lib/queries";
import { taskHref } from "@/lib/links";
import { cn } from "@/lib/utils";

export function Dependencies({ taskId, canWrite }: { taskId: string; canWrite: boolean }) {
  const { orgId, orgSlug, projectId, setOpenTaskId } = useProject();
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: qk.dependencies(taskId),
    queryFn: () => fetchDependencies(taskId),
  });
  if (!data || (!canWrite && data.waitingOn.length + data.blocking.length === 0)) return null;

  async function set(waiting: string, blocker: string, on: boolean) {
    const res = await setDependency(waiting, blocker, orgId, on);
    if (res.error) toast.error(res.error);
    // The other task's panel shows the same link.
    queryClient.invalidateQueries({ queryKey: ["task"] });
    queryClient.invalidateQueries({ queryKey: ["tasks"] });
  }

  const linked = [...data.waitingOn, ...data.blocking].map((t) => t.id);
  const side = (label: string, tasks: LinkedTask[], link: (other: string, on: boolean) => void) => (
    <div role="group" aria-label={label}>
      <div className="flex items-center gap-2">
        <span className="text-xs text-muted-foreground">{label}</span>
        {canWrite && (
          <TaskPicker
            label={`Add to ${label.toLowerCase()}`}
            orgId={orgId}
            projectId={projectId}
            exclude={[taskId, ...linked]}
            onPick={(id) => link(id, true)}
          />
        )}
      </div>
      {tasks.map((t) => {
        const done = t.status?.category === "done";
        const name = cn(
          "min-w-0 flex-1 truncate text-left text-sm hover:underline",
          done && "text-muted-foreground line-through",
        );
        return (
          <div key={t.id} className="group flex items-center gap-2 py-1">
            <span
              title={t.status?.name ?? "No status"}
              className="size-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: t.status?.color ?? "#94a3b8" }}
            />
            {t.project_id === projectId ? (
              <button type="button" onClick={() => setOpenTaskId(t.id)} className={name}>
                {t.title}
              </button>
            ) : (
              <Link href={taskHref(orgSlug, t.project_id, t.id)} className={name}>
                {t.title}
                <span className="ml-1.5 text-xs text-muted-foreground">{t.project?.name}</span>
              </Link>
            )}
            {canWrite && (
              <button
                type="button"
                aria-label={`Unlink ${t.title}`}
                onClick={() => link(t.id, false)}
                className="rounded p-1 text-muted-foreground opacity-0 hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );

  return (
    <>
      <div>
        <h3 className="mb-2 text-sm font-medium">Dependencies</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          {side("Waiting on", data.waitingOn, (other, on) => void set(taskId, other, on))}
          {side("Blocking", data.blocking, (other, on) => void set(other, taskId, on))}
        </div>
      </div>
      <Separator />
    </>
  );
}

function TaskPicker({
  label,
  orgId,
  projectId,
  exclude,
  onPick,
}: {
  label: string;
  orgId: string;
  projectId: string;
  exclude: string[];
  onPick: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const { data: found = [], isFetching } = useQuery({
    queryKey: ["task-search", orgId, text],
    queryFn: () => searchTasks(orgId, text),
    enabled: open,
    placeholderData: (old) => old,
    staleTime: 10_000,
  });
  // This project's tasks first.
  const shown = found
    .filter((t) => !exclude.includes(t.id))
    .sort((a, b) => Number(b.project_id === projectId) - Number(a.project_id === projectId));

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        setText("");
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="size-6" aria-label={label} title={label}>
          <Plus className="size-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 gap-1.5 p-2">
        <Input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Find a task…"
          aria-label="Find a task"
          className="h-8"
        />
        <div className="max-h-60 overflow-y-auto">
          {shown.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setOpen(false);
                onPick(t.id);
              }}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-accent"
            >
              <span
                className="size-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: t.status?.color ?? "#94a3b8" }}
              />
              <span className="min-w-0 flex-1 truncate">{t.title}</span>
              {t.project_id !== projectId && (
                <span className="max-w-24 truncate text-xs text-muted-foreground">
                  {t.project?.name}
                </span>
              )}
            </button>
          ))}
          {shown.length === 0 && !isFetching && (
            <p className="px-2 py-1.5 text-xs text-muted-foreground">No tasks found.</p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
