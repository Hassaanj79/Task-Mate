"use client";

import Link from "next/link";
import { useState } from "react";
import { BarChart3, Table2 } from "lucide-react";
import { useCrm } from "@/components/crm/crm-context";
import { TextLink } from "@/components/crm/parts";
import { shortDay } from "@/components/reports/format";
import { HeadRow, Num, Scroller } from "@/components/reports/parts";
import { Plot } from "@/components/reports/plot";
import { Ring, type Slice } from "@/components/reports/ring";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { reportRecords, type ReportRow } from "@/lib/actions/crm-reports";
import { short, show } from "@/lib/crm/show";
import { SOURCE, type Range, type ReportDef, type Unit } from "@/lib/crm/query";
import type { ReportResult } from "@/lib/crm/reports";
import { cn } from "@/lib/utils";

// A report's numbers as a chart, a table or one big number. Clicking any of
// them shows the records behind it.

const axis = (unit: Unit) => (v: number) => (unit === "money" ? `$${short.format(v)}` : unit === "percent" ? `${v}%` : short.format(v));
/** Fixed per place, so the same parts keep their colour from one group to the next. */
const color = (i: number, key: string | null) => (key === "\u0000other" || i >= 6 ? "var(--border-strong)" : `var(--series-${i + 1})`);

const BARS = 12;
type At = { title: string; at: { g?: string | null; s?: string | null } };

