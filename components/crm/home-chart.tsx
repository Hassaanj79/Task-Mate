import Link from "next/link";
import { ReportView } from "@/components/crm/report-view";
import type { HomeChart as Chart } from "@/lib/crm/home-blocks";
import { RANGE } from "@/lib/crm/query";
import type { ReportResult } from "@/lib/crm/reports";

/** A block of the home page that's drawn from a report's numbers. */
export function HomeChart({ chart, result, base }: {
  chart: Chart;
  /** Text: why there is none. */
  result: ReportResult | string;
  base: string;
}) {
  const range = chart.def.period?.range;
  return (
    <section aria-label={chart.title} className="h-full rounded-xl border bg-card p-4">
      <h2 className="truncate pr-8 text-sm font-semibold">
        <Link href={`${base}${chart.path}`} className="hover:text-primary hover:underline">{chart.title}</Link>
      </h2>
      <p className="mb-3 truncate pr-8 text-xs text-muted-foreground">
        {chart.note ?? (range ? RANGE[range] : "All time")}
      </p>
      {typeof result === "string" ? (
        <p className="py-10 text-center text-[13px] text-muted-foreground">{result}</p>
      ) : (
        <ReportView key={chart.def.chart} def={chart.def} result={result} />
      )}
    </section>
  );
}
