"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ago } from "@/components/support/parts";
import { useSupport } from "@/components/support/support-context";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { canMerge, supportKeys, type OpenConversation } from "@/lib/support/api";

/** False before migration 0057. */
export function useCanMerge() {
  const { orgId } = useSupport();
  return useQuery({ queryKey: supportKeys.merge(orgId), queryFn: canMerge, staleTime: 60_000 }).data === true;
}

const STATE = { open: "Open", snoozed: "Snoozed", closed: "Closed" };

/** Which of someone's other chats go into the open one. Render it only while it's open. */
export function MergeChats({ open: { conversation: c, chats }, name, now, onMerge, onClose }: {
  open: OpenConversation;
  name: string;
  now: number;
  onMerge: (ids: string[]) => Promise<boolean>;
  onClose: () => void;
}) {
  const others = chats.filter((o) => o.id !== c.id);
  const mine = others.filter((o) => o.visitor_id === c.visitor_id);
  const apart = others.length - mine.length;
  const [picked, setPicked] = useState(() => mine.filter((o) => o.status !== "closed").map((o) => o.id));
  const [busy, setBusy] = useState(false);
  // One may be gone by now.
  const ids = picked.filter((id) => mine.some((o) => o.id === id));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Merge chats</DialogTitle>
          <DialogDescription>
            The chats you choose become part of this one, with all messages, notes, files, tags and tasks in the order of time. {name} sees one chat from then on. This can&apos;t be undone.
          </DialogDescription>
        </DialogHeader>
        {mine.length > 0 && (
          <ul className="-mx-2 max-h-72 overflow-y-auto">
            {mine.map((o) => (
              <li key={o.id}>
                <Label className="flex items-start gap-2.5 rounded-md px-2 py-2 font-normal hover:bg-muted">
                  <Checkbox className="mt-0.5" checked={ids.includes(o.id)} onCheckedChange={(v) => setPicked(v === true ? [...ids, o.id] : ids.filter((x) => x !== o.id))} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px]">{o.last_from !== "visitor" && "Team: "}{o.last_text || "No messages yet"}</span>
                    <span className="mt-1 block text-xs text-muted-foreground">{STATE[o.status]} · {ago(o.last_message_at, now)}</span>
                  </span>
                </Label>
              </li>
            ))}
          </ul>
        )}
        {apart > 0 && (
          <p className="text-[13px] text-pretty text-muted-foreground">
            {mine.length > 0 ? `${apart} more can't be merged` : "These chats can't be merged"}: written from another browser without signing in on the website. Anyone can type an email address, so merging could show one person&apos;s messages to another.
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>{mine.length > 0 ? "Cancel" : "Close"}</Button>
          {mine.length > 0 && (
            <Button
              type="button" disabled={busy || ids.length === 0}
              onClick={async () => {
                setBusy(true);
                const ok = await onMerge(ids);
                setBusy(false);
                if (ok) onClose();
              }}
            >
              {ids.length > 1 ? `Merge ${ids.length} chats` : "Merge"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
