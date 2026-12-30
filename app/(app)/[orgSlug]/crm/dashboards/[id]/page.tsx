import { DashboardPage, type Shown } from "@/components/crm/dashboard-page";
import { NotReady } from "@/components/crm/not-ready";
import { ApiError } from "@/lib/api/errors";
import { ifReady } from "@/lib/crm/automation";
import { or404, readSearch, type Search } from "@/lib/crm/pages";
import { RANGE, type Range } from "@/lib/crm/query";
import { getDashboard, listReports, rightsOn, runReport } from "@/lib/crm/reports";
import { members } from "@/lib/crm/service";
import { crmSession } from "@/lib/crm/session";

export default async function CrmDashboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ orgSlug: string; id: string }>;
  searchParams: Search;
}) {
  const [{ orgSlug, id }, search] = await Promise.all([params, readSearch(searchParams)]);
  const { ctx, isAdmin } = await crmSession(orgSlug);
  const [found, people] = await Promise.all([
    or404(ifReady(Promise.all([getDashboard(ctx, id), listReports(ctx)]))),
    members(ctx),
  ]);
  if (!found) return <div className="p-3 md:p-5"><NotReady what="Dashboards" /></div>;
  const [{ items, ...dashboard }, { data: reports }] = found;
  const over = {
    ...(Object.hasOwn(RANGE, search.range ?? "") && { range: search.range as Range }),
    ...((search.owner === "me" || people.some((p) => p.id === search.owner)) && { owner: search.owner }),
  };
  const shown = await Promise.all(
    items.map(async ({ report, width }): Promise<Shown> => {
      try {
        return { report, width, result: await runReport(ctx, report.definition, over), error: null };
      } catch (e) {
        // One that no longer works, for example about a deleted field, leaves the others alone.
        if (!(e instanceof ApiError)) throw e;
        return { report, width, result: null, error: e.message };
      }
    }),
  );
  return (
    <DashboardPage
      key={dashboard.id}
      dashboard={dashboard}
      items={shown}
      over={over}
      rights={rightsOn(dashboard, ctx.userId, isAdmin, ctx.canWrite)}
      others={reports.filter((r) => !items.some((i) => i.report_id === r.id))}
    />
  );
}
