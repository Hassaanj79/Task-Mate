"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useChat } from "@/components/chat/chat-context";
import { ConfirmDelete } from "@/components/crm/confirm";
import { selectClass } from "@/components/crm/parts";
import { Box, useTeam } from "@/components/support/parts";
import { useSupport } from "@/components/support/support-context";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { createClient } from "@/lib/supabase/client";
import { supportKeys } from "@/lib/support/api";
import type { Prompt, Site } from "@/lib/support/types";

/** Messages that open by themselves on some of the pages. */
export function Prompts({ site }: { site: Site }) {
  const { orgId } = useSupport();
  const qc = useQueryClient();
  const key = [...supportKeys.sites(orgId), "prompts", site.id];
  const prompts = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error } = await createClient().from("support_prompts").select("*").eq("site_id", site.id).order("created_at");
      if (error) throw error;
      return data;
    },
  });
  const [form, setForm] = useState<Prompt | "new" | null>(null);
  const [deleting, setDeleting] = useState<Prompt | null>(null);
  const reload = () => void qc.invalidateQueries({ queryKey: key });
  async function act(work: PromiseLike<{ error: unknown }>) {
    const { error } = await work;
    if (error) toast.error("That didn't work. Try again.");
    reload();
  }
  return (
    <Box title="Messages that open by themselves" text="A short message next to the button, such as an offer to help on the pricing page. Each person sees one at most once, and people who already wrote don't get them.">
      {prompts.isError && <p className="text-[13px] text-muted-foreground">They couldn&apos;t be loaded. <button type="button" className="font-medium underline" onClick={() => void prompts.refetch()}>Try again</button></p>}
      {!!prompts.data?.length && (
        <ul className="divide-y rounded-lg border">
          {prompts.data.map((p) => (
            <li key={p.id} className="flex items-center gap-2 py-2.5 pr-2 pl-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] font-medium">{p.body}</p>
                <p className="truncate text-xs text-muted-foreground">{p.page ? `Pages with ${p.page}` : "Every page"} · after {p.seconds} s · {p.answers} {p.answers === 1 ? "answer" : "answers"}</p>
              </div>
              <Switch aria-label={`${p.body} is on`} checked={p.enabled} onCheckedChange={(enabled) => void act(createClient().from("support_prompts").update({ enabled }).eq("id", p.id))} />
              <Button type="button" variant="ghost" size="icon-sm" aria-label="Change" title="Change" onClick={() => setForm(p)}><Pencil /></Button>
              <Button type="button" variant="ghost" size="icon-sm" aria-label="Delete" title="Delete" onClick={() => setDeleting(p)}><Trash2 /></Button>
            </li>
          ))}
        </ul>
      )}
      <Button type="button" variant="outline" size="sm" onClick={() => setForm("new")}><Plus /> Add a message</Button>
      {form && <Form site={site} prompt={form === "new" ? null : form} onClose={() => setForm(null)} onSaved={reload} />}
      {deleting && <ConfirmDelete title="Delete this message?" text="Conversations that began with it stay." onClose={() => setDeleting(null)} onConfirm={() => void act(createClient().from("support_prompts").delete().eq("id", deleting.id))} />}
    </Box>
  );
}

function Form({ site, prompt, onClose, onSaved }: { site: Site; prompt: Prompt | null; onClose: () => void; onSaved: () => void }) {
  const { orgId } = useSupport();
  const { nameOf } = useChat();
  const team = useTeam();
  const [body, setBody] = useState(prompt?.body ?? "");
  const [page, setPage] = useState(prompt?.page ?? "");
  const [seconds, setSeconds] = useState(String(prompt?.seconds ?? 10));
  const [sender, setSender] = useState(prompt?.sender_id ?? "");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const row = { body: body.trim(), page: page.trim(), seconds: Number(seconds), sender_id: sender || null };
    const table = createClient().from("support_prompts");
    const { error } = await (prompt ? table.update(row).eq("id", prompt.id) : table.insert({ org_id: orgId, site_id: site.id, ...row }));
    setBusy(false);
    if (error) return void toast.error("The message couldn't be saved. Try again.");
    onSaved();
    onClose();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>{prompt ? "Change the message" : "Add a message"}</DialogTitle><DialogDescription>Whoever answers it starts a conversation with it.</DialogDescription></DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5"><Label htmlFor="p-body">Message</Label><Textarea id="p-body" autoFocus required rows={3} maxLength={500} placeholder="Not sure which plan fits? Tell us what you need." value={body} onChange={(e) => setBody(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="p-page">Only on pages with this in the address</Label><Input id="p-page" maxLength={200} placeholder="/pricing" value={page} onChange={(e) => setPage(e.target.value)} /><p className="text-xs text-muted-foreground">Empty: on every page.</p></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label htmlFor="p-seconds">After (seconds)</Label><Input id="p-seconds" type="number" required min={0} max={600} step={1} value={seconds} onChange={(e) => setSeconds(e.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="p-sender">From</Label>
              <select id="p-sender" className={selectClass} value={sender} onChange={(e) => setSender(e.target.value)}><option value="">{site.name}</option>{team.map((p) => <option key={p.id} value={p.id}>{nameOf(p.id)}</option>)}</select>
            </div>
          </div>
          <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !body.trim()}>Save</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
