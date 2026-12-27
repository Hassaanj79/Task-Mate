import { DealsBoard, ViewSwitch } from "@/components/crm/deals-board";
import type { Filter } from "@/components/crm/toolbar";
import { ListView } from "@/components/crm/list-view";
import { NoPipeline } from "@/components/crm/no-pipeline";
import { KIND, PAGE_SIZE } from "@/lib/crm/labels";
import { accepted, addedFilter, loadViews, orEmpty, OWNER_PRESETS, ownerFilter, pageNumber, readSearch, type Search } from "@/lib/crm/pages";
import { listDealsInput, type ListDeals } from "@/lib/crm/schemas";
import { getOverview, listDeals, listPipelines } from "@/lib/crm/service";
import { crmSession } from "@/lib/crm/session";

/** Cards loaded per stage; the rest are in the list. */
const CARDS = 30;

export default async function DealsPage({
  params,
  searchParams,
}: {
  params: Promise<{ orgSlug: string }>;
  searchParams: Search;
}) {
  const [{ orgSlug }, search] = await Promise.all([params, readSearch(searchParams)]);
  const { ctx } = await crmSession(orgSlug);
  const [{ data: pipelines }, owner] = await Promise.all([listPipelines(ctx), ownerFilter(ctx)]);
  if (pipelines.length === 0) return <NoPipeline />;

  if (search.view === "list") {
    const page = pageNumber(search);
    const input = accepted<ListDeals>(listDealsInput, search);
    const [{ data, total }, views] = await Promise.all([
      orEmpty(listDeals(ctx, { ...input, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE })),
      loadViews(ctx, "deals"),
    ]);
    const within = pipelines.filter((p) => !input.pipeline || p.id === input.pipeline);
    const filters: Filter[] = [
      { key: "pipeline", label: "Pipeline", options: pipelines.map((p) => ({ value: p.id, label: p.name })) },
      {
        key: "stage",
        label: "Stage",
        options: within.flatMap((p) =>
          p.stages.map((s) => ({
            value: s.id,
            label: within.length > 1 ? `${p.name}: ${s.name}` : s.name,
          })),
        ),
      },
      {
        key: "status",
        label: "Status",
        options: Object.entries(KIND).map(([value, label]) => ({ value, label })),
      },
      owner,
      addedFilter(),
    ];
    return (
      <ListView
        section="deals"
        rows={data}
        total={total}
        page={page}
        filters={filters}
        presets={[
          OWNER_PRESETS[0],
          { label: "Open", params: { status: "open" } },
          { label: "Won", params: { status: "won" } },
          { label: "Mine", params: { owner: "me" } },
        ]}
        views={views}
        actions={<ViewSwitch view="list" />}
      />
    );
  }

  const pipeline = pipelines.find((p) => p.id === search.pipeline) ?? pipelines[0];
  const { owner: who, q } = accepted<ListDeals>(listDealsInput, search);
  const filtered = { owner: who, q };
  const [overview, ...columns] = await Promise.all([
    getOverview(ctx, who === "none" ? { q } : filtered).catch(() => null),
    ...pipeline.stages.map((s) =>
      orEmpty(listDeals(ctx, { ...filtered, pipeline: pipeline.id, stage: s.id, sort: "stage", limit: CARDS })),
    ),
  ]);
  const totals = overview?.pipelines.find((p) => p.id === pipeline.id)?.stages;
  return (
    <DealsBoard
      pipelineId={pipeline.id}
      key={pipeline.id}
      filters={[
        {
          key: "pipeline",
          label: "Pipeline",
          required: true,
          options: pipelines.map((p) => ({ value: p.id, label: p.name })),
        },
        owner,
      ]}
      presets={OWNER_PRESETS}
      columns={pipeline.stages.map((stage, i) => ({
        stage,
        deals: columns[i].data,
        count: columns[i].total,
        // The totals can't be limited to deals without an owner.
        amount: who === "none" ? null : (totals?.find((s) => s.id === stage.id)?.amount ?? 0),
      }))}
    />
  );
}
