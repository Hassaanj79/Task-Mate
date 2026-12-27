"use client";

import { useState, useTransition } from "react";
import { Target } from "lucide-react";
import { toast } from "sonner";
import { useCrm } from "@/components/crm/crm-context";
import { HeadRow, Scroller } from "@/components/reports/parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { setAway } from "@/lib/actions/crm-automation";
import { setTarget } from "@/lib/actions/crm-reports";
import { TARGET, TARGET_METRICS, type TargetMetric } from "@/lib/crm/query";
import type { CrmTarget } from "@/lib/crm/types";

/** While someone is away, routing gives them nothing new. */
export function AwaySwitch({ away }: { away: boolean }) {
  const { orgSlug } = useCrm();
  const [busy, start] = useTransition();
  return (
    <div className="flex items-center gap-2" title="While you're away, you don't get new leads from routing">
      <Switch
        id="away" checked={away} disabled={busy}
        onCheckedChange={(on) =>
          start(async () => {
            const { error } = await setAway(orgSlug, on);
            if (error) toast.error(error);
            else toast.success(on ? "You won't get new leads until you're back" : "You get new leads again");
          })
        }
      />
      <Label htmlFor="away" className="text-[13px]">I&apos;m away</Label>
    </div>
  );
}

export function TargetsButton({ targets }: { targets: CrmTarget[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}><Target /> Targets</Button>
      {open && <Targets targets={targets} onClose={() => setOpen(false)} />}
    </>
  );
}

const cell = (user: string | null, metric: TargetMetric) => `${user ?? ""}:${metric}`;
function Targets({ targets, onClose }: { targets: CrmTarget[]; onClose: () => void }) {
  const { orgSlug, people } = useCrm();
  const [before] = useState(() => Object.fromEntries(targets.map((t) => [cell(t.user_id, t.metric), String(Number(t.amount))])));
  const [now, setNow] = useState<Record<string, string>>(before);
  const [busy, setBusy] = useState(false);
  const rows = [{ id: null as string | null, name: "Whole team" }, ...people];
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    for (const { id } of rows)
      for (const metric of TARGET_METRICS) {
        const key = cell(id, metric);
        if ((now[key] ?? "") === (before[key] ?? "")) continue;
        const { error } = await setTarget(orgSlug, { user_id: id, metric, amount: Number(now[key] || 0) });
        if (error) {
          setBusy(false);
          return void toast.error(error);
        }
      }
    toast.success("Targets saved");
    onClose();
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Targets per month</DialogTitle>
          <DialogDescription>Leave a box empty for no target. Quarters and years count one for every month.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="flex min-h-0 min-w-0 flex-col gap-4">
          <div className="min-h-0 overflow-y-auto">
            <Scroller>
              <thead><HeadRow cells={["", ...TARGET_METRICS.map((m) => TARGET[m])]} text={7} /></thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.id ?? ""} className="border-t">
                    <th scope="row" className="sticky left-0 max-w-36 truncate bg-background py-2 pr-3 text-left font-medium">{p.name}</th>
                    {TARGET_METRICS.map((m) => (
                      <td key={m} className="p-1">
                        <Input
                          type="number" min={0} step={m === "won_amount" ? "0.01" : 1} inputMode="decimal" className="min-w-20 px-2"
                          aria-label={`${TARGET[m]}, ${p.name}`} value={now[cell(p.id, m)] ?? ""}
                          onChange={(e) => setNow({ ...now, [cell(p.id, m)]: e.target.value })}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </Scroller>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save targets"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
