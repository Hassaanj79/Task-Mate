import { NotReady } from "@/components/crm/not-ready";
import { DashboardList } from "@/components/crm/report-library";
import { ifReady } from "@/lib/crm/automation";
import { listDashboards } from "@/lib/crm/reports";
import { crmSession } from "@/lib/crm/session";

export default async function DashboardsPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { ctx } = await crmSession((await params).orgSlug);
  const found = await ifReady(listDashboards(ctx));
  return found ? <DashboardList dashboards={found.data} /> : <div className="p-3 md:p-5"><NotReady what="Dashboards" /></div>;
}
