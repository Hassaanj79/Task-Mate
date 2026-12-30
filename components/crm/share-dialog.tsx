"use client";

import { useState } from "react";
import { toast } from "sonner";
import { PickMany } from "@/components/crm/conditions";
import { useCrm } from "@/components/crm/crm-context";
import { Pill } from "@/components/crm/parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { shareItem } from "@/lib/actions/crm-reports";
import type { CrmDashboard } from "@/lib/crm/types";

type Shared = Pick<CrmDashboard, "id" | "name" | "shared" | "people" | "can_edit" | "created_by">;

export function SharedPill({ item }: { item: Shared }) {
  const { me, people } = useCrm();
  const by = item.created_by === me ? null : (people.find((p) => p.id === item.created_by)?.name ?? "a former member");
  if (by) return <Pill tone="info">Shared by {by}</Pill>;
  if (item.shared === "team") return <Pill tone="good">Shared with everyone</Pill>;
  if (item.shared === "people") return <Pill tone="good">Shared with {item.people.length}</Pill>;
  return <Pill>Only you</Pill>;
}

export function ShareDialog({ kind, item, onClose }: { kind: "report" | "dashboard"; item: Shared; onClose: () => void }) {
  const { orgSlug, people } = useCrm();
  const [shared, setShared] = useState(item.shared);
  const [who, setWho] = useState(item.people);
  const [canEdit, setCanEdit] = useState(item.can_edit);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const result = await shareItem(orgSlug, kind, item.id, { shared, people: shared === "people" ? who : [], can_edit: shared !== "me" && canEdit });
    setBusy(false);
    if (result.error !== null) return setError(result.error);
    toast.success("Sharing saved");
    onClose();
  }
  const choice = (value: Shared["shared"], label: string, note: string) => (
    <label className="flex cursor-pointer gap-3 rounded-lg border p-3 has-checked:border-primary">
      <input type="radio" name="shared" className="mt-0.5 accent-primary" checked={shared === value} onChange={() => setShared(value)} />
      <span>
        <span className="block text-sm font-medium">{label}</span>
        <span className="text-xs text-muted-foreground">{note}</span>
      </span>
    </label>
  );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={save} className="grid min-w-0 gap-4">
          <DialogHeader>
            <DialogTitle>Share {item.name}</DialogTitle>
            <DialogDescription>
              {kind === "dashboard" ? "Whoever sees the dashboard also sees the reports on it." : "Only people who have the CRM can see it."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            {choice("me", "Only you", "Nobody else sees it.")}
            {choice("people", "Some people", "You choose who.")}
            {choice("team", "Everyone", "Everyone who has the CRM.")}
          </div>
          {shared === "people" && (
            <PickMany
              label="People" placeholder="Choose people" value={who} onChange={setWho}
              options={people.filter((p) => p.id !== item.created_by).map((p) => ({ value: p.id, label: p.name }))}
            />
          )}
          {shared !== "me" && (
            <div className="flex items-center justify-between gap-4">
              <Label htmlFor="share-edit">They can change it too</Label>
              <Switch id="share-edit" checked={canEdit} onCheckedChange={setCanEdit} />
            </div>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy}>Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
