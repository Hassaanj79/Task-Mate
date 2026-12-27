import { notFound, redirect } from "next/navigation";
import { CrmGate } from "@/components/crm/crm-gate";
import { NotReady } from "@/components/crm/not-ready";
import { WorkflowEditor } from "@/components/crm/workflow-editor";
import { SettingsLayout } from "@/components/settings/settings-layout";
import { ifReady, listWorkflows } from "@/lib/crm/automation";
import type { WorkflowInput } from "@/lib/crm/build-schemas";
import { readSearch, type Search } from "@/lib/crm/pages";
import { BLANK, READY_WORKFLOWS } from "@/lib/crm/ready-workflows";
import { crmSession } from "@/lib/crm/session";

export default async function WorkflowPage({
  params,
  searchParams,
}: {
  params: Promise<{ orgSlug: string; id: string }>;
  searchParams: Search;
}) {
  const [{ orgSlug, id }, { from }] = await Promise.all([params, readSearch(searchParams)]);
  const { ctx, isAdmin } = await crmSession(orgSlug);
  if (!isAdmin) redirect(`/${orgSlug}`);
  const [found, { data: projects }] = await Promise.all([
    ifReady(listWorkflows(ctx)),
    ctx.db.from("projects").select("id, name").eq("org_id", ctx.orgId).eq("archived", false).order("name"),
  ]);
  const isNew = id === "new";
  const saved = found?.data.find((w) => w.id === id);
  if (found && !isNew && !saved) notFound();
  const start = saved
    ? ({
        name: saved.name, entity: saved.entity, trigger: saved.trigger, conditions: saved.conditions, steps: saved.steps,
        enabled: saved.enabled, once: saved.once, recheck: saved.recheck,
      } as WorkflowInput)
    : (READY_WORKFLOWS.find((r) => r.key === from)?.workflow ?? BLANK);
  return (
    <SettingsLayout>
      <div className="mx-auto max-w-3xl px-4 py-8 md:px-8">
        <CrmGate orgSlug={orgSlug}>
          {found ? (
            <WorkflowEditor key={`${id}${from ?? ""}`} id={saved?.id ?? null} start={start} projects={projects ?? []} />
          ) : (
            <NotReady what="Workflows" />
          )}
        </CrmGate>
      </div>
    </SettingsLayout>
  );
}
