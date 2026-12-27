import "server-only";
import { mentionedIn } from "@/lib/crm/mentions";
import { ACTIVITY, LIFECYCLE, money } from "@/lib/crm/labels";
import type { Activity, Company, Contact, Deal } from "@/lib/crm/service";
import { deliverSoon } from "@/lib/email/crm-deliver";
import { tell, type CrmContext, type CrmEvent } from "@/lib/email/crm-emails";
import type { Change } from "@/lib/email/task-templates";

// Who hears about a change in the CRM: whoever looks after the record, whoever
// is given it, and whoever is tagged.

type Kind = "company" | "contact" | "deal";
type Rec = Company | Contact | Deal;
type Person = { id: string; name: string };

const day = (value: string | null) =>
  value
    ? new Date(`${value}T00:00:00Z`).toLocaleDateString("en-US", {
        timeZone: "UTC", month: "short", day: "numeric", year: "numeric",
      })
    : "Not set";
const amount = (value: number | null) => (value === null ? "Not set" : money(value));

function changes(before: Rec, now: Rec): Change[] {
  const rows: [string, string, string][] = [["Name", before.name, now.name]];
  if ("lifecycle" in before && "lifecycle" in now)
    rows.push(["Kind", LIFECYCLE[before.lifecycle], LIFECYCLE[now.lifecycle]]);
  if ("stage" in before && "stage" in now)
    rows.push(
      ["Stage", before.stage.name, now.stage.name],
      ["Amount", amount(before.amount), amount(now.amount)],
      ["Close date", day(before.close_date), day(now.close_date)],
    );
  return rows.filter(([, a, b]) => a !== b).map(([label, from, to]) => ({ label, from, to }));
}

/**
 * After a company, contact or deal is added (`before` null) or changed. `owner`
 * is the one asked for: routing and workflows tell people about theirs themselves.
 */
export function recordNews(ctx: CrmContext, kind: Kind, before: Rec | null, now: Rec, owner?: string | null) {
  deliverSoon(ctx);
  const about = { title: now.name, [`${kind}_id`]: now.id };
  const given = now.owner && now.owner.id === owner && owner !== before?.owner?.id;
  if (given) {
    tell(ctx, {
      ...about,
      kind: "assigned",
      to: [now.owner!.id],
      what: `made you the owner of a ${kind}`,
      bell: "made you the owner of",
      why: "you look after it now",
      details:
        "stage" in now
          ? [["Stage", `${now.stage.name} · ${now.pipeline.name}`], ["Amount", amount(now.amount)]]
          : [],
    });
    return;
  }
  if (!before) return;
  const changed = changes(before, now);
  if (changed.length === 0) return;
  const stage = changed.find((c) => c.label === "Stage");
  tell(ctx, {
    ...about,
    kind: "updates",
    to: [now.owner?.id],
    what: stage ? `moved a deal to ${stage.to}` : `updated a ${kind}`,
    why: "you look after it",
    changes: changed,
    details: "lost_reason" in now && now.lost_reason ? [["Lost because", now.lost_reason]] : [],
  });
}

/** After something is logged (`before` null) or changed. `owners` look after the records it's about. */
export function activityNews(
  ctx: CrmContext,
  before: Activity | null,
  now: Activity,
  people: Person[],
  owners: string[],
) {
  const followUp = now.type === "task";
  const what = ACTIVITY[now.type].toLowerCase();
  const article = /^[aeiou]/.test(what) ? "an" : "a";
  const record = now.deal ?? now.contact ?? now.company;
  const about = {
    title: record?.name ?? now.subject ?? ACTIVITY[now.type],
    deal_id: now.deal?.id,
    contact_id: now.contact?.id,
    company_id: now.company?.id,
    note: [now.subject, now.body].filter(Boolean).join("\n"),
    details: (followUp ? [["Due", day(now.due_date)]] : []) as [string, string][],
  };
  const events: CrmEvent[] = [];
  // Each person hears about it once, for the best reason.
  const told = new Set<string>([ctx.userId]);
  const add = (to: (string | null | undefined)[], e: Pick<CrmEvent, "kind" | "what" | "bell" | "why">) => {
    const fresh = to.filter((id): id is string => !!id && !told.has(id));
    fresh.forEach((id) => told.add(id));
    if (fresh.length > 0) events.push({ ...about, ...e, to: fresh });
  };

  if (followUp && now.owner?.id !== before?.owner?.id)
    add([now.owner?.id], {
      kind: "assigned", what: "gave you a follow-up", bell: `gave you a follow-up${record ? " for" : ""}`, why: "it's yours to do",
    });
  const had = new Set(mentionedIn(before?.body, people));
  add(mentionedIn(now.body, people).filter((id) => !had.has(id)), {
    kind: "mentions", what: `mentioned you in ${article} ${what}`, why: "you were mentioned",
  });
  if (!before)
    add(owners, { kind: "comments", what: `added ${article} ${what}`, why: "you look after this record" });
  else if (followUp && now.done && !before.done)
    add([now.owner?.id, now.author?.id], {
      kind: "updates", what: "finished a follow-up", why: "you added it or it was yours to do",
    });
  tell(ctx, ...events);
}