export function ReportView({ def, result: r, over = {} }: { def: ReportDef; result: ReportResult; over?: { range?: Range; owner?: string } }) {
  const [asTable, setAsTable] = useState(false);
  const [open, setOpen] = useState<At | null>(null);
  const [all, setAll] = useState(false);
  const adds = def.measure.how === "count" || def.measure.how === "sum";
  const chart = def.chart ?? "auto";
  const what = SOURCE[def.source].toLowerCase();
  const parts = r.series.length > 0;
  const wrap = (body: React.ReactNode) => (
    <>
      {body}
      {open && <Records def={def} over={over} open={open} unit={r.unit} onClose={() => setOpen(null)} />}
    </>
  );

  if (chart === "number" || r.groups.length === 0 && !def.group) {
    const change = r.before && r.total.v !== null ? Math.round(((r.total.v - r.before) / Math.abs(r.before)) * 100) : null;
    return wrap(
      <button type="button" onClick={() => setOpen({ title: `All ${what}`, at: {} })} className="block w-full rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
        <span className="block text-[28px] leading-tight font-semibold tracking-tight">{show(r.total.v, r.unit)}</span>
        <span className="mt-1 block text-xs text-muted-foreground">
          {change !== null ? `${change === 0 ? "Same as" : `${Math.abs(change)}% ${change > 0 ? "more" : "less"} than`} the period before`
          : def.measure.how === "count" ? "" : `From ${r.total.n.toLocaleString("en-US")} ${what}`}
        </span>
      </button>,
    );
  }
  if (r.total.n === 0) return <p className="py-14 text-center text-[13px] text-muted-foreground">Nothing to show yet.</p>;

  // Averages of parts can't be stacked, so those are always a table.
  const onlyTable = chart === "table" || (parts && !adds && !r.by);
  const table = asTable || onlyTable;
  const totals = adds && r.groups.length > 1;
  const pick = (i: number, s?: number) => {
    const g = r.groups[i];
    const part = s === undefined || r.series[s].key === "\u0000other" ? null : r.series[s];
    setOpen({ title: part ? `${g.label}, ${part.label}` : g.label, at: { g: g.key, ...(part && { s: part.key }) } });
  };

  // Records without the date can't be put on a time line.
  const dated = r.by ? r.groups.filter((g) => g.key !== null) : [];
  const most = Math.max(...r.groups.map((g) => Math.abs(g.v ?? 0)), 0) || 1;
  const slices = chart === "pie" && !parts && adds && !r.by ? slicesOf(r, pick) : null;
  const listed = all ? r.groups : r.groups.slice(0, BARS);

  return wrap(
    <div className="relative">
      {!onlyTable && (
        <Button
          type="button" variant="ghost" size="icon-sm" className="absolute -top-10 right-0 text-muted-foreground"
          aria-label={asTable ? "Show as a chart" : "Show as a table"} title={asTable ? "Show as a chart" : "Show as a table"}
          onClick={() => setAsTable(!asTable)}
        >
          {asTable ? <BarChart3 /> : <Table2 />}
        </Button>
      )}
      {!table && parts && (
        <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {r.series.map((s, i) => (
            <li key={s.key ?? ""} className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-[3px]" style={{ background: color(i, s.key) }} /> {s.label}
            </li>
          ))}
        </ul>
      )}
      {table ? (
        <div className="max-h-80 overflow-y-auto">
          <Scroller>
            <thead>
              <HeadRow cells={["", ...r.series.map((s) => s.label), parts ? (adds ? "Total" : "All") : "Value"]} />
            </thead>
            <tbody>
              {r.groups.map((g, i) => (
                <tr key={g.key ?? ""} className="border-t">
                  <td className="py-2 pr-3">
                    <button type="button" className="text-left hover:text-primary hover:underline" onClick={() => pick(i)}>{g.label}</button>
                  </td>
                  {g.parts.map((v, s) => <Num key={s}>{show(v, r.unit)}</Num>)}
                  <Num className="font-medium">{show(g.v, r.unit)}</Num>
                </tr>
              ))}
              {totals && (
                <tr className="border-t font-medium">
                  <td className="py-2 pr-3">Total</td>
                  {r.series.map((_, s) => <Num key={s}>{show(r.groups.reduce((n, g) => n + (g.parts[s] ?? 0), 0), r.unit)}</Num>)}
                  <Num>{show(r.total.v, r.unit)}</Num>
                </tr>
              )}
            </tbody>
          </Scroller>
        </div>
      ) : r.by && dated.length > 0 ? (
        <Plot
          kind={(chart === "line" || parts || (chart === "auto" && !adds)) && dated.length > 1 ? "line" : "bar"}
          label={`${SOURCE[def.source]} over time`}
          series={parts && dated.length > 1
            ? r.series.map((s, i) => ({ name: s.label, color: color(i, s.key), values: dated.map((g) => g.parts[i] ?? 0) }))
            : [{ name: "", color: "var(--series-1)", values: dated.map((g) => g.v ?? 0) }]}
          axisLabels={dated.map((g) => (r.by === "day" || r.by === "week" ? shortDay(g.key!) : r.by === "month" ? g.label.slice(0, 3) : g.label))}
          titles={dated.map((g) => g.label)}
          format={(v) => show(v, r.unit)} formatAxis={axis(r.unit)}
          onPick={(i) => pick(r.groups.indexOf(dated[i]))}
        />
      ) : slices ? (
        <Ring slices={slices} total={axis(r.unit)(r.total.v ?? 0)} format={(v) => show(v, r.unit)} />
      ) : (
        <>
          <ul className="space-y-0.5">
            {listed.map((g, i) => (
              <li key={g.key ?? ""}>
                <button
                  type="button" onClick={() => pick(i)}
                  className="-mx-2 grid w-[calc(100%+1rem)] grid-cols-[minmax(4.5rem,9rem)_minmax(0,1fr)_auto] items-center gap-3 rounded-md px-2 py-1.5 text-left text-[13px] outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  <span className="truncate" title={g.label}>{g.label}</span>
                  <span aria-hidden className="flex h-3.5 gap-0.5">
                    {parts
                      ? g.parts.map((v, s) => v ? (
                          <span
                            key={s} title={`${r.series[s].label}: ${show(v, r.unit)}`} className="min-w-px last:rounded-r"
                            style={{ width: `${(Math.abs(v) / most) * 100}%`, background: color(s, r.series[s].key) }}
                          />
                        ) : null)
                      : !!g.v && <span className="min-w-px rounded-r" style={{ width: `${(Math.abs(g.v ?? 0) / most) * 100}%`, background: "var(--series-1)" }} />}
                  </span>
                  <span className="text-right font-medium tabular-nums">{show(g.v, r.unit)}</span>
                </button>
              </li>
            ))}
          </ul>
          {r.groups.length > BARS && (
            <Button type="button" variant="ghost" size="sm" className="mt-1" onClick={() => setAll(!all)}>
              {all ? "Show fewer" : `Show all ${r.groups.length}`}
            </Button>
          )}
        </>
      )}
      {r.by && r.groups.length > dated.length && !table && (
        <p className="mt-1 text-xs text-muted-foreground">
          {r.groups.filter((g) => g.key === null).reduce((n, g) => n + g.n, 0).toLocaleString("en-US")} without this date aren&apos;t in the chart.
        </p>
      )}
    </div>,
  );
}

