"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { UserPlus } from "lucide-react";
import { toast } from "sonner";
import { useShell } from "@/components/app/shell-context";
import { useChat } from "@/components/chat/chat-context";
import { Face } from "@/components/chat/parts";
import { PeoplePicker } from "@/components/chat/people-picker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { callChat, chatKeys } from "@/lib/chat/api";
import type { ChatChannel, ChatFunctions } from "@/lib/chat/types";
import { canWrite } from "@/lib/rbac";

/** About a channel or direct message, and who is in it. */
export function ChannelDialog({
  channel,
  members,
  manages,
  tab,
  onClose,
}: {
  channel: ChatChannel;
  members: string[];
  manages: boolean;
  tab: "about" | "people";
  onClose: () => void;
}) {
  const { orgId, me, base, go, nameOf, titleOf } = useChat();
  const { role } = useShell();
  const qc = useQueryClient();
  const dm = channel.kind === "dm";
  const isIn = members.includes(me);
  const [name, setName] = useState(channel.name);
  const [topic, setTopic] = useState(channel.topic);
  const [hidden, setHidden] = useState(channel.is_private);
  const [adding, setAdding] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);

  async function act<K extends keyof ChatFunctions>(fn: K, args: ChatFunctions[K]["Args"], done?: string) {
    setBusy(true);
    const { error } = await callChat(fn, args);
    if (error) toast.error(error);
    else if (done) toast.success(done);
    await Promise.all(
      [chatKeys.mine(orgId), chatKeys.browse(orgId), chatKeys.channel(channel.id), chatKeys.members(channel.id)].map((queryKey) =>
        qc.invalidateQueries({ queryKey }),
      ),
    );
    setBusy(false);
    return !error;
  }
  async function leave() {
    if (!(await act("remove_chat_member", { p_channel: channel.id, p_user: me }))) return;
    onClose();
    go(base, true);
  }
  const changed = name.trim() !== channel.name || topic.trim() !== channel.topic || hidden !== channel.is_private;

  const list = (
    <>
      {!dm && isIn && !channel.archived_at && canWrite(role) &&
        (adding ? (
          <AddPeople
            members={members}
            value={adding}
            onChange={setAdding}
            busy={busy}
            onCancel={() => setAdding(null)}
            onAdd={async () => {
              if (await act("add_chat_members", { p_channel: channel.id, p_users: adding })) setAdding(null);
            }}
          />
        ) : (
          <Button variant="outline" size="sm" className="mb-2" onClick={() => setAdding([])}>
            <UserPlus /> Add people
          </Button>
        ))}
      <ul className="max-h-72 overflow-y-auto">
        {[...members].sort((a, b) => nameOf(a).localeCompare(nameOf(b))).map((id) => (
          <li key={id} className="flex items-center gap-2.5 py-1.5 text-[13px]">
            <Face id={id} className="size-7 text-[11px]" />
            <span className="truncate font-medium">{nameOf(id)}</span>
            {id === me && <span className="text-xs text-muted-foreground">You</span>}
            {!dm && manages && id !== me && (
              <Button variant="ghost" size="xs" className="ml-auto text-muted-foreground" disabled={busy} onClick={() => act("remove_chat_member", { p_channel: channel.id, p_user: id })}>
                Remove
              </Button>
            )}
          </li>
        ))}
      </ul>
    </>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="truncate pr-8">
            {dm ? titleOf({ ...channel, people: members }) : `#${channel.name}`}
          </DialogTitle>
          <DialogDescription>
            {dm
              ? "Only the people below can read this."
              : channel.is_private
                ? "A private channel. Only the people in it can find and read it."
                : "A public channel. Everyone in the workspace but guests can read and join it."}
          </DialogDescription>
        </DialogHeader>
        {dm ? (
          list
        ) : (
          <Tabs defaultValue={tab}>
            <TabsList className="mb-2">
              <TabsTrigger value="about">About</TabsTrigger>
              <TabsTrigger value="people">People ({members.length})</TabsTrigger>
            </TabsList>
            <TabsContent value="people">{list}</TabsContent>
            <TabsContent value="about">
              <form
                className="space-y-4"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (await act("update_chat_channel", { p_channel: channel.id, p_name: name, p_topic: topic, p_private: hidden }, "Saved")) onClose();
                }}
              >
                <div className="space-y-1.5">
                  <Label htmlFor="about-name">Name</Label>
                  <Input id="about-name" required maxLength={80} disabled={!manages} value={name} onChange={(e) => setName(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="about-topic">What it&apos;s about</Label>
                  <Input id="about-topic" maxLength={250} disabled={!manages} value={topic} onChange={(e) => setTopic(e.target.value)} />
                </div>
                {manages && !channel.is_private && (
                  <Label className="flex items-start justify-between gap-4 rounded-lg border p-3 font-normal">
                    <span className="space-y-1">
                      <span className="block text-sm font-medium">Make it private</span>
                      <span className="block text-xs leading-relaxed text-muted-foreground">Only the people in it keep access. This can&apos;t be undone.</span>
                    </span>
                    <Switch checked={hidden} onCheckedChange={setHidden} />
                  </Label>
                )}
                {!manages && <p className="text-xs text-muted-foreground">Whoever made the channel and the workspace&apos;s admins in it can change this.</p>}
                <div className="flex flex-wrap gap-2 border-t pt-4">
                  {isIn && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={leave}>Leave channel</Button>}
                  {manages && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={async () => {
                        const archive = !channel.archived_at;
                        if (await act("archive_chat_channel", { p_channel: channel.id, p_archive: archive }, archive ? "Channel archived" : "Channel restored")) onClose();
                      }}
                    >
                      {channel.archived_at ? "Restore channel" : "Archive channel"}
                    </Button>
                  )}
                  {manages && <Button type="submit" size="sm" className="ml-auto" disabled={busy || !changed || !name.trim()}>Save</Button>}
                </div>
              </form>
            </TabsContent>
          </Tabs>
        )}
      </DialogContent>
    </Dialog>
  );
}

function AddPeople({ members, value, onChange, busy, onAdd, onCancel }: { members: string[]; value: string[]; onChange: (ids: string[]) => void; busy: boolean; onAdd: () => void; onCancel: () => void }) {
  const { people } = useChat();
  return (
    <div className="mb-3 space-y-2 border-b pb-3">
      <PeoplePicker autoFocus among={people.filter((p) => !members.includes(p.id))} value={value} onChange={onChange} />
      <p className="text-xs text-muted-foreground">They can read everything said here before, too.</p>
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button size="sm" disabled={busy || value.length === 0} onClick={onAdd}>Add</Button>
      </div>
    </div>
  );
}
