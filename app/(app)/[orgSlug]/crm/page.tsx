import { ActivityItem } from "@/components/crm/activities";
import { ChangeItem } from "@/components/crm/changes";
import { NoPipeline } from "@/components/crm/no-pipeline";
import { TextLink } from "@/components/crm/parts";
import { count } from "@/components/reports/format";
import { Card, Tile } from "@/components/reports/parts";
import { addDays, todayKey } from "@/lib/dates";
import { money } from "@/lib/crm/labels";
import { namesIn } from "@/lib/crm/pages";
import { getOverview, listActivities, listChanges, listContacts } from "@/lib/crm/service";
import { crmSession } from "@/lib/crm/session";

export default async function CrmHome({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params;
  const { ctx } = await crmSession(orgSlug);
  const base = `/${orgSlug}/crm`;
  const today = todayKey();
  const mine = { owner: "me", done: false };
  const [{ pipelines }, followUps, due, leads, changes] = await Promise.all([
    getOverview(ctx),
    listActivities(ctx, { ...mine, sort: "due", limit: 8 }),
    listActivities(ctx, { ...mine, due_to: today, limit: 1 }),
    listContacts(ctx, { lifecycle: "lead", created_from: addDays(today, -7), limit: 1 }),
    listChanges(ctx, { limit: 8 }),
  ]);
  const names = await namesIn(ctx, changes.data);
  const sum = (of: "open_deals" | "open_amount" | "weighted_amount") => pipelines.reduce((n, p) => n + p[of], 0);

  if (pipelines.length === 0 && changes.total === 0) return <NoPipeline />;
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3 md:p-4">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="My follow-ups due" value={count(due.total)} note={`${count(followUps.total)} to do in all`} />
        <Tile label="New leads" value={count(leads.total)} note="Added in the last 7 days" />
        <Tile label="Open deals" value={count(sum("open_deals"))} note={`Worth ${money(sum("open_amount"))}`} />
        <Tile
          label="Likely income"
          value={money(sum("weighted_amount"))}
          note="Open deals × their chance of winning"
        />
      </dl>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card title="My follow-ups" action={<span className="text-xs"><TextLink href={`${base}/activities?done=false&owner=me`}>Show all</TextLink></span>}>
          {followUps.data.length === 0 ? (
            <p className="py-10 text-center text-[13px] text-muted-foreground">Nothing to follow up on.</p>
          ) : (
            <div className="divide-y">
              {followUps.data.map((a) => (
                <ActivityItem key={a.id} activity={a} showLinks />
              ))}
            </div>
          )}
        </Card>
        <Card title="Latest changes" action={<span className="text-xs"><TextLink href={`${base}/changes`}>Show all</TextLink></span>}>
          <div className="divide-y">
            {changes.data.map((c) => (
              <ChangeItem key={c.id} change={c} names={names} base={base} withRecord brief />
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
