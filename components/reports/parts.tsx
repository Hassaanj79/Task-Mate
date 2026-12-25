"use client";

import { useState } from "react";
import { BarChart3, Table2 } from "lucide-react";
import { Plot, type Series } from "@/components/reports/plot";
import { Button } from "@/components/ui/button";
import { bucketTitle, shortDay } from "@/components/reports/format";
import type { Bucket } from "@/lib/reports";
import { cn } from "@/lib/utils";

// Building blocks of the reports, sprint and workload pages.

export function Tile({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tracking-tight">{value}</dd>
      <dd className="mt-1 text-xs text-muted-foreground">{note}</dd>
    </div>
  );
}

export function Card({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="min-w-0 rounded-xl border bg-card p-4" aria-label={title}>
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">{title}</h2>
          {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function ChartCard({
  title,
  subtitle,
  kind,
  list,
  series,
  format,
  formatAxis,
  empty,
}: {
  title: string;
  subtitle: string;
  kind: "line" | "bar";
  list: Bucket[];
  series: Series[];
  format: (n: number) => string;
  formatAxis?: (n: number) => string;
  empty: string;
}) {
  const [asTable, setAsTable] = useState(false);
  const titles = list.map(bucketTitle);
  const nothing = series.every((s) => s.values.every((v) => !v));
  return (
    <Card
      title={title}
      subtitle={subtitle}
      action={
        !nothing && (
          <Button
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground"
            aria-pressed={asTable}
            aria-label={`Show ${title.toLowerCase()} as a table`}
            title={asTable ? "Show as a chart" : "Show as a table"}
            onClick={() => setAsTable(!asTable)}
          >
            {asTable ? <BarChart3 className="size-4" /> : <Table2 className="size-4" />}
          </Button>
        )
      }
    >
      {nothing ? (
        <p className="py-16 text-center text-sm text-muted-foreground">{empty}</p>
      ) : asTable ? (
        <div className="max-h-56 overflow-y-auto">
          <Scroller>
            <thead>
              <HeadRow cells={["Date", ...series.map((s) => s.name)]} />
            </thead>
            <tbody>
              {titles.map((t, i) => (
                <tr key={t} className="border-t">
                  <td className="py-1.5 pr-3">{t}</td>
                  {series.map((s) => (
                    <Num key={s.name}>{s.values[i] === null ? "–" : format(s.values[i])}</Num>
                  ))}
                </tr>
              ))}
            </tbody>
          </Scroller>
        </div>
      ) : (
        <>
          {series.length > 1 && (
            <div className="mb-1 flex gap-4 text-xs text-muted-foreground">
              {series.map((s) => (
                <span key={s.name} className="flex items-center gap-1.5">
                  <span
                    className={cn("w-3.5 border-t-2", s.reference && "border-dashed")}
                    style={{ borderColor: s.color }}
                  />
                  {s.name}
                </span>
              ))}
            </div>
          )}
          <Plot
            kind={kind}
            label={`${title}, ${subtitle.toLowerCase()}`}
            series={series}
            axisLabels={list.map((b) => shortDay(b.from))}
            titles={titles}
            format={format}
            formatAxis={formatAxis}
          />
        </>
      )}
    </Card>
  );
}

export function Scroller({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">{children}</table>
    </div>
  );
}

/** The first `text` columns are words; the rest are numbers, right-aligned. */
export function HeadRow({ cells, text = 1 }: { cells: string[]; text?: number }) {
  return (
    <tr className="text-xs text-muted-foreground">
      {cells.map((c, i) => (
        <th
          key={i}
          scope="col"
          className={cn(
            "py-1.5 font-medium whitespace-nowrap",
            i < text ? "pr-3 text-left" : "pl-3 text-right",
            i === 0 && "sticky left-0 bg-card",
          )}
        >
          {c}
        </th>
      ))}
    </tr>
  );
}

export function Num({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <td className={cn("py-2 pl-3 text-right whitespace-nowrap tabular-nums", className)}>{children}</td>
  );
}

export function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border bg-card px-6 py-16 text-center text-sm text-muted-foreground">
      {children}
    </div>
  );
}
