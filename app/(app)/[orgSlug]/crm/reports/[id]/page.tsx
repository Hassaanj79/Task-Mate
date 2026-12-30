import { NotReady } from "@/components/crm/not-ready";
import { ReportPage } from "@/components/crm/report-page";
import { ApiError } from "@/lib/api/errors";
import { ifReady } from "@/lib/crm/automation";
import { or404, readSearch, type Search } from "@/lib/crm/pages";
import { READY, type ReportDef } from "@/lib/crm/query";
import { getDashboard, getReport, rightsOn, runReport, type ReportResult } from "@/lib/crm/reports";
import { crmSession } from "@/lib/crm/session";

const FIRST: ReportDef = {
  source: "deal",
  measure: { how: "count" },
  group: { field: "stage_id" },
  period: { field: "created_at", range: "last_90" },
};

export default async function CrmReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ orgSlug: string; id: string }>;
  searchParams: Search;
}) {
  const [{ orgSlug, id }, search] = await Promise.all([params, readSearch(searchParams)]);
  const { ctx, isAdmin } = await crmSession(orgSlug);
  const loaded = await or404(
    ifReady(
      Promise.all([
        id === "new" ? null : getReport(ctx, id),
        id === "new" && search.dashboard ? getDashboard(ctx, search.dashboard) : undefined,
      ]),
    ),
  );
  if (!loaded) return <div className="p-3 md:p-5"><NotReady what="Reports" /></div>;
  const [report, dashboard] = loaded;
  const ready = READY.find((r) => r.key === search.from);
  const start = report ?? { name: ready?.name ?? "", definition: ready?.def ?? FIRST };

  let result: ReportResult | null = null;
  let error: string | null = null;
  try {
    result = await ifReady(runReport(ctx, start.definition));
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    error = e.message;
  }
  if (!result && !error) return <div className="p-3 md:p-5"><NotReady what="Reports" /></div>;
  return (
    <ReportPage
      key={report ? `${report.id}${JSON.stringify(report.definition)}` : `new${search.from ?? ""}`}
      report={report}
      rights={report ? rightsOn(report, ctx.userId, isAdmin, ctx.canWrite) : { mine: true, manage: ctx.canWrite, edit: ctx.canWrite }}
      start={{ name: start.name, definition: start.definition }}
      result={result}
      problem={error}
      dashboard={dashboard && { id: dashboard.id, name: dashboard.name }}
    />
  );
}
