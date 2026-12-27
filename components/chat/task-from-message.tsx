"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useShell } from "@/components/app/shell-context";
import { useChat } from "@/components/chat/chat-context";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { createTask } from "@/lib/actions/tasks";
import { sendMessage } from "@/lib/chat/outbox";
import { decode } from "@/lib/chat/text";
import type { Message } from "@/lib/chat/types";
import { taskHref } from "@/lib/links";
import { fetchStatuses, qk } from "@/lib/queries";
import { canWrite } from "@/lib/rbac";
import { openStatusId } from "@/lib/status";

const LAST_PROJECT = "chat-task-project";
const NOBODY = "nobody";

/** Makes a task out of a message, and says so in its thread. */
export function TaskFromMessage({ message: m, canReply, onClose }: { message: Message; canReply: boolean; onClose: () => void }) {
  const { channels, nameOf, base } = useChat();
  const qc = useQueryClient();
  return (
    <NewTask
      text={decode(m.body, nameOf)}
      source={`From ${nameOf(m.author_id)} in chat: ${window.location.origin}${base}/${m.channel_id}?${m.thread_id ? `thread=${m.thread_id}&` : ""}m=${m.id}`}
      about="The message and a link to it go in the description."
      projectId={channels.find((c) => c.id === m.channel_id)?.project_id}
      tell={
        canReply
          ? {
              label: "Reply with a link to the task",
              send: (link) =>
                sendMessage(qc, {
                  channelId: m.channel_id,
                  threadId: m.thread_id ?? m.id,
                  body: `Made a task of this: ${link}`,
                  mentions: [],
                  all: false,
                  files: [],
                }),
            }
          : null
      }
      onClose={onClose}
    />
  );
}

/** A task that comes from something someone wrote. */
export function NewTask({ text, source, about, projectId: wanted, tell: teller, onClose }: {
  text: string;
  /** The last line of its description: where it came from. */
  source: string;
  about: string;
  projectId?: string | null;
  /** Says there that the task was made. */
  tell: { label: string; send: (link: string) => void } | null;
  onClose: () => void;
}) {
  const { projects, activeSlug } = useShell();
  const { people, nameOf, orgId } = useChat();
  const qc = useQueryClient();
  const [title, setTitle] = useState(() => text.split("\n").find((l) => l.trim())?.trim().slice(0, 200) ?? "");
  const [projectId, setProject] = useState(() => {
    const has = (id: string | null | undefined) => (projects.some((p) => p.id === id) ? id! : null);
    return has(wanted) ?? has(localStorage.getItem(LAST_PROJECT)) ?? projects[0]?.id ?? "";
  });
  const [assignee, setAssignee] = useState(NOBODY);
  const [due, setDue] = useState("");
  const [tell, setTell] = useState(!!teller);
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    // A dialog's events also reach what's around it in React.
    e.stopPropagation();
    if (saving || !title.trim() || !projectId) return;
    setSaving(true);
    try {
      const statuses = await qc.fetchQuery({ queryKey: qk.statuses(projectId), queryFn: () => fetchStatuses(projectId) });
      const line = (t: string) => ({ type: "paragraph", ...(t && { content: [{ type: "text", text: t }] }) });
      const res = await createTask({
        orgId,
        projectId,
        statusId: openStatusId(statuses) ?? statuses[0]?.id ?? null,
        title,
        preset: {
          ...(assignee !== NOBODY && { assignee_ids: [assignee] }),
          ...(due && { due_date: due }),
          description: {
            type: "doc",
            content: [...(text ? text.split("\n").map(line) : []), line(source)],
          },
        },
      });
      if (res.error !== null) return void toast.error(res.error);
      localStorage.setItem(LAST_PROJECT, projectId);
      void qc.invalidateQueries({ queryKey: qk.tasks(projectId) });
      const href = taskHref(activeSlug, projectId, res.id);
      if (tell) teller?.send(`${window.location.origin}${href}`);
      toast.success("Task created", { action: { label: "Open", onClick: () => window.location.assign(href) } });
      onClose();
    } catch {
      toast.error("Couldn't reach the server. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Create a task</DialogTitle>
          <DialogDescription>{about}</DialogDescription>
        </DialogHeader>
        {projects.length === 0 ? (
          <p className="text-sm">Make a project first, for the task to go in.</p>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="chat-task-title">Title</Label>
              <Input id="chat-task-title" autoFocus required maxLength={500} value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="chat-task-project">Project</Label>
              <Select value={projectId} onValueChange={setProject}>
                <SelectTrigger id="chat-task-project" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {projects.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="chat-task-person">Assignee</Label>
                <Select value={assignee} onValueChange={setAssignee}>
                  <SelectTrigger id="chat-task-person" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NOBODY}>Unassigned</SelectItem>
                    {people.filter((p) => canWrite(p.role)).map((p) => <SelectItem key={p.id} value={p.id}>{nameOf(p.id)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="chat-task-due">Due date</Label>
                <Input id="chat-task-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
              </div>
            </div>
            {teller && (
              <Label className="flex items-center gap-2 text-[13px] font-normal">
                <Checkbox checked={tell} onCheckedChange={(v) => setTell(v === true)} />
                {teller.label}
              </Label>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
              <Button type="submit" disabled={saving || !title.trim()}>Create task</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