/** The six biggest parts and the rest, or null when they aren't parts of a whole. */
function slicesOf(r: ReportResult, pick: (i: number) => void): Slice[] | null {
  if (r.groups.some((g) => (g.v ?? 0) < 0)) return null;
  const parts = r.groups.map((g, i) => ({ name: g.label, value: g.v ?? 0, key: g.key, i })).filter((g) => g.value > 0);
  if (parts.length === 0) return null;
  const big = new Set(parts.length > 6 ? [...parts].sort((a, b) => b.value - a.value).slice(0, 6).map((p) => p.i) : parts.map((p) => p.i));
  const rest = parts.filter((p) => !big.has(p.i));
  return [
    ...parts.filter((p) => big.has(p.i)).map((p, n) => ({ name: p.name, value: p.value, color: color(n, p.key), onPick: () => pick(p.i) })),
    ...(rest.length > 0 ? [{ name: `${rest.length} more`, value: rest.reduce((n, p) => n + p.value, 0), color: "var(--border-strong)" }] : []),
  ];
}

function Records({ def, over, open, unit, onClose }: { def: ReportDef; over: object; open: At; unit: Unit; onClose: () => void }) {
  const { orgSlug } = useCrm();
  const [rows, setRows] = useState<ReportRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asked, setAsked] = useState(false);
  if (!asked) {
    setAsked(true);
    void reportRecords(orgSlug, def, open.at, over).then((res) => (res.error === null ? setRows(res.data) : setError(res.error)));
  }
  const values = rows?.some((x) => x.v !== null);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{open.title}</DialogTitle>
          <DialogDescription>
            {rows ? (rows.length === 200 ? "The newest 200 records" : `${rows.length} ${rows.length === 1 ? "record" : "records"}`) : "The records behind this number"}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-24 overflow-y-auto">
          {!rows ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{error ?? "Loading…"}</p>
          ) : (
            <Scroller>
              <thead><HeadRow cells={["Name", "Owner", "Date", ...(values ? ["Value"] : [])]} text={3} /></thead>
              <tbody>
                {rows.map((x) => (
                  <tr key={x.id} className="border-t">
                    <td className={cn("max-w-64 truncate py-2 pr-3")}>
                      {x.kind && x.link_id ? <TextLink href={`/${orgSlug}/crm/${x.kind}/${x.link_id}`}>{x.name}</TextLink> : <Link href={`/${orgSlug}/crm/activities`}>{x.name}</Link>}
                    </td>
                    <td className="pr-3 whitespace-nowrap text-muted-foreground">{x.owner ?? "Nobody"}</td>
                    <td className="pr-3 whitespace-nowrap text-muted-foreground">{shortDay(x.at)}, {x.at.slice(0, 4)}</td>
                    {values && <Num>{show(x.v, def.measure.field ? unit : "money")}</Num>}
                  </tr>
                ))}
              </tbody>
            </Scroller>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
