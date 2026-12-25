import { Contact } from "lucide-react";
import { Topbar } from "@/components/app/topbar";
import { CrmProvider } from "@/components/crm/crm-context";
import { CrmNav } from "@/components/crm/crm-nav";
import { Notice } from "@/components/reports/parts";
import { ApiError } from "@/lib/api/errors";
import { listMembers } from "@/lib/api/service";
import { listPipelines, type Pipeline } from "@/lib/crm/service";
import { crmSession } from "@/lib/crm/session";

export default async function CrmLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ orgSlug: string }>;
}) {
  const { orgSlug } = await params;
  const { ctx, isAdmin } = await crmSession(orgSlug);
  const topbar = <Topbar title="CRM" icon={<Contact className="size-[19px] text-muted-foreground" />} />;

  let pipelines: Pipeline[];
  try {
    pipelines = (await listPipelines(ctx)).data;
  } catch (e) {
    if (!(e instanceof ApiError && e.code === "not_configured")) throw e;
    return (
      <div className="flex h-full flex-col">
        {topbar}
        <div className="p-6">
          <Notice>
            The CRM isn&apos;t set up yet. Someone with access to the database needs to apply migration
            0029.
          </Notice>
        </div>
      </div>
    );
  }
  const { data: members } = await listMembers(ctx);
  const people = members.filter((m) => m.role !== "guest").map(({ id, name }) => ({ id, name }));

  return (
    <CrmProvider value={{ orgSlug, me: ctx.userId, isAdmin, people, pipelines }}>
      <div className="flex h-full flex-col">
        {topbar}
        <CrmNav />
        {children}
      </div>
    </CrmProvider>
  );
}
