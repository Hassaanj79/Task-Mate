"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Download, Pencil, Share2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConditionsEditor, FieldSelect, missing, ready } from "@/components/crm/conditions";
import { ConfirmDelete } from "@/components/crm/confirm";
import { useCrm } from "@/components/crm/crm-context";
import { selectClass } from "@/components/crm/parts";
import { ReportView } from "@/components/crm/report-view";
import { SharedPill, ShareDialog } from "@/components/crm/share-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { deleteItem, exportReport, previewReport, saveReport } from "@/lib/actions/crm-reports";
import {
  BY, DATE_OF, describe, HOW, isNumber, NO_CONDITIONS, queryFields, RANGE, SOURCE,
  type By, type Chart, type Grouping, type Measure, type Range, type ReportDef, type Source,
} from "@/lib/crm/query";
import type { ReportResult, rightsOn } from "@/lib/crm/reports";
import type { CrmReport } from "@/lib/crm/types";
import { reportLooks } from "@/lib/crm/home-blocks";
import { cn } from "@/lib/utils";

export function ReportPage({
  report, rights, start, result: first, problem, dashboard,
}: {
  /** null: a new one. */
  report: CrmReport | null;
  rights: ReturnType<typeof rightsOn>;
  start: { name: string; definition: ReportDef };
  result: ReportResult | null;
  /** Why there is no result. */
  problem: string | null;
  /** The dashboard a new report goes on. */
  dashboard?: { id: string; name: string };
}) {
  const { orgSlug, fields: rows, isAdmin } = useCrm();
  const router = useRouter();
  const [editing, setEditing] = useState(!report);
  const [name, setName] = useState(start.name);
  const [def, setDef] = useState(start.definition);
  const [shown, setShown] = useState<{ def: ReportDef; result: ReportResult | null }>({ def: start.definition, result: first });
  const [error, setError] = useState(problem);
  const [busy, setBusy] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const back = dashboard ? `/${orgSlug}/crm/dashboards/${dashboard.id}` : `/${orgSlug}/crm/reports`;

  const clean: ReportDef = { ...def, conditions: ready(def.conditions ?? NO_CONDITIONS) };
  const key = JSON.stringify(clean);
  const wrong = missing(def.conditions ?? NO_CONDITIONS) ?? (needsField(def.measure) && !def.measure.field ? "Choose what to add up." : null);
  const stale = editing && !wrong && key !== JSON.stringify(shown.def);

  // The numbers follow the form.
  useEffect(() => {
    if (!stale) return;
    let current = true;
    const timer = setTimeout(async () => {
      const wanted = JSON.parse(key) as ReportDef;
      const res = await previewReport(orgSlug, wanted);
      if (!current) return;
      if (res.error !== null) setError(res.error);
      else {
        setError(null);
        setShown({ def: wanted, result: res.data });
      }
    }, 350);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [key, stale, orgSlug]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (wrong) return setError(wrong);
    setBusy(true);
    const res = await saveReport(orgSlug, report?.id ?? null, { name, definition: clean }, dashboard?.id);
    setBusy(false);
    if (res.error !== null) return setError(res.error);
    toast.success(dashboard ? `Report added to ${dashboard.name}` : "Report saved");
    if (dashboard) return router.push(back);
    setEditing(false);
    if (!report) router.replace(`/${orgSlug}/crm/reports/${res.data.id}`);
  }
  async function download() {
    const res = await exportReport(orgSlug, clean);
    if (res.error !== null) return void toast.error(res.error);
    const url = URL.createObjectURL(new Blob([res.data], { type: "text/csv" }));
    Object.assign(document.createElement("a"), { href: url, download: `${name || "report"}.csv` }).click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3 md:p-5">
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1 basis-60">
            <Link href={back} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
              <ArrowLeft className="size-3.5" /> {dashboard?.name ?? "Reports"}
            </Link>
            <h1 className="truncate text-lg font-semibold">{editing ? (report ? `Edit ${start.name}` : "New report") : name}</h1>
            {!editing && (
              <p className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
                {describe(def, queryFields(def.source, rows))} {report && <SharedPill item={report} />}
              </p>
            )}
          </div>
          {!editing && report && (
            <>
              {rights.edit && <Button variant="outline" size="sm" onClick={() => setEditing(true)}><Pencil /> Edit</Button>}
              {rights.manage && <Button variant="outline" size="sm" onClick={() => setSharing(true)}><Share2 /> Share</Button>}
              {isAdmin && <Button variant="outline" size="sm" onClick={download}><Download /> Export</Button>}
              {rights.manage && <Button variant="outline" size="icon-sm" aria-label="Delete this report" title="Delete" onClick={() => setDeleting(true)}><Trash2 /></Button>}
            </>
          )}
        </div>

        <div className={cn("grid items-start gap-4", editing && "lg:grid-cols-[22rem_minmax(0,1fr)]")}>
          {editing && (
            <form onSubmit={save} className="min-w-0 space-y-4 rounded-xl border bg-card p-4">
              <Field label="Name"><Input required maxLength={80} autoFocus={!name} placeholder="Won by month" value={name} onChange={(e) => setName(e.target.value)} /></Field>
              <Builder def={def} onChange={setDef} />
              {(error ?? wrong) && <p role={error ? "alert" : "status"} className={cn("text-[13px]", error ? "text-destructive" : "text-muted-foreground")}>{error ?? wrong}</p>}
              <div className="flex justify-end gap-2">
                <Button
                  type="button" variant="outline"
                  onClick={() => {
                    if (!report) return router.push(back);
                    setDef(start.definition);
                    setName(start.name);
                    setShown({ def: start.definition, result: first });
                    setError(problem);
                    setEditing(false);
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={busy}>Save report</Button>
              </div>
            </form>
          )}
          <section aria-label="Result" aria-busy={stale} className={cn("min-w-0 rounded-xl border bg-card p-4 pt-12 transition-opacity", stale && "opacity-50")}>
            {shown.result
              ? <ReportView key={JSON.stringify(shown.def)} def={shown.def} result={shown.result} />
              : <p className="py-10 text-center text-sm text-muted-foreground">{error ?? "Change the report to see numbers."}</p>}
          </section>
        </div>
      </div>
      {sharing && report && <ShareDialog kind="report" item={report} onClose={() => setSharing(false)} />}
      {deleting && report && (
        <ConfirmDelete
          title={`Delete ${report.name}?`} text="It also disappears from the dashboards it's on. The records in it stay."
          onClose={() => setDeleting(false)}
          onConfirm={async () => {
            const res = await deleteItem(orgSlug, "report", report.id);
            if (res?.error) toast.error(res.error);
          }}
        />
      )}
    </div>
  );
}

const needsField = (m: Measure) => m.how !== "count" && m.how !== "win_rate";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block min-w-0 space-y-1.5">
      <span className="block text-[13px] font-medium">{label}</span>
      {children}
    </label>
  );
}

function Builder({ def, onChange }: { def: ReportDef; onChange: (def: ReportDef) => void }) {
  const { fields: rows } = useCrm();
  const fields = queryFields(def.source, rows);
  const numbers = fields.filter((f) => isNumber(f.kind) || (f.key.startsWith("p:") && f.kind === "text"));
  const groups = fields.filter((f) => !f.loose && !isNumber(f.kind));
  const dates = fields.filter((f) => f.kind === "date" && !f.key.startsWith("company:"));
  const set = (patch: Partial<ReportDef>) => onChange({ ...def, ...patch });
  const grouping = (field: string): Grouping | null =>
    field ? { field, ...(fields.find((f) => f.key === field)?.kind === "date" && { by: "month" as By }) } : null;
  const by = (part: "group" | "split") => {
    const g = def[part];
    if (!g || fields.find((f) => f.key === g.field)?.kind !== "date") return null;
    return (
      <select aria-label="Per" className={cn(selectClass, "mt-1.5")} value={g.by ?? "month"} onChange={(e) => set({ [part]: { ...g, by: e.target.value as By } })}>
        {Object.entries(BY).map(([k, t]) => <option key={k} value={k}>Per {t.toLowerCase()}</option>)}
      </select>
    );
  };
  return (
    <>
      <Field label="About">
        <select
          className={selectClass} value={def.source}
          onChange={(e) => {
            // The fields of one kind of record aren't those of another.
            const source = e.target.value as Source;
            onChange({ source, measure: { how: "count" }, group: { field: source === "activity" ? "person" : "owner_id" }, conditions: NO_CONDITIONS, period: { field: DATE_OF[source], range: def.period?.range ?? "last_30" }, chart: "auto" });
          }}
        >
          {Object.entries(SOURCE).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
        </select>
      </Field>
      <Field label="Show">
        <select
          className={selectClass} value={def.measure.how}
          onChange={(e) => {
            const how = e.target.value as Measure["how"];
            set({ measure: { how, ...(how !== "count" && how !== "win_rate" && { field: def.measure.field ?? numbers[0]?.key }) } });
          }}
        >
          {Object.entries(HOW).filter(([k]) => k !== "win_rate" || def.source === "deal").map(([k, t]) => (
            <option key={k} value={k}>{k === "count" ? `Number of ${SOURCE[def.source].toLowerCase()}` : k === "win_rate" ? t : `${t} of…`}</option>
          ))}
        </select>
      </Field>
      {needsField(def.measure) && (
        numbers.length > 0
          ? <FieldSelect label="Number field" empty="Choose…" fields={numbers} value={def.measure.field ?? ""} onChange={(field) => set({ measure: { ...def.measure, field } })} />
          : <p className="text-[13px] text-muted-foreground">These have no number fields.</p>
      )}
      <Field label="Group by">
        <FieldSelect
          label="Group by" empty="Nothing: one number" fields={groups} value={def.group?.field ?? ""}
          onChange={(f) => set({ group: grouping(f), ...(!f && { split: null }), chart: def.chart === "number" && f ? "auto" : def.chart })}
        />
      </Field>
      {by("group")}
      {def.group && (
        <>
          <Field label="Then split by">
            <FieldSelect label="Then split by" empty="Nothing" fields={groups.filter((f) => f.key !== def.group!.field)} value={def.split?.field ?? ""} onChange={(f) => set({ split: grouping(f) })} />
          </Field>
          {by("split")}
        </>
      )}
      <Field label="Period">
        <select
          className={selectClass} value={def.period?.range ?? ""}
          onChange={(e) => set({ period: e.target.value ? { field: def.period?.field ?? DATE_OF[def.source], range: e.target.value as Range } : null })}
        >
          <option value="">All time</option>
          {Object.entries(RANGE).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
        </select>
      </Field>
      {def.period?.range && (
        <Field label="Of which date">
          <FieldSelect label="Of which date" fields={dates} value={def.period.field} onChange={(field) => set({ period: { ...def.period!, field } })} />
        </Field>
      )}
      <fieldset className="min-w-0">
        <legend className="mb-1.5 text-[13px] font-medium">Only if</legend>
        <div className="[&_.grid]:!grid-cols-[minmax(0,1fr)_auto] [&_.grid>div]:col-span-2 [&_.grid>select:nth-of-type(2)]:col-span-2 [&_.grid>select:nth-of-type(2)]:row-start-2 [&_.grid>button]:!order-none">
          <ConditionsEditor key={def.source} source={def.source} me value={def.conditions ?? NO_CONDITIONS} onChange={(conditions) => set({ conditions })} always={`All ${SOURCE[def.source].toLowerCase()}.`} />
        </div>
      </fieldset>
      <Field label="Look">
        <select className={selectClass} value={def.chart ?? "auto"} onChange={(e) => set({ chart: e.target.value as Chart })}>
          <option value="auto">Best fit</option>
          <option value="bar">Bars</option>
          {def.group && fields.find((f) => f.key === def.group!.field)?.kind === "date" && <option value="line">Line</option>}
          {reportLooks(def, rows).includes("pie") && <option value="pie">Pie</option>}
          <option value="table">Table</option>
          <option value="number">One big number</option>
        </select>
      </Field>
    </>
  );
}
