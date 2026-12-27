"use client";

import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type JSONContent } from "@tiptap/react";
import {
  Archive,
  CalendarCheck,
  CalendarDays,
  Check,
  ChevronRight,
  CircleDot,
  Flag,
  Link2,
  Loader2,
  SlidersHorizontal,
  Tag,
  Users,
  X,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { TaskRecords } from "@/components/crm/task-records";
import { TaskChats } from "@/components/support/task-chats";
import { RichTextEditor } from "@/components/task/rich-text-editor";
import { LabelPicker } from "@/components/task/label-picker";
import { PropertyRow, Section, plainControl } from "@/components/task/property-row";
import { TaskActivity } from "@/components/task/task-activity";
import { AttachmentsList } from "@/components/task/attachments-list";
import { SubtaskList } from "@/components/task/subtask-list";
import { PriorityFlag } from "@/components/task/task-bits";
import { AssigneePicker } from "@/components/task/assignee-picker";
import { DateField } from "@/components/task/date-field";
import { Checklist } from "@/components/task/checklist";
import { Dependencies } from "@/components/task/dependencies";
import { FieldInput } from "@/components/task/field-input";
import { RepeatPicker } from "@/components/task/repeat-picker";
import { SaveTemplateButton } from "@/components/task/save-template";
import { SprintPicker } from "@/components/sprints/sprint-picker";
import { TimeTracking } from "@/components/task/time-tracking";
import { useExtras, useFields, warnIfWaiting } from "@/components/views/use-extras";
import { FollowButton } from "@/components/task/follow-button";
import { useProject } from "@/components/project/project-context";
import {
  fetchTask,
  fetchStatuses,
  qk,
} from "@/lib/queries";
import {
  updateTaskFields,
  setTaskAssignee,
  setTaskLabel,
  archiveTask,
  restoreTask,
} from "@/lib/actions/tasks";
import { setFieldValue } from "@/lib/actions/power";
import { PRIORITIES } from "@/lib/constants";
import { canWrite } from "@/lib/rbac";
import { dayToTimestamp } from "@/lib/dates";
import { mentionSafeDialog } from "@/lib/mention";
import { completeStatusId, doneStatusIds, openStatusId } from "@/lib/status";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { taskHref } from "@/lib/links";
import { toast } from "sonner";
import type { FieldValue, TaskPriority } from "@/lib/database.types";

export function TaskPanel() {
  const {
    orgId,
    orgSlug,
    projectId,
    projectName,
    role,
    members,
    currentUserId,
    openTaskId,
    setOpenTaskId,
  } = useProject();
  const queryClient = useQueryClient();
  const writable = canWrite(role);
  const open = openTaskId !== null;
  const { extras } = useExtras();
  const { fields } = useFields();

  const { data: task, isLoading, isError } = useQuery({
    queryKey: openTaskId ? qk.task(openTaskId) : ["task", "none"],
    queryFn: () => fetchTask(openTaskId!),
    enabled: open,
  });
  const { data: statuses = [] } = useQuery({
    queryKey: qk.statuses(projectId),
    queryFn: () => fetchStatuses(projectId),
  });
  const parentId = task?.parent_id ?? null;
  const { data: parent } = useQuery({
    queryKey: parentId ? qk.task(parentId) : ["task", "none"],
    queryFn: () => fetchTask(parentId!),
    enabled: parentId !== null,
  });

  function invalidateAll(id: string) {
    queryClient.invalidateQueries({ queryKey: qk.task(id) });
    queryClient.invalidateQueries({ queryKey: qk.tasks(projectId) });
    queryClient.invalidateQueries({ queryKey: qk.activity(id) });
    // This task may be listed as a subtask of another.
    queryClient.invalidateQueries({ queryKey: ["subtasks"] });
  }

  async function patch(id: string, p: Parameters<typeof updateTaskFields>[2]) {
    const res = await updateTaskFields(id, orgId, p);
    if (res.error) toast.error(res.error);
    else warnIfWaiting(queryClient, projectId, id, p.status_id);
    invalidateAll(id);
  }

  async function setField(id: string, fieldId: string, value: FieldValue | null) {
    const res = await setFieldValue(id, orgId, fieldId, value);
    if (res.error) toast.error(res.error);
    invalidateAll(id);
  }

  async function toggleAssignee(id: string, userId: string, attach: boolean) {
    const res = await setTaskAssignee(id, orgId, userId, attach);
    if (res.error) toast.error(res.error);
    invalidateAll(id);
  }

  async function toggleLabel(id: string, labelId: string, attach: boolean) {
    const res = await setTaskLabel(id, orgId, labelId, attach);
    if (res.error) toast.error(res.error);
    invalidateAll(id);
  }

  // Debounce description saves so we don't write on every keystroke. The
  // pending save keeps its own task id and is flushed, not dropped, when the
  // panel moves to another task or closes.
  const pendingDesc = useRef<{
    timer: ReturnType<typeof setTimeout>;
    save: () => void;
  } | null>(null);
  function flushDescription() {
    if (!pendingDesc.current) return;
    clearTimeout(pendingDesc.current.timer);
    pendingDesc.current.save();
  }
  function saveDescription(id: string, json: unknown) {
    if (pendingDesc.current) clearTimeout(pendingDesc.current.timer);
    const save = () => {
      pendingDesc.current = null;
      void patch(id, { description: json });
    };
    pendingDesc.current = { save, timer: setTimeout(save, 800) };
  }
  useEffect(
    () => () => flushDescription(),
    [openTaskId],
  );

  async function copyLink(id: string) {
    try {
      await navigator.clipboard.writeText(
        window.location.origin + taskHref(orgSlug, projectId, id),
      );
      toast.success("Link copied");
    } catch {
      toast.error("Couldn't copy the link.");
    }
  }

  async function onArchive() {
    if (!openTaskId) return;
    const id = openTaskId;
    const res = await archiveTask(id);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    setOpenTaskId(task?.parent_id ?? null);
    invalidateAll(id);
    toast("Task archived", {
      description: "Kept for 30 days in the archive.",
      action: {
        label: "Undo",
        onClick: async () => {
          await restoreTask(id);
          invalidateAll(id);
        },
      },
    });
  }

  // A link can point at a deleted task, one we can't see, or (if edited by
  // hand) a task of another project, whose columns wouldn't match.
  const missing = !isLoading && (isError || !task || task.project_id !== projectId);

  const status = statuses.find((s) => s.id === task?.status_id);
  const statusColor = status?.color ?? "#94a3b8";
  const done = task?.status_id ? doneStatusIds(statuses).has(task.status_id) : false;
  // Checking it off, or reopening it.
  const nextStatus = done ? openStatusId(statuses) : completeStatusId(statuses);

  return (
    <Dialog open={open} onOpenChange={(v) => !v && setOpenTaskId(null)}>
      <DialogContent
        {...mentionSafeDialog}
        showCloseButton={false}
        aria-describedby={undefined}
        // Not the first button: focus the window itself.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).focus();
        }}
        className="flex h-dvh max-w-none flex-col gap-0 overflow-hidden rounded-none p-0 shadow-lg sm:h-[calc(100dvh-3rem)] sm:max-w-[min(80rem,calc(100vw-3rem))] sm:rounded-2xl"
      >
        {/* Always present so the dialog is labelled even while loading. */}
        <DialogTitle className="sr-only">Task details</DialogTitle>
        {open && missing ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <p className="font-medium">
              {isError ? "Couldn't load this task." : "This task doesn't exist or you don't have access."}
            </p>
            <Button variant="outline" size="sm" onClick={() => setOpenTaskId(null)}>
              Close
            </Button>
          </div>
        ) : isLoading || !task ? (
          <div className="flex h-full items-center justify-center">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <>
            <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b pl-5 pr-2">
              <nav
                aria-label="Where this task is"
                className="flex min-w-0 items-center gap-1 text-[13px] text-muted-foreground"
              >
                <span className="truncate">{projectName}</span>
                {parent && (
                  <>
                    <ChevronRight className="size-3.5 shrink-0" />
                    <button
                      type="button"
                      onClick={() => setOpenTaskId(parent.id)}
                      className="truncate rounded hover:text-foreground hover:underline"
                    >
                      {parent.title}
                    </button>
                    <ChevronRight className="size-3.5 shrink-0" />
                    <span className="shrink-0">Subtask</span>
                  </>
                )}
              </nav>
              <div className="flex shrink-0 items-center gap-0.5">
                <span className="mr-2 text-xs text-muted-foreground max-md:hidden">
                  Created {format(new Date(task.created_at), "MMM d, yyyy")}
                </span>
                <FollowButton taskId={task.id} orgId={orgId} userId={currentUserId} />
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8"
                  onClick={() => copyLink(task.id)}
                  title="Copy link"
                  aria-label="Copy link"
                >
                  <Link2 className="size-4" />
                </Button>
                {writable && <SaveTemplateButton taskId={task.id} title={task.title} />}
                {writable && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8"
                    onClick={onArchive}
                    title="Archive task"
                    aria-label="Archive task"
                  >
                    <Archive className="size-4" />
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8"
                  onClick={() => setOpenTaskId(null)}
                  title="Close"
                  aria-label="Close"
                >
                  <X className="size-4" />
                </Button>
              </div>
            </header>

            {/* Side by side on a wide screen, each scrolling on its own; one page otherwise. */}
            <div className="flex min-h-0 flex-1 flex-col max-lg:overflow-y-auto lg:flex-row">
              <div
                key={task.id}
                className="min-w-0 flex-1 space-y-8 bg-card px-5 py-6 sm:px-8 lg:overflow-y-auto"
              >
                <div className="space-y-4">
                  {/* Title (uncontrolled, keyed per task; saves on blur) */}
                  <textarea
                    aria-label="Task title"
                    rows={1}
                    maxLength={500}
                    defaultValue={task.title}
                    readOnly={!writable}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter") return;
                      e.preventDefault();
                      e.currentTarget.blur();
                    }}
                    onBlur={(e) => {
                      const v = e.target.value.replace(/\s+/g, " ").trim();
                      if (!v) e.target.value = task.title;
                      else if (v !== task.title) patch(task.id, { title: v });
                    }}
                    className="-mx-2 block field-sizing-content w-[calc(100%+1rem)] resize-none rounded-lg bg-transparent px-2 py-1 text-2xl font-semibold leading-tight tracking-[-0.025em] outline-none transition-colors [&:not(:read-only)]:hover:bg-muted [&:not(:read-only)]:focus:bg-muted"
                  />

                  <div className="grid gap-x-8 gap-y-0.5 md:grid-cols-2">
                    <PropertyRow icon={CircleDot} label="Status">
                      <div className="flex min-w-0 items-center gap-1.5 pl-2">
                        <Select
                          value={task.status_id ?? ""}
                          disabled={!writable}
                          onValueChange={(v) => v && patch(task.id, { status_id: v })}
                        >
                          <SelectTrigger
                            aria-label="Status"
                            size="sm"
                            className="min-w-0 border-transparent font-medium disabled:opacity-100"
                            style={{
                              backgroundColor: `color-mix(in oklch, ${statusColor} 18%, transparent)`,
                              color: `color-mix(in oklch, ${statusColor} 45%, var(--foreground))`,
                            }}
                          >
                            <SelectValue placeholder="No status" />
                          </SelectTrigger>
                          <SelectContent>
                            {statuses.map((s) => (
                              <SelectItem key={s.id} value={s.id}>
                                <span
                                  className="size-2.5 shrink-0 rounded-full"
                                  style={{ backgroundColor: s.color ?? "#94a3b8" }}
                                />
                                <span className="truncate">{s.name}</span>
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {writable && nextStatus && (
                          <button
                            type="button"
                            aria-pressed={done}
                            aria-label={done ? "Reopen task" : "Mark complete"}
                            title={done ? "Reopen task" : "Mark complete"}
                            onClick={() => patch(task.id, { status_id: nextStatus })}
                            className={cn(
                              "flex size-7 shrink-0 items-center justify-center rounded-lg border transition",
                              done
                                ? "border-success bg-success text-card"
                                : "text-muted-foreground hover:border-success hover:text-success",
                            )}
                          >
                            <Check className="size-4" />
                          </button>
                        )}
                      </div>
                    </PropertyRow>

                    <PropertyRow icon={Users} label="Assignees">
                      <div className="flex min-h-8 min-w-0 items-center pl-2">
                        <AssigneePicker
                          value={task.assignee_ids}
                          members={members}
                          disabled={!writable}
                          showNames
                          onToggle={(userId, attach) => toggleAssignee(task.id, userId, attach)}
                        />
                      </div>
                    </PropertyRow>

                    <PropertyRow icon={CalendarDays} label="Start date">
                      <DateField
                        aria-label="Start date"
                        value={task.start_date}
                        disabled={!writable}
                        onCommit={(day) => patch(task.id, { start_date: day })}
                        className={cn(plainControl, !task.start_date && "text-muted-foreground")}
                      />
                    </PropertyRow>

                    <PropertyRow icon={CalendarCheck} label="Due date">
                      <DateField
                        aria-label="Due date"
                        value={task.due_date}
                        disabled={!writable}
                        onCommit={(day) =>
                          patch(task.id, { due_date: day ? dayToTimestamp(day) : null })
                        }
                        className={cn(plainControl, !task.due_date && "text-muted-foreground")}
                      />
                    </PropertyRow>

                    <PropertyRow icon={Flag} label="Priority">
                      <Select
                        value={task.priority}
                        disabled={!writable}
                        onValueChange={(v) => patch(task.id, { priority: v as TaskPriority })}
                      >
                        <SelectTrigger className={plainControl} aria-label="Priority">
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
                    </PropertyRow>

                    <PropertyRow icon={Tag} label="Type">
                      <div className="flex min-h-8 items-center pl-2">
                        <LabelPicker
                          orgId={orgId}
                          selectedIds={task.label_ids}
                          disabled={!writable}
                          onToggle={(labelId, attach) => toggleLabel(task.id, labelId, attach)}
                        />
                      </div>
                    </PropertyRow>

                    <TimeTracking
                      taskId={task.id}
                      estimate={task.estimate_minutes ?? null}
                      canWrite={writable}
                      onEstimate={(minutes) => patch(task.id, { estimate_minutes: minutes })}
                    />
                    <SprintPicker
                      orgId={orgId}
                      value={task.sprint_id ?? null}
                      inherited={task.parent_id !== null}
                      disabled={!writable}
                      onChange={(sprint_id) => patch(task.id, { sprint_id })}
                    />
                    {!task.parent_id && (
                      <RepeatPicker
                        taskId={task.id}
                        orgId={orgId}
                        projectId={projectId}
                        canWrite={writable}
                      />
                    )}
                    {writable && <TaskRecords taskId={task.id} />}
                    {writable && <TaskChats taskId={task.id} />}
                  </div>
                </div>

                <RichTextEditor
                  label="Description"
                  value={task.description as JSONContent | null}
                  editable={writable}
                  placeholder="Add a description…"
                  onChange={(json) => saveDescription(task.id, json)}
                  orgId={orgId}
                  taskId={task.id}
                  className="min-h-20"
                />

                {fields.length > 0 && (
                  <Section title="Custom fields">
                    <div className="divide-y rounded-xl border px-3">
                      {fields.map((f) => (
                        <PropertyRow key={f.id} icon={SlidersHorizontal} label={f.name}>
                          <div className="py-1">
                            <FieldInput
                              field={f}
                              value={extras.get(task.id)?.fields[f.id]}
                              disabled={!writable}
                              onCommit={(value) => setField(task.id, f.id, value)}
                            />
                          </div>
                        </PropertyRow>
                      ))}
                    </div>
                  </Section>
                )}

                <SubtaskList parentId={task.id} statuses={statuses} canWrite={writable} />
                <Checklist
                  taskId={task.id}
                  orgId={orgId}
                  projectId={projectId}
                  canWrite={writable}
                />
                <Dependencies taskId={task.id} canWrite={writable} />
                <Section title="Files">
                  <AttachmentsList orgId={orgId} taskId={task.id} canWrite={writable} />
                </Section>
              </div>

              <aside
                aria-label="Activity"
                className="flex shrink-0 flex-col bg-background max-lg:border-t lg:min-h-0 lg:w-[23rem] lg:border-l xl:w-[26rem]"
              >
                <TaskActivity
                  key={task.id}
                  orgId={orgId}
                  taskId={task.id}
                  currentUserId={currentUserId}
                  canComment={writable}
                />
              </aside>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
