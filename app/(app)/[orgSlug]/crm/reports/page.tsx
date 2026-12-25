import { FilterBar } from "@/components/crm/filter-bar";
import { NoPipeline } from "@/components/crm/no-pipeline";
import { StagePill } from "@/components/crm/parts";
import { count } from "@/components/reports/format";
import { Card, HeadRow, Num, Scroller, Tile } from "@/components/reports/parts";
import { listMembers } from "@/lib/api/service";
import { addDays, dayToTimestamp, todayKey } from "@/lib/dates";
import { money } from "@/lib/crm/labels";
import { readSearch, type Search } from "@/lib/crm/pages";
import { getOverview } from "@/lib/crm/service";
import { crmSession } from "@/lib/crm/session";

const deals = (n: number) => `${count(n)} ${n === 1 ? "deal" : "deals"}`;
const PERIODS = ["7", "30", "90", "365"];

export default async function CrmReportsPage({
  params,
  searchParams,
}: {
  params: Promise<{ orgSlug: string }>;
  searchParams: Search;
}) {
  const [{ orgSlug }, search] = await Promise.all([params, readSearch(searchParams)]);
  const { ctx } = await crmSession(orgSlug);
  const days = PERIODS.includes(search.days) ? search.days : "30";
  const since = dayToTimestamp(addDays(todayKey(), -Number(days)));
  const [{ pipelines }, { data: members }, totals] = await Promise.all([
    getOverview(ctx),
    listMembers(ctx),
    ctx.db.rpc("crm_people_totals", { p_org: ctx.orgId, p_since: since }),
  ]);
  if (totals.error) throw new Error(totals.error.message);
  if (pipelines.length === 0) return <NoPipeline />;

  const p = pipelines.find((x) => x.id === search.pipeline) ?? pipelines[0];
  const most = Math.max(1, ...p.stages.map((s) => s.deals));
  const names = new Map(members.map((m) => [m.id, m.name]));
  const people = totals.data
    .map((t) => ({
      ...t,
      name: t.owner_id ? (names.get(t.owner_id) ?? "Former member") : "Nobody",
      won_amount: Number(t.won_amount),
    }))
    .sort((a, b) => b.won_amount - a.won_amount || b.won - a.won || b.activities - a.activities);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <FilterBar
        filters={[
          {
            key: "pipeline",
            label: "Pipeline",
            any: null,
            options: pipelines.map((x, i) => ({ value: i ? x.id : "", label: x.name })),
          },
          {
            key: "days",
            label: "People, last",
            any: "30 days",
            options: PERIODS.filter((d) => d !== "30").map((d) => ({ value: d, label: `${d} days` })),
          },
        ]}
      />
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3 md:p-4">
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Tile label="Open" value={money(p.open_amount)} note={deals(p.open_deals)} />
          <Tile label="Likely income" value={money(p.weighted_amount)} note="Open deals × their chance of winning" />
          <Tile label="Won" value={money(p.won_amount)} note={deals(p.won_deals)} />
          <Tile
            label="Win rate"
            value={p.win_rate === null ? "–" : `${p.win_rate}%`}
            note={`${count(p.won_deals)} won, ${count(p.lost_deals)} lost`}
          />
        </dl>
        <div className="grid items-start gap-4 xl:grid-cols-2">
          <Card title="Deals by stage" subtitle={`Where the deals in ${p.name} are now`}>
            <Scroller>
              <thead>
                <HeadRow cells={["Stage", "", "Deals", "Amount"]} text={2} />
              </thead>
              <tbody>
                {p.stages.map((s) => (
                  <tr key={s.id} className="border-t">
                    <td className="py-2 pr-3">
                      <StagePill stage={s} />
                    </td>
                    <td className="w-1/2 min-w-24">
                      <div
                        className="h-3 rounded-r-sm bg-info"
                        style={{ width: `${(s.deals / most) * 100}%` }}
                        aria-hidden
                      />
                    </td>
                    <Num>{count(s.deals)}</Num>
                    <Num>{money(s.amount)}</Num>
                  </tr>
                ))}
              </tbody>
            </Scroller>
          </Card>
          <Card title="By person" subtitle={`All pipelines, last ${days} days`}>
            {people.length === 0 ? (
              <p className="py-10 text-center text-[13px] text-muted-foreground">Nothing in this period.</p>
            ) : (
              <Scroller>
                <thead>
                  <HeadRow cells={["Person", "Won", "Lost", "Amount won", "Activities"]} />
                </thead>
                <tbody>
                  {people.map((t) => (
                    <tr key={t.owner_id ?? ""} className="border-t">
                      <td className="py-2 pr-3">{t.name}</td>
                      <Num>{count(t.won)}</Num>
                      <Num>{count(t.lost)}</Num>
                      <Num>{money(t.won_amount)}</Num>
                      <Num>{count(t.activities)}</Num>
                    </tr>
                  ))}
                </tbody>
              </Scroller>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
