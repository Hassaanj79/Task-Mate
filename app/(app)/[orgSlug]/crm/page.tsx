import Link from "next/link";
import { LayoutGrid } from "lucide-react";
import { HomeEditor } from "@/components/crm/home-editor";
import { NotReady } from "@/components/crm/not-ready";
import { HomeChart } from "@/components/crm/home-chart";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api/errors";
import { ifReady } from "@/lib/crm/automation";
import { chartOf, HOME_BLOCKS, keyOf, resultKey, SPAN, STANDARD_HOME, type HomeBlockType } from "@/lib/crm/home-blocks";
import { listHomes, listReports, runReport } from "@/lib/crm/reports";
import { cn } from "@/lib/utils";
import { ActivityItem } from "@/components/crm/activities";
import { ChangeItem } from "@/components/crm/changes";
import { NoPipeline } from "@/components/crm/no-pipeline";
import { Badge, TextLink } from "@/components/crm/parts";
import { count } from "@/components/reports/format";
import { Card } from "@/components/reports/parts";
import { addDays, todayKey } from "@/lib/dates";
import { money } from "@/lib/crm/labels";
import { namesIn, readSearch, type Search } from "@/lib/crm/pages";
import { getOverview, listActivities, listChanges, listContacts, members } from "@/lib/crm/service";
import { crmSession } from "@/lib/crm/session";
import { relativeTime } from "@/lib/format";

function Stat({ href, label, value, note }: { href: string; label: string; value: string; note: string }) {
  return (
    <Link
      href={href}
      className="block h-full rounded-xl border bg-card p-4 shadow-xs transition hover:border-border-strong hover:shadow-sm"
    >
      <p className="text-[13px] text-muted-foreground">{label}</p>
      <p className="mt-1 text-[26px] leading-none font-semibold tracking-tight tabular-nums">{value}</p>
      <p className="mt-2 text-xs text-muted-foreground">{note}</p>
    </Link>
  );
}

const ShowAll = ({ href }: { href: string }) => (
  <Link href={href} className="text-xs font-medium text-muted-foreground hover:text-foreground">
    Show all
  </Link>
);

