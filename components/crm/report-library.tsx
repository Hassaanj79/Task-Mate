"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { BarChart3, LayoutDashboard, Plus } from "lucide-react";
import { toast } from "sonner";
import { useCrm } from "@/components/crm/crm-context";
import { selectClass } from "@/components/crm/parts";
import { SharedPill } from "@/components/crm/share-dialog";
import { EmptyState } from "@/components/app/empty-state";
import { PageBody, PageHeader } from "@/components/app/page-header";
import { listClass, Section } from "@/components/app/section";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { createDashboard, shareItem } from "@/lib/actions/crm-reports";
import { describe, queryFields, READY, READY_DASHBOARDS } from "@/lib/crm/query";
import type { CrmDashboard, CrmReport } from "@/lib/crm/types";

// The lists of dashboards and of reports: yours first, then what others share.

function Page({ text, action, children }: { text: string; action: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader text={text} action={action} />
      <PageBody className="space-y-6">{children}</PageBody>
    </div>
  );
}

function List({ title, children }: { title: string; children: React.ReactNode[] }) {
  if (children.length === 0) return null;
  return (
    <Section title={title} count={children.length}>
      <ul className={listClass}>{children}</ul>
    </Section>
  );
}

function Item({ href, icon: Icon, name, note, children }: {
  href: string; icon: typeof BarChart3; name: string; note?: string; children?: React.ReactNode;
}) {
  return (
    <li>
      <Link href={href} className="flex items-center gap-3 px-4 py-3 outline-none hover:bg-muted focus-visible:bg-muted">
        <span aria-hidden className="tone-soft flex size-8 shrink-0 items-center justify-center rounded-lg">
          <Icon className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{name}</span>
          {note && <span className="block truncate text-xs text-muted-foreground">{note}</span>}
        </span>
        {children}
      </Link>
    </li>
  );
}

export function ReportLibrary({ reports }: { reports: CrmReport[] }) {
  const { orgSlug, me, fields, canEdit } = useCrm();
  const base = `/${orgSlug}/crm/reports`;
  const row = (r: CrmReport) => (
    <Item key={r.id} href={`${base}/${r.id}`} icon={BarChart3} name={r.name} note={describe(r.definition, queryFields(r.definition.source, fields))}>
      <SharedPill item={r} />
    </Item>
  );
  return (
    <Page
      text={canEdit ? "Any numbers from the CRM, the way you want them. A new report is only yours until you share it." : "The reports that are shared with you, and ready-made ones."}
      action={canEdit && <Button asChild size="sm"><Link href={`${base}/new`}><Plus /> New report</Link></Button>}
    >
      <List title="Yours">{reports.filter((r) => r.created_by === me).map(row)}</List>
      <List title="Shared with you">{reports.filter((r) => r.created_by !== me).map(row)}</List>
      <List title="Ready-made">
        {READY.map((r) => (
          <Item key={r.key} href={`${base}/new?from=${r.key}`} icon={BarChart3} name={r.name} note={describe(r.def, queryFields(r.def.source, fields))} />
        ))}
      </List>
    </Page>
  );
}

export function DashboardList({ dashboards }: { dashboards: CrmDashboard[] }) {
  const { orgSlug, me, canEdit } = useCrm();
  const [adding, setAdding] = useState(false);
  const row = (d: CrmDashboard) => (
    <Item key={d.id} href={`/${orgSlug}/crm/dashboards/${d.id}`} icon={LayoutDashboard} name={d.name}>
      <SharedPill item={d} />
    </Item>
  );
  return (
    <Page
      text="Reports side by side: for yourself, for a few people or for the whole team."
      action={canEdit && <Button size="sm" onClick={() => setAdding(true)}><Plus /> New dashboard</Button>}
    >
      {dashboards.length === 0 && (
        <EmptyState title="No dashboards yet" text={canEdit ? "Start with the team's or your own numbers already on it." : "The ones shared with you will be here."}>
          {canEdit && <Button size="sm" variant="outline" onClick={() => setAdding(true)}>Make the first one</Button>}
        </EmptyState>
      )}
      <List title="Yours">{dashboards.filter((d) => d.created_by === me).map(row)}</List>
      <List title="Shared with you">{dashboards.filter((d) => d.created_by !== me).map(row)}</List>
      {adding && <NewDashboard onClose={() => setAdding(false)} />}
    </Page>
  );
}

type Start = keyof typeof READY_DASHBOARDS | "";
function NewDashboard({ onClose }: { onClose: () => void }) {
  const { orgSlug } = useCrm();
  const router = useRouter();
  const [start, setStart] = useState<Start>("team");
  const [name, setName] = useState<string | null>(null);
  const [share, setShare] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = name ?? (start ? READY_DASHBOARDS[start].name : "");
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const made = await createDashboard(orgSlug, shown, start || undefined);
    if (made.error !== null) {
      setBusy(false);
      return setError(made.error);
    }
    if (share) {
      const { error } = await shareItem(orgSlug, "dashboard", made.data.id, { shared: "team", people: [], can_edit: false });
      if (error) toast.error(`The dashboard isn't shared: ${error}`);
    }
    router.push(`/${orgSlug}/crm/dashboards/${made.data.id}`);
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={save} className="grid min-w-0 gap-4">
          <DialogHeader>
            <DialogTitle>New dashboard</DialogTitle>
            <DialogDescription>You can add, change and remove reports afterwards.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="dash-start">Start with</Label>
            <select
              id="dash-start" className={selectClass} value={start}
              onChange={(e) => {
                setStart(e.target.value as Start);
                setShare(e.target.value === "team");
              }}
            >
              <option value="team">The whole team&apos;s numbers</option>
              <option value="mine">My own numbers</option>
              <option value="">Nothing</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="dash-name">Name</Label>
            <Input id="dash-name" required maxLength={80} value={shown} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="flex items-center justify-between gap-4">
            <div>
              <Label htmlFor="dash-share">Share with everyone</Label>
              {start === "mine" && share && <p className="text-xs text-muted-foreground">Everyone sees their own numbers on it.</p>}
            </div>
            <Switch id="dash-share" checked={share} onCheckedChange={setShare} />
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? "Making it…" : "Make dashboard"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
