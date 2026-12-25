"use client";

import { Fragment, useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type JSONContent } from "@tiptap/react";
import { Loader2, X, Archive, ChevronRight, Link2 } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Separator } from "@/components/ui/separator";
import { RichTextEditor } from "@/components/task/rich-text-editor";
import { LabelPicker } from "@/components/task/label-picker";
import { CommentThread } from "@/components/task/comment-thread";
import { AttachmentsList } from "@/components/task/attachments-list";
import { ActivityFeed } from "@/components/task/activity-feed";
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
  archiveTask,
  restoreTask,
} from "@/lib/actions/tasks";
import { setFieldValue } from "@/lib/actions/power";
import { PRIORITIES } from "@/lib/constants";
import { canWrite } from "@/lib/rbac";
import { dayToTimestamp } from "@/lib/dates";
import { taskHref } from "@/lib/links";
import { toast } from "sonner";
import type { FieldValue, TaskPriority } from "@/lib/database.types";

export function TaskPanel() {
  const {
    orgId,
    orgSlug,
    projectId,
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

  return (
    <Sheet open={open} onOpenChange={(v) => !v && setOpenTaskId(null)}>
      <SheetContent
        side="right"
        showCloseButton={false}
        className="w-full gap-0 overflow-y-auto p-0 max-sm:data-[side=right]:w-full sm:w-[52vw] sm:min-w-[560px] sm:max-w-none"
      >
        {/* Always present so the dialog is labelled even while loading. */}
        <SheetTitle className="sr-only">Task details</SheetTitle>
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
            <SheetHeader className="border-b">
              <div className="flex items-center justify-between gap-2">
                <Select
                  value={task.status_id ?? undefined}
                  disabled={!writable}
                  onValueChange={(v) => patch(task.id, { status_id: v })}
                >
                  <SelectTrigger className="h-8 w-auto gap-2 border-none shadow-none">
                    <SelectValue placeholder="No status" />
                  </SelectTrigger>
                  <SelectContent>
                    {statuses.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        <span className="flex items-center gap-2">
                          <span
                            className="size-2.5 rounded-full"
                            style={{ backgroundColor: s.color ?? "#94a3b8" }}
                          />
                          {s.name}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <div className="flex items-center gap-1">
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
                    aria-label="Close"
                  >
                    <X className="size-4" />
                  </Button>
                </div>
              </div>
            </SheetHeader>

            <div className="space-y-6 p-6">
              <div>
              {parent && (
                <button
                  type="button"
                  onClick={() => setOpenTaskId(parent.id)}
                  className="mb-2 flex max-w-full items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                >
                  <span className="truncate">{parent.title}</span>
                  <ChevronRight className="size-3.5 shrink-0" />
                  Subtask
                </button>
              )}
              {/* Title (uncontrolled, keyed per task; saves on blur) */}
              <Input
                key={task.id}
                defaultValue={task.title}
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  if (v && v !== task.title) patch(task.id, { title: v });
                }}
                disabled={!writable}
                className="h-auto border-none px-0 text-lg font-semibold shadow-none focus-visible:ring-0 disabled:opacity-100"
              />
              </div>

              {/* Properties */}
              <div className="grid grid-cols-[100px_minmax(0,1fr)] items-center gap-y-3 text-sm">
                <span className="text-muted-foreground">Assignees</span>
                <AssigneePicker
                  value={task.assignee_ids}
                  members={members}
                  disabled={!writable}
                  showNames
                  onToggle={(userId, attach) => toggleAssignee(task.id, userId, attach)}
                />

                <span className="text-muted-foreground">Priority</span>
                <Select
                  value={task.priority}
                  disabled={!writable}
                  onValueChange={(v) => patch(task.id, { priority: v as TaskPriority })}
                >
                  <SelectTrigger className="h-8 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PRIORITIES.map((p) => (
                      <SelectItem key={p.value} value={p.value}>
                        <span className="flex items-center gap-2">
                          <PriorityFlag priority={p.value} showLabel />
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <span className="text-muted-foreground">Start date</span>
                <DateField
                  key={`start-${task.id}`}
                  aria-label="Start date"
                  value={task.start_date}
                  disabled={!writable}
                  onCommit={(day) => patch(task.id, { start_date: day })}
                  className="h-8 w-full"
                />

                <span className="text-muted-foreground">Due date</span>
                <DateField
                  key={`due-${task.id}`}
                  aria-label="Due date"
                  value={task.due_date}
                  disabled={!writable}
                  onCommit={(day) =>
                    patch(task.id, { due_date: day ? dayToTimestamp(day) : null })
                  }
                  className="h-8 w-full"
                />

                <span className="text-muted-foreground">Type</span>
                <LabelPicker
                  orgId={orgId}
                  taskId={task.id}
                  selectedIds={task.label_ids}
                  disabled={!writable}
                  onChange={() => invalidateAll(task.id)}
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
                    key={`repeat-${task.id}`}
                    taskId={task.id}
                    orgId={orgId}
                    projectId={projectId}
                    canWrite={writable}
                  />
                )}
                <TimeTracking
                  key={`time-${task.id}`}
                  taskId={task.id}
                  estimate={task.estimate_minutes ?? null}
                  canWrite={writable}
                  onEstimate={(minutes) => patch(task.id, { estimate_minutes: minutes })}
                />
                {fields.map((f) => (
                  <Fragment key={`${f.id}-${task.id}`}>
                    <span className="truncate text-muted-foreground" title={f.name}>
                      {f.name}
                    </span>
                    <div className="min-w-0">
                      <FieldInput
                        field={f}
                        value={extras.get(task.id)?.fields[f.id]}
                        disabled={!writable}
                        onCommit={(value) => setField(task.id, f.id, value)}
                      />
                    </div>
                  </Fragment>
                ))}
              </div>

              <Separator />

              {/* Description */}
              <div>
                <h3 className="mb-2 text-sm font-medium">Description</h3>
                <RichTextEditor
                  key={task.id}
                  value={task.description as JSONContent | null}
                  editable={writable}
                  placeholder="Add a description…"
                  onChange={(json) => saveDescription(task.id, json)}
                  orgId={orgId}
                  taskId={task.id}
                />
              </div>

              <Separator />

              {/* Subtasks */}
              <div>
                <h3 className="mb-2 text-sm font-medium">Subtasks</h3>
                <SubtaskList
                  key={task.id}
                  parentId={task.id}
                  statuses={statuses}
                  canWrite={writable}
                />
              </div>

              <Separator />

              <Checklist
                key={`checklist-${task.id}`}
                taskId={task.id}
                orgId={orgId}
                projectId={projectId}
                canWrite={writable}
              />
              <Dependencies key={`links-${task.id}`} taskId={task.id} canWrite={writable} />

              {/* Comments / Attachments / Activity */}
              <Tabs defaultValue="comments">
                <TabsList>
                  <TabsTrigger value="comments">Comments</TabsTrigger>
                  <TabsTrigger value="attachments">Files</TabsTrigger>
                  <TabsTrigger value="activity">Activity</TabsTrigger>
                </TabsList>
                <TabsContent value="comments" className="pt-4">
                  <CommentThread
                    key={task.id}
                    orgId={orgId}
                    taskId={task.id}
                    currentUserId={currentUserId}
                    canComment={writable}
                  />
                </TabsContent>
                <TabsContent value="attachments" className="pt-4">
                  <AttachmentsList
                    orgId={orgId}
                    taskId={task.id}
                    canWrite={writable}
                  />
                </TabsContent>
                <TabsContent value="activity" className="pt-4">
                  <ActivityFeed taskId={task.id} />
                </TabsContent>
              </Tabs>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
