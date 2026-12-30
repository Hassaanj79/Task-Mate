import { CircleDollarSign, Mail, Percent, Phone, TrendingUp, Trophy, UserPlus, Users } from "lucide-react";
import { NotReady } from "@/components/crm/not-ready";
import { StagePill } from "@/components/crm/parts";
import { AwaySwitch, TargetsButton } from "@/components/crm/performance-parts";
import { ToneIcon } from "@/components/app/tone-icon";
import { Toolbar } from "@/components/crm/toolbar";
import { count } from "@/components/reports/format";
import { Card, HeadRow, Num, Scroller, Tile } from "@/components/reports/parts";
import { ifReady, listAvailability } from "@/lib/crm/automation";
import { money } from "@/lib/crm/labels";
import { readSearch, type Search } from "@/lib/crm/pages";
import { RANGE, TARGET, TARGET_METRICS, type Range, type TargetMetric, type Unit } from "@/lib/crm/query";
import { getPerformance, type PersonPerformance } from "@/lib/crm/reports";
import { show } from "@/lib/crm/show";
import { getOverview } from "@/lib/crm/service";
import { crmSession } from "@/lib/crm/session";
import { stageTone } from "@/lib/crm/tones";
import { cn } from "@/lib/utils";

const deals = (n: number) => `${count(n)} ${n === 1 ? "deal" : "deals"}`;
const unit = (m: TargetMetric): Unit => (m === "won_amount" ? "money" : "number");
const sum = (list: Record<TargetMetric, number>[], m: TargetMetric) => list.reduce((n, p) => n + p[m], 0);
const METRIC = {
  won_amount: { icon: CircleDollarSign, tone: "green" },
  won: { icon: Trophy, tone: "amber" },
  new_leads: { icon: UserPlus, tone: "blue" },
  calls: { icon: Phone, tone: "teal" },
  emails: { icon: Mail, tone: "violet" },
  meetings: { icon: Users, tone: "pink" },
} as const satisfies Record<TargetMetric, object>;
/** This month first, as targets are per month. */
const RANGES = ["this_month", ...Object.keys(RANGE).filter((r) => r !== "this_month")] as Range[];

export default async function PerformancePage({
  params,
  searchParams,
}: {
  params: Promise<{ orgSlug: string }>;
  searchParams: Search;
}) {
  const [{ orgSlug }, search] = await Promise.all([params, readSearch(searchParams)]);
  const { ctx, isAdmin } = await crmSession(orgSlug);
  const range = RANGES.includes(search.range as Range) ? (search.range as Range) : RANGES[0];
  const [{ pipelines }, found] = await Promise.all([
    getOverview(ctx),
    ifReady(Promise.all([getPerformance(ctx, { range }), listAvailability(ctx)])),
  ]);
  const p = pipelines.find((x) => x.id === search.pipeline) ?? pipelines[0];
  const most = Math.max(1, ...(p?.stages ?? []).map((s) => s.deals));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Toolbar
        filters={[
          { key: "range", label: "Period", required: true, options: RANGES.map((value) => ({ value, label: RANGE[value] })) },
          ...(pipelines.length > 1
            ? [{ key: "pipeline", label: "Pipeline", required: true, options: pipelines.map((x) => ({ value: x.id, label: x.name })) }]
            : []),
        ]}
      >
        {found && (
          <>
            {ctx.canWrite && <AwaySwitch away={!!found[1].find((a) => a.user_id === ctx.userId)?.away} />}
            {isAdmin && <TargetsButton targets={found[0].targets} />}
          </>
        )}
      </Toolbar>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3 md:p-5">
        {found ? <People performance={found[0]} range={range} /> : <NotReady what="Performance per person" />}
        {p && (
          <>
            <h2 className="pt-2 text-sm font-semibold">{p.name} now</h2>
            <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Tile label="Open" tone="blue" value={money(p.open_amount)} note={deals(p.open_deals)} icon={<ToneIcon icon={CircleDollarSign} />} />
              <Tile label="Likely income" tone="violet" value={money(p.weighted_amount)} note="Open deals × their chance of winning" icon={<ToneIcon icon={TrendingUp} />} />
              <Tile label="Won" tone="green" value={money(p.won_amount)} note={`${deals(p.won_deals)} so far`} icon={<ToneIcon icon={Trophy} />} />
              <Tile
                label="Win rate"
                tone="amber"
                icon={<ToneIcon icon={Percent} />}
                value={p.win_rate === null ? "–" : `${p.win_rate}%`}
                note={`${count(p.won_deals)} won, ${count(p.lost_deals)} lost`}
              />
            </dl>
            <Card title="Deals by stage" subtitle={`Where the deals in ${p.name} are now`}>
              <Scroller>
                <thead>
                  <HeadRow cells={["Stage", "", "Deals", "Amount"]} text={2} />
                </thead>
                <tbody>
                  {p.stages.map((s) => (
                    <tr key={s.id} className="border-t">
                      <td className="py-2 pr-3">
                        <StagePill stage={s} stages={p.stages} />
                      </td>
                      <td className="w-1/2 min-w-24">
                        <div
                          className="h-3 rounded-r-sm"
                          data-tone={stageTone(s, p.stages)}
                          style={{ width: `${(s.deals / most) * 100}%`, background: "var(--tone)" }}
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
          </>
        )}
      </div>
    </div>
  );
}

function Progress({ value, target, label }: { value: number; target: number; label: string }) {
  const done = Math.round((value / target) * 100);
  return (
    <span
      role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, done)}
      className="block h-1.5 overflow-hidden rounded-full bg-secondary"
    >
      <span className={cn("block h-full rounded-full", done >= 100 ? "bg-success" : "bg-(--series-1)")} style={{ width: `${Math.min(100, done)}%` }} />
    </span>
  );
}

