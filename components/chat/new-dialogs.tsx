"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useShell } from "@/components/app/shell-context";
import { useChat } from "@/components/chat/chat-context";
import { PeoplePicker } from "@/components/chat/people-picker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { callChat, chatKeys } from "@/lib/chat/api";

const NONE = "none";

export function NewChannel({ project, onClose }: { project?: { id: string; name: string }; onClose: () => void }) {
  const { orgId, me, people, base, go } = useChat();
  const { projects } = useShell();
  const qc = useQueryClient();
  const [name, setName] = useState(project?.name ?? "");
  const [topic, setTopic] = useState("");
  const [hidden, setHidden] = useState(false);
  const [projectId, setProject] = useState(project?.id ?? NONE);
  const [members, setMembers] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (saving) return;
    setSaving(true);
    const res = await callChat("create_chat_channel", {
      p_org: orgId,
      p_name: name,
      p_topic: topic,
      p_private: hidden,
      p_project: projectId === NONE ? null : projectId,
      p_members: members,
    });
    setSaving(false);
    if (res.error !== null) return void toast.error(res.error);
    await qc.invalidateQueries({ queryKey: chatKeys.mine(orgId) });
    onClose();
    go(`${base}/${res.data}`);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New channel</DialogTitle>
          <DialogDescription>A place to talk about one subject, team or project.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="channel-name">Name</Label>
            <Input id="channel-name" autoFocus required maxLength={80} placeholder="marketing" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="channel-topic">What is it about? (optional)</Label>
            <Input id="channel-topic" maxLength={250} value={topic} onChange={(e) => setTopic(e.target.value)} />
          </div>
          {projects.length > 0 && (
            <div className="space-y-1.5">
              <Label htmlFor="channel-project">Project (optional)</Label>
              <Select value={projectId} onValueChange={setProject}>
                <SelectTrigger id="channel-project" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>No project</SelectItem>
                  {projects.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          <Label className="flex items-start justify-between gap-4 rounded-lg border p-3 font-normal">
            <span className="space-y-1">
              <span className="block text-sm font-medium">Private</span>
              <span className="block text-xs leading-relaxed text-muted-foreground">
                Only the people in it can find and read it, not even workspace admins. It can&apos;t be made public later.
              </span>
            </span>
            <Switch checked={hidden} onCheckedChange={setHidden} />
          </Label>
          <div className="space-y-1.5">
            <p className="text-sm font-medium">Add people{hidden ? "" : " (others can join by themselves)"}</p>
            <PeoplePicker among={people.filter((p) => p.id !== me)} value={members} onChange={setMembers} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={saving || !name.trim()}>Create channel</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function NewDirectMessage({ onClose }: { onClose: () => void }) {
  const { orgId, people, base, go } = useChat();
  const qc = useQueryClient();
  const [ids, setIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  async function start() {
    if (saving || ids.length === 0) return;
    setSaving(true);
    const res = await callChat("open_chat_dm", { p_org: orgId, p_users: ids });
    setSaving(false);
    if (res.error !== null) return void toast.error(res.error);
    await qc.invalidateQueries({ queryKey: chatKeys.mine(orgId) });
    onClose();
    go(`${base}/${res.data}`);
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New direct message</DialogTitle>
          <DialogDescription>Pick one or more people. Only they can read it.</DialogDescription>
        </DialogHeader>
        <PeoplePicker autoFocus among={people} value={ids} onChange={setIds} onEnter={start} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={start} disabled={saving || ids.length === 0}>Start</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
