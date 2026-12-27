"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, LayoutGrid, MoreHorizontal, Pencil, Plus, Share2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Arrange, PickList } from "@/components/crm/arrange";
import { ConfirmDelete } from "@/components/crm/confirm";
import { useCrm } from "@/components/crm/crm-context";
import { ReportView } from "@/components/crm/report-view";
import { SharedPill, ShareDialog } from "@/components/crm/share-dialog";
import { Toolbar } from "@/components/crm/toolbar";
import { shortDay } from "@/components/reports/format";
import { Notice } from "@/components/reports/parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { addToDashboard, deleteItem, renameDashboard, saveReport, setItems } from "@/lib/actions/crm-reports";
import { SPAN } from "@/lib/crm/home-blocks";
import { describe, queryFields, RANGE, READY, type Range } from "@/lib/crm/query";
import type { ReportResult, rightsOn } from "@/lib/crm/reports";
import type { CrmDashboard, CrmReport } from "@/lib/crm/types";
import { cn } from "@/lib/utils";

export type Shown = { report: CrmReport; width: number; result: ReportResult | null; error: string | null };
export function DashboardPage({ dashboard, items, rights, others, over }: {
  dashboard: CrmDashboard;
  items: Shown[];
  rights: ReturnType<typeof rightsOn>;
  /** Reports that could be added. */
  others: CrmReport[];
  over: { range?: Range; owner?: string };
}) {
  const { orgSlug, me, people, fields } = useCrm();
  const [open, setOpen] = useState<"add" | "share" | "rename" | "delete" | null>(null);
  const [draft, setDraft] = useState<Shown[] | null>(null);
  const [busy, setBusy] = useState(false);
  const list = draft ?? items;
  const close = () => setOpen(null);

  async function saveOrder() {
    setBusy(true);
    const { error } = await setItems(orgSlug, dashboard.id, list.map((i) => ({ report_id: i.report.id, width: i.width })));
    setBusy(false);
    if (error) return void toast.error(error);
    setDraft(null);
  }
  const move = (i: number, by: number) => {
    const next = [...list];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    setDraft(next);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Toolbar
        filters={[
          { key: "owner", label: "Person", options: [{ value: "me", label: "Me" }, ...people.filter((p) => p.id !== me).map((p) => ({ value: p.id, label: p.name }))] },
          { key: "range", label: "Period", any: "As each report is set", options: Object.entries(RANGE).map(([value, label]) => ({ value, label })) },
        ]}
      />
      <div className="min-h-0 flex-1 overflow-y-auto p-3 md:p-5">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1 basis-60">
            <Link href={`/${orgSlug}/crm/dashboards`} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
              <ArrowLeft className="size-3.5" /> Dashboards
            </Link>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h1 className="min-w-0 truncate text-lg font-semibold">{dashboard.name}</h1>
              <SharedPill item={dashboard} />
            </div>
          </div>
          {draft ? (
            <>
              <Button variant="outline" size="sm" onClick={() => setDraft(null)}>Cancel</Button>
              <Button size="sm" disabled={busy} onClick={saveOrder}>Save layout</Button>
            </>
          ) : (
            <>
              {rights.manage && <Button variant="outline" size="sm" onClick={() => setOpen("share")}><Share2 /> Share</Button>}
              {rights.edit && items.length > 0 && <Button variant="outline" size="sm" onClick={() => setDraft(items)}><LayoutGrid /> Arrange</Button>}
              {rights.edit && <Button size="sm" onClick={() => setOpen("add")}><Plus /> Add report</Button>}
              {rights.edit && (
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="icon-sm" aria-label="More"><MoreHorizontal /></Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-40">
                    <DropdownMenuItem onSelect={() => setOpen("rename")}><Pencil /> Rename</DropdownMenuItem>
                    {rights.manage && <DropdownMenuItem variant="destructive" onSelect={() => setOpen("delete")}><Trash2 /> Delete</DropdownMenuItem>}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </>
          )}
        </div>
        {list.length === 0 && (
          <Notice>
            No reports on this dashboard.
            {rights.edit && !draft && <Button size="sm" variant="outline" onClick={() => setOpen("add")}>Add the first one</Button>}
          </Notice>
        )}
        <div className="grid grid-cols-2 items-stretch gap-3 md:gap-4 xl:grid-cols-4">
          {list.map(({ report, width, result, error }, i) => {
            const by = over.owner && result ? (over.owner === "me" ? "You" : people.find((p) => p.id === over.owner)?.name) : null;
            const range = report.definition.period?.range ? RANGE[over.range ?? report.definition.period.range] : "All time";
            return (
              <section key={report.id} aria-label={report.name} className={cn("flex min-w-0 flex-col rounded-xl border bg-card p-4", SPAN[width])}>
                <div className={cn("mb-3 min-h-9", width > 1 && "pr-8")}>
                  <h2 className="truncate text-sm font-semibold">
                    <Link href={`/${orgSlug}/crm/reports/${report.id}`} className="hover:text-primary hover:underline" title={describe(report.definition, queryFields(report.definition.source, fields))}>
                      {report.name}
                    </Link>
                  </h2>
                  <p className="truncate text-xs text-muted-foreground" title={result?.days ? `${shortDay(result.days.from)} to ${shortDay(result.days.to)}` : undefined}>
                    {[range, by].filter(Boolean).join(", ")}
                  </p>
                </div>
                <div className="flex-1">
                  {result
                    ? <ReportView def={report.definition} result={result} over={over} />
                    : <p className="py-10 text-center text-[13px] text-muted-foreground">{error}</p>}
                </div>
                {draft && (
                  <Arrange
                    name={report.name} width={width} first={i === 0} last={i === list.length - 1} onMove={(by) => move(i, by)}
                    onWidth={(w) => setDraft(list.map((x, j) => (j === i ? { ...x, width: w } : x)))}
                    onRemove={() => setDraft(list.filter((_, j) => j !== i))}
                  />
                )}
              </section>
            );
          })}
        </div>
      </div>
      {open === "add" && <AddReport dashboard={dashboard} others={others} onClose={close} />}
      {open === "share" && <ShareDialog kind="dashboard" item={dashboard} onClose={close} />}
      {open === "rename" && <Rename dashboard={dashboard} onClose={close} />}
      {open === "delete" && (
        <ConfirmDelete
          title={`Delete ${dashboard.name}?`} text="It disappears for everyone it's shared with. The reports on it stay."
          onClose={close}
          onConfirm={async () => {
            const res = await deleteItem(orgSlug, "dashboard", dashboard.id);
            if (res?.error) toast.error(res.error);
          }}
        />
      )}
    </div>
  );
}

function Rename({ dashboard, onClose }: { dashboard: CrmDashboard; onClose: () => void }) {
  const { orgSlug } = useCrm();
  const [name, setName] = useState(dashboard.name);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const { error } = await renameDashboard(orgSlug, dashboard.id, name);
    if (error) toast.error(error);
    else onClose();
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <form onSubmit={save} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Rename dashboard</DialogTitle>
            <DialogDescription className="sr-only">Give it another name.</DialogDescription>
          </DialogHeader>
          <Input aria-label="Name" autoFocus required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit">Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AddReport({ dashboard, others, onClose }: { dashboard: CrmDashboard; others: CrmReport[]; onClose: () => void }) {
  const { orgSlug, fields } = useCrm();
  const [busy, setBusy] = useState(false);
  async function add(work: Promise<{ error: string | null }>, name: string) {
    setBusy(true);
    const { error } = await work;
    setBusy(false);
    if (error) return void toast.error(error);
    toast.success(`${name} added`);
    onClose();
  }
  const about = (def: CrmReport["definition"]) => describe(def, queryFields(def.source, fields));
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add a report</DialogTitle>
          <DialogDescription>
            {dashboard.shared === "me" ? "Only you see this dashboard." : "Everyone who sees this dashboard will see the report too."}
          </DialogDescription>
        </DialogHeader>
        <Button asChild variant="outline"><Link href={`/${orgSlug}/crm/reports/new?dashboard=${dashboard.id}`}><Plus /> Build a new one</Link></Button>
        <div className="min-h-0 space-y-4 overflow-y-auto">
          <PickList
            title="Saved reports" disabled={busy}
            items={others.map((r) => ({ key: r.id, name: r.name, note: about(r.definition), add: () => add(addToDashboard(orgSlug, dashboard.id, [r.id]), r.name) }))}
          />
          <PickList
            title="Ready-made" disabled={busy}
            items={READY.map((r) => ({ key: r.key, name: r.name, note: about(r.def), add: () => add(saveReport(orgSlug, null, { name: r.name, definition: r.def }, dashboard.id), r.name) }))}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