function People({ performance: { people, before, team_targets, months }, range }: {
  performance: Awaited<ReturnType<typeof getPerformance>>;
  range: Range;
}) {
  const list = [...people.filter((p) => p.user_id), ...people.filter((p) => !p.user_id)];
  const withTarget = (p: PersonPerformance, m: TargetMetric) => {
    const target = p.targets[m];
    return (
      <Num key={m}>
        {show(p[m], unit(m))}
        {!!target && (
          <span className={cn("ml-auto block w-20 text-[11px]", p[m] >= target ? "text-success" : "text-muted-foreground")}>
            of {show(target, unit(m))}
            <Progress value={p[m]} target={target} label={`${TARGET[m]} of ${p.name} against the target`} />
          </span>
        )}
      </Num>
    );
  };
  const name = (p: PersonPerformance) => (
    <th scope="row" className="sticky left-0 max-w-40 truncate bg-card py-2 pr-3 text-left font-medium">{p.name}</th>
  );
  return (
    <>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
        {TARGET_METRICS.map((m) => {
          const [now, then] = [sum(people, m), sum(before, m)];
          // Without one for the team, everyone's own together.
          const target = team_targets[m] ?? people.reduce((n, p) => n + (p.targets[m] ?? 0), 0);
          return (
            <Tile
              key={m}
              label={TARGET[m]}
              tone={METRIC[m].tone}
              icon={<ToneIcon icon={METRIC[m].icon} />}
              value={show(now, unit(m))}
              note={`${show(then, unit(m))} the period before`}
            >
              {target > 0 && (
                <dd className="mt-3 space-y-1 text-xs text-muted-foreground">
                  <Progress value={now} target={target} label={`${TARGET[m]} against the target`} />
                  <p>{Math.round((now / target) * 100)}% of {show(target, unit(m))}</p>
                </dd>
              )}
            </Tile>
          );
        })}
      </dl>
      {months === 0 && (
        <p className="text-xs text-muted-foreground">Targets are per month. Choose a month, quarter or year to see them.</p>
      )}
      <Card title="Results by person" subtitle={RANGE[range]}>
        <Scroller>
          <thead>
            <HeadRow cells={["Person", "Amount won", "Deals won", "Lost", "Win rate", "Days to win", "Deals added", "Open deals now", "Open amount now"]} />
          </thead>
          <tbody>
            {list.map((p) => (
              <tr key={p.user_id ?? ""} className="border-t">
                {name(p)}
                {withTarget(p, "won_amount")}
                {withTarget(p, "won")}
                <Num>{count(p.lost)}</Num>
                <Num>{p.won + p.lost ? `${Math.round((p.won / (p.won + p.lost)) * 100)}%` : "–"}</Num>
                <Num>{p.cycle_days === null ? "–" : show(p.cycle_days, "number")}</Num>
                <Num>{count(p.deals_added)}</Num>
                <Num>{count(p.open_deals)}</Num>
                <Num>{money(p.open_amount)}</Num>
              </tr>
            ))}
          </tbody>
        </Scroller>
      </Card>
      <Card title="Work by person" subtitle={RANGE[range]}>
        <Scroller>
          <thead>
            <HeadRow cells={["Person", "New leads", "Leads contacted", "Time to first contact", "Calls", "Emails", "Meetings", "Follow-ups done", "Late now"]} />
          </thead>
          <tbody>
            {list.map((p) => (
              <tr key={p.user_id ?? ""} className="border-t">
                {name(p)}
                {withTarget(p, "new_leads")}
                <Num>{count(p.answered)}</Num>
                <Num>{show(p.response_hours, "hours")}</Num>
                {withTarget(p, "calls")}
                {withTarget(p, "emails")}
                {withTarget(p, "meetings")}
                <Num>{count(p.followups_done)}</Num>
                <Num className={p.followups_late > 0 ? "font-medium text-warning" : ""}>{count(p.followups_late)}</Num>
              </tr>
            ))}
          </tbody>
        </Scroller>
      </Card>
    </>
  );
}
