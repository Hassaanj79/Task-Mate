"use client";

import { PageTitle } from "@/components/app/page-header";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { History, Pencil, Play, Plus, Trash2, Zap } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDelete } from "@/components/crm/confirm";
import { useCrm } from "@/components/crm/crm-context";
import { Pill, TextLink } from "@/components/crm/parts";
import { triggerText } from "@/components/crm/workflow-editor";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { deleteAutomation, loadRuns, runWorkflowNow, switchWorkflow } from "@/lib/actions/crm-automation";
import type { WorkflowRow } from "@/lib/crm/automation";
import { queryFields } from "@/lib/crm/query";
import { READY_WORKFLOWS, workflowFor } from "@/lib/crm/ready-workflows";
import type { CrmRun, RunStatus } from "@/lib/crm/types";
import { relativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";

const n = (v: number) => v.toLocaleString("en-US");

export function WorkflowList({ workflows }: { workflows: WorkflowRow[] }) {
  const { orgSlug, fields } = useCrm();
  const base = `/${orgSlug}/settings/crm/workflows`;
  const router = useRouter();
  const [busy, start] = useTransition();
  const [deleting, setDeleting] = useState<WorkflowRow | null>(null);
  const [history, setHistory] = useState<WorkflowRow | null>(null);
  const [now, setNow] = useState<WorkflowRow | null>(null);
  const ruled = fields.flatMap((f) => {
    const workflow = workflowFor(f);
    return workflow ? [{ id: f.id, workflow }] : [];
  });
  const act = (work: () => Promise<{ error: string | null }>) =>
    start(async () => {
      const { error } = await work();
      if (error) toast.error(error);
    });

  return (
    <div className="space-y-6">
      <PageTitle
        text="Work the CRM does by itself when something happens to a contact, company or deal. Imports never start one."
        action={<Button asChild size="sm"><Link href={`${base}/new`}><Plus /> New workflow</Link></Button>}
      />

      {workflows.length > 0 && (
        <ul className={cn("divide-y rounded-xl border bg-card transition-opacity", busy && "opacity-60")}>
          {workflows.map((w) => (
            <li key={w.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 pr-2 pl-4">
              <div className="min-w-0 flex-1 basis-56">
                <p className="text-[13.5px]"><TextLink href={`${base}/${w.id}`}>{w.name}</TextLink></p>
                <p className="text-xs text-muted-foreground">
                  {triggerText(w.entity, w.trigger, queryFields(w.entity, fields))} · {w.steps.length} {w.steps.length === 1 ? "step" : "steps"}
                </p>
              </div>
              <button
                type="button" onClick={() => setHistory(w)}
                className="rounded-md px-2 py-1 text-right text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                {w.runs === 0 ? "Hasn't run yet" : `Ran ${n(w.runs)} ${w.runs === 1 ? "time" : "times"}`}
                {w.waiting > 0 && `, ${n(w.waiting)} waiting`}
                {w.failed > 0 && <span className="text-destructive">, {n(w.failed)} with problems</span>}
              </button>
              <Switch
                aria-label={`${w.name} is on`} checked={w.enabled} disabled={busy}
                onCheckedChange={(on) => act(() => switchWorkflow(orgSlug, w.id, on))}
              />
              <div className="flex">
                {/* The others start at a time of their own. */}
                {["added", "changed"].includes(w.trigger.type) && (
                  <Button
                    variant="ghost" size="icon-sm" disabled={!w.enabled} aria-label={`Run ${w.name} for what meets it already`}
                    title={w.enabled ? "Run for what meets it already" : "Turn it on to run it"} onClick={() => setNow(w)}
                  ><Play /></Button>
                )}
                <Button variant="ghost" size="icon-sm" aria-label={`Edit ${w.name}`} title="Edit" onClick={() => router.push(`${base}/${w.id}`)}><Pencil /></Button>
                <Button variant="ghost" size="icon-sm" aria-label={`History of ${w.name}`} title="History" onClick={() => setHistory(w)}><History /></Button>
                <Button variant="ghost" size="icon-sm" aria-label={`Delete ${w.name}`} title="Delete" onClick={() => setDeleting(w)}><Trash2 /></Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <section>
        <h2 className="mb-2 text-sm font-semibold">Start from a ready-made one</h2>
        <ul className="grid gap-3 sm:grid-cols-2">
          {ruled.map(({ id, workflow }) => (
            <li key={id}>
              <Link href={`${base}/new?field=${id}`} className="flex h-full gap-3 rounded-xl border bg-card p-4 transition hover:border-border-strong hover:shadow-sm">
                <Zap className="mt-0.5 size-4 shrink-0 text-primary" />
                <span>
                  <span className="block text-[13.5px] font-medium">{workflow.name}</span>
                  <span className="text-xs text-muted-foreground">Creates a task for the owner as soon as it changes, linked to the record.</span>
                </span>
              </Link>
            </li>
          ))}
          {READY_WORKFLOWS.map(({ key, about, workflow }) => (
            <li key={key}>
              <Link href={`${base}/new?from=${key}`} className="flex h-full gap-3 rounded-xl border bg-card p-4 transition hover:border-border-strong hover:shadow-sm">
                <Zap className="mt-0.5 size-4 shrink-0 text-primary" />
                <span>
                  <span className="block text-[13.5px] font-medium">{workflow.name}</span>
                  <span className="text-xs text-muted-foreground">{about}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {deleting && (
        <ConfirmDelete
          title={`Delete the workflow ${deleting.name}?`}
          text={`Its history goes too${deleting.waiting > 0 ? `, and ${n(deleting.waiting)} waiting ${deleting.waiting === 1 ? "record doesn't" : "records don't"} go on` : ""}. What it did to records stays.`}
          onClose={() => setDeleting(null)} onConfirm={() => act(() => deleteAutomation(orgSlug, "workflow", deleting.id))}
        />
      )}
      {now && <RunNow key={now.id} workflow={now} onClose={() => setNow(null)} />}
      {history && <Runs key={history.id} workflow={history} onClose={() => setHistory(null)} />}
    </div>
  );
}

const STATUS: Record<RunStatus, [string, "good" | "info" | "neutral" | "warn"]> = {
  done: ["Finished", "good"],
  waiting: ["Waiting", "info"],
  running: ["Running", "info"],
  stopped: ["Stopped", "neutral"],
  failed: ["Had a problem", "warn"],
};
const SECTION = { contact: "contacts", company: "companies", deal: "deals" };

function RunNow({ workflow, onClose }: { workflow: WorkflowRow; onClose: () => void }) {
  const { orgSlug } = useCrm();
  const [count, setCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  useEffect(() => {
    let current = true;
    void runWorkflowNow(orgSlug, workflow.id, true).then((r) => {
      if (!current) return;
      if (r.error === null) setCount(r.data);
      else setError(r.error);
    });
    return () => {
      current = false;
    };
  }, [orgSlug, workflow.id]);
  const records = (v: number) => `${n(v)} ${v === 1 ? "record" : "records"}`;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Run {workflow.name} now?</DialogTitle>
          <DialogDescription>
            {count === null ? "Counting…"
              : count === 0 ? "Nothing meets its conditions that it hasn't run for already."
              : `${records(count)} ${count === 1 ? "meets" : "meet"} its conditions already. All its steps are done for ${count === 1 ? "it" : "each of them"}${count > 200 ? ", 200 at a time" : ""}. What it ran for before is left out.`}
          </DialogDescription>
        </DialogHeader>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            disabled={busy || !count}
            onClick={() => start(async () => {
              const result = await runWorkflowNow(orgSlug, workflow.id, false);
              if (result.error !== null) return setError(result.error);
              toast.success(`Ran for ${records(result.data)}`);
              onClose();
            })}
          >
            {count ? `Run for ${records(Math.min(count, 200))}` : "Run"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Runs({ workflow, onClose }: { workflow: WorkflowRow; onClose: () => void }) {
  const { orgSlug } = useCrm();
  const [runs, setRuns] = useState<CrmRun[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  if (!started) {
    setStarted(true);
    void loadRuns(orgSlug, workflow.id).then((r) => (r.error === null ? setRuns(r.data) : setError(r.error)));
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{workflow.name}</DialogTitle>
          <DialogDescription>The last 50 times it ran.</DialogDescription>
        </DialogHeader>
        {!runs || runs.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">{error ?? (runs ? "It hasn't run yet." : "Loading…")}</p>
        ) : (
          <ul className="divide-y">
            {runs.map((r) => (
              <li key={r.id} className="py-3 text-[13px]">
                <div className="flex flex-wrap items-center gap-2">
                  <TextLink href={`/${orgSlug}/crm/${SECTION[r.entity]}/${r.record_id}`}>{r.label ?? "A record"}</TextLink>
                  <Pill tone={STATUS[r.status][1]}>{STATUS[r.status][0]}</Pill>
                  <span className="ml-auto text-xs text-muted-foreground">{relativeTime(r.created_at)}</span>
                </div>
                <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                  {r.log.map((l, i) => (
                    <li key={i} className={cn(l.ok === false && "text-destructive")}>{l.ok === false ? `Didn't work: ${l.text}` : l.text}</li>
                  ))}
                  {r.status === "waiting" && r.resume_at && (
                    <li>Goes on {new Date(r.resume_at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}</li>
                  )}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