export default async function CrmHome({
  params,
  searchParams,
}: {
  params: Promise<{ orgSlug: string }>;
  searchParams: Search;
}) {
  const [{ orgSlug }, search] = await Promise.all([params, readSearch(searchParams)]);
  const { ctx, isAdmin } = await crmSession(orgSlug);
  const base = `/${orgSlug}/crm`;
  const today = todayKey();
  const lastWeek = addDays(today, -7);
  const mine = { owner: "me", done: false };

  // Everyone can choose what's on their own; admins also for everyone, or for one person.
  const [saved, { pipelines }, people] = await Promise.all([ifReady(listHomes(ctx)), getOverview(ctx), members(ctx)]);
  const homes = saved?.homes;
  const canEdit = isAdmin || !!saved?.own;
  const editing = !!search.edit && (isAdmin || (canEdit && search.edit === "me"));
  const target = editing && search.edit !== "me" ? (people.find((p) => p.id === search.edit && p.role !== "guest")?.id ?? null) : ctx.userId;
  const theirs = homes?.find((h) => h.user_id === target);
  const layout = (theirs ?? homes?.find((h) => h.user_id === null))?.blocks ?? STANDARD_HOME;
  const reports = editing || layout.some((b) => b.type === "report") ? await ifReady(listReports(ctx)) : null;
  const known = new Map((reports?.data ?? []).map((r) => [r.id, r]));
  // Reports that were deleted, or aren't shared anymore, are off it too.
  const blocks = layout
    .filter((b) => (b.type === "report" ? known.has(b.report_id) : b.type in HOME_BLOCKS))
    .map((block) => ({ block, chart: chartOf(block, known) }));
  // While editing, every block can be put back to the way it comes.
  const has = (...types: HomeBlockType[]) => editing || blocks.some((b) => !b.chart && types.some((t) => t === b.block.type));

  const [followUps, due, leads, changes, results] = await Promise.all([
    has("my_followups", "followups_due") ? listActivities(ctx, { ...mine, sort: "due", limit: 6 }) : null,
    has("followups_due") ? listActivities(ctx, { ...mine, due_to: today, limit: 1 }) : null,
    has("newest_leads", "new_leads") ? listContacts(ctx, { lifecycle: "lead", created_from: lastWeek, limit: 6 }) : null,
    has("latest_changes") || pipelines.length === 0 ? listChanges(ctx, { limit: 8 }) : null,
    Promise.all(
      blocks.map(async ({ block, chart }) => {
        if (!chart) return [];
        // One that no longer works leaves the rest of the page alone.
        const result = await runReport(ctx, chart.def).catch((e: unknown) => {
          if (e instanceof ApiError) return e.message;
          throw e;
        });
        return [[resultKey(block, chart), result] as const];
      }),
    ).then((list) => new Map(list.flat())),
  ]);
  if (pipelines.length === 0 && changes?.total === 0) return <NoPipeline />;
  const names = changes ? await namesIn(ctx, changes.data) : new Map<string, string>();
  const sum = (of: "open_deals" | "open_amount" | "weighted_amount") => pipelines.reduce((n, p) => n + p[of], 0);

  const cards: Record<HomeBlockType, () => React.ReactNode[]> = {
    followups_due: () => [
      <Stat
        key="due"
        href={`${base}/activities?done=false&owner=me`}
        label="My follow-ups due"
        value={count(due!.total)}
        note={`${count(followUps!.total)} to do in all`}
      />,
    ],
    new_leads: () => [
      <Stat
        key="new"
        href={`${base}/leads?created_from=${lastWeek}`}
        label="New leads"
        value={count(leads!.total)}
        note="Added in the last 7 days"
      />,
    ],
    open_deals: () => [
      <Stat
        key="open"
        href={`${base}/deals`}
        label="Open deals"
        value={count(sum("open_deals"))}
        note={`Worth ${money(sum("open_amount"))}`}
      />,
    ],
    likely_income: () => [
      <Stat
        key="likely"
        href={`${base}/performance`}
        label="Likely income"
        value={money(sum("weighted_amount"))}
        note="Open deals × chance of winning"
      />,
    ],
    my_followups: () => [<Card key="followups" title="My follow-ups" action={<ShowAll href={`${base}/activities?done=false&owner=me`} />}>
              {followUps!.data.length === 0 ? (
                <p className="py-8 text-center text-[13px] text-muted-foreground">
                  You&apos;re all caught up. Add a follow-up from any contact, company or deal.
                </p>
              ) : (
                <div className="-my-1 divide-y">
                  {followUps!.data.map((a) => (
                    <ActivityItem key={a.id} activity={a} showLinks />
                  ))}
                </div>
              )}
            </Card>],
    newest_leads: () => [<Card key="leads" title="Newest leads" action={<ShowAll href={`${base}/leads`} />}>
              {leads!.data.length === 0 && (
                <p className="py-8 text-center text-[13px] text-muted-foreground">No new leads this week.</p>
              )}
              <ul className="space-y-3">
                {leads!.data.map((c) => (
                  <li key={c.id} className="flex items-center gap-2.5 text-[13px]">
                    <Badge id={c.id} name={c.name} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate">
                        <TextLink href={`${base}/contacts/${c.id}`}>{c.name}</TextLink>
                      </p>
                      <p className="truncate text-xs text-muted-foreground">{c.company?.name ?? c.email ?? c.phone}</p>
                    </div>
                    <time dateTime={c.created_at} className="shrink-0 text-xs text-muted-foreground" suppressHydrationWarning>
                      {relativeTime(c.created_at)}
                    </time>
                  </li>
                ))}
              </ul>
            </Card>],
    pipelines: () => pipelines.map((p) => {
              const open = p.stages.filter((s) => s.kind === "open");
              const most = Math.max(1, ...open.map((s) => s.deals));
              return (
                <Card
                  key={p.id}
                  title={p.name}
                  subtitle={`${count(p.open_deals)} open · ${count(p.won_deals)} won${p.win_rate === null ? "" : ` · ${p.win_rate}% win rate`}`}
                  action={<ShowAll href={`${base}/deals?pipeline=${p.id}`} />}
                >
                  <ul className="space-y-0.5">
                    {open.map((s) => (
                      <li key={s.id}>
                        <Link
                          href={`${base}/deals?view=list&pipeline=${p.id}&stage=${s.id}`}
                          className="-mx-2 grid grid-cols-[8.5rem_minmax(0,1fr)_2.5rem_5.5rem] items-center gap-3 rounded-md px-2 py-1.5 text-[13px] hover:bg-muted"
                        >
                          <span className="truncate">{s.name}</span>
                          <span
                            aria-hidden
                            className="h-2 rounded-r-sm bg-(--series-1)"
                            style={{ width: `${(s.deals / most) * 100}%` }}
                          />
                          <span className="text-right font-medium tabular-nums">{count(s.deals)}</span>
                          <span className="text-right text-muted-foreground tabular-nums">{money(s.amount)}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </Card>
              );
            }),
    latest_changes: () => [<Card key="changes" title="Latest changes" action={<ShowAll href={`${base}/changes`} />}>
              <div className="-my-1 divide-y">
                {changes!.data.map((c) => (
                  <ChangeItem key={c.id} change={c} names={names} base={base} withRecord brief />
                ))}
              </div>
            </Card>],
  };
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3 md:p-5">
      <div className="mx-auto max-w-6xl">
        {editing ? (
          homes ? (
            <HomeEditor
              key={target ?? "all"}
              target={target}
              own={!!theirs}
              special={homes.flatMap((h) => h.user_id ?? [])}
              isAdmin={isAdmin}
              blocks={blocks.map((b) => b.block)}
              standard={Object.fromEntries((Object.keys(cards) as HomeBlockType[]).map((t) => [t, <div key={t} className="h-full space-y-3">{cards[t]()}</div>])) as Record<HomeBlockType, React.ReactNode>}
              results={Object.fromEntries(results)}
              reports={reports?.data ?? []}
            />
          ) : (
            <NotReady what="A home page of your own" migration="0034" />
          )
        ) : (
          <>
            {canEdit && (
              <div className="mb-3 flex justify-end">
                <Button asChild variant="ghost" size="sm" className="text-muted-foreground">
                  <Link href={`${base}?edit=me`}><LayoutGrid /> Customize</Link>
                </Button>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
              {blocks.flatMap(({ block, chart }) =>
                (chart
                  ? [<HomeChart key="chart" chart={chart} result={results.get(resultKey(block, chart))!} base={base} />]
                  : block.type === "report" ? [] : cards[block.type]()
                ).map((card, i) => (
                  <div key={`${keyOf(block)}${i}`} className={cn("min-w-0 *:h-full", SPAN[block.width])}>{card}</div>
                )),
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
