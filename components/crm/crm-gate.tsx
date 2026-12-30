import { CrmProvider } from "@/components/crm/crm-context";
import { Notice } from "@/components/reports/parts";
import { ApiError } from "@/lib/api/errors";
import { listMembers } from "@/lib/api/service";
import { fieldRows, listPipelines, type Pipeline } from "@/lib/crm/service";
import { productsIfReady } from "@/lib/crm/products";
import { crmSession } from "@/lib/crm/session";

/** Gives the CRM's screens the people and pipelines, or says it isn't set up yet. */
export async function CrmGate({ orgSlug, children }: { orgSlug: string; children: React.ReactNode }) {
  const { ctx, isAdmin } = await crmSession(orgSlug);
  let pipelines: Pipeline[];
  try {
    pipelines = (await listPipelines(ctx)).data;
  } catch (e) {
    if (!(e instanceof ApiError && e.code === "not_configured")) throw e;
    return (
      <div className="p-6">
        <Notice>
          The CRM isn&apos;t set up yet. Someone with access to the database needs to apply migration
          0029.
        </Notice>
      </div>
    );
  }
  const [{ data: members }, fields, products] = await Promise.all([listMembers(ctx), fieldRows(ctx), productsIfReady(ctx)]);
  const people = members.filter((m) => m.access.crm === "edit").map(({ id, name }) => ({ id, name }));
  return <CrmProvider value={{ orgSlug, me: ctx.userId, isAdmin, canEdit: ctx.canWrite, people, pipelines, fields, products }}>{children}</CrmProvider>;
}
