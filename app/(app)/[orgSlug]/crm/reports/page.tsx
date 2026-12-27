import { NotReady } from "@/components/crm/not-ready";
import { ReportLibrary } from "@/components/crm/report-library";
import { ifReady } from "@/lib/crm/automation";
import { listReports } from "@/lib/crm/reports";
import { crmSession } from "@/lib/crm/session";

export default async function CrmReportsPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { ctx } = await crmSession((await params).orgSlug);
  const found = await ifReady(listReports(ctx));
  return found ? <ReportLibrary reports={found.data} /> : <div className="p-3 md:p-5"><NotReady what="Reports" /></div>;
}
