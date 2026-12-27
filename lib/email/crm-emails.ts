import "server-only";
import { after } from "next/server";
import type { ApiContext } from "@/lib/api/auth";
import { crmDigestEmail, crmEmail, type CrmNews } from "@/lib/email/crm-templates";
import { sendAt, wants, type EmailKind } from "@/lib/email/hours";
import { emailConfigured, sendEmails } from "@/lib/email/send";
import { deliverNews } from "@/lib/push/deliver";
import { displayName } from "@/lib/format";
import { siteUrl } from "@/lib/site-url";

// Tells people about CRM records: in the app's bell and by email. Nothing here
// throws: it must never break the change it reports.

export type CrmEvent = Omit<CrmNews, "url"> & {
  kind: EmailKind;
  /** For events of kind "assigned": how the bell puts it, before the record's name. */
  bell?: string;
  /** People to tell. Whoever made the change is left out. */
  to: (string | null | undefined)[];
  company_id?: string | null;
  contact_id?: string | null;
  deal_id?: string | null;
};

/** With `outbox` set, events wait there, to go out together. */
export type CrmContext = ApiContext & { outbox?: CrmEvent[] };

export function tell(ctx: CrmContext, ...events: CrmEvent[]) {
  const real = events.flatMap((e) => {
    const to = [...new Set(e.to)].filter((id) => id && id !== ctx.userId);
    return to.length > 0 ? [{ ...e, to }] : [];
  });
  if (real.length === 0) return;
  if (ctx.outbox) {
    ctx.outbox.push(...real);
    return;
  }
  try {
    after(async () => {
      const results = await Promise.allSettled([ring(ctx, real), email(ctx, real)]);
      for (const r of results) if (r.status === "rejected") console.error("crm news:", r.reason);
      await deliverNews();
    });
  } catch (e) {
    console.error("crm news: not scheduled", e);
  }
}

const place = (e: CrmEvent) =>
  e.deal_id ? `deals/${e.deal_id}`
  : e.contact_id ? `contacts/${e.contact_id}`
  : e.company_id ? `companies/${e.company_id}`
  : "activities";

/** The bell is for what's meant for you: being tagged, or given something. */
async function ring(ctx: CrmContext, events: CrmEvent[]) {
  const rows = events
    .filter((e) => e.kind === "mentions" || e.kind === "assigned")
    .flatMap((e) =>
      e.to.map((id) => ({
        org_id: ctx.orgId,
        recipient_id: id!,
        actor_id: ctx.userId,
        type: e.kind === "mentions" ? "mention" : "assigned",
        // One link, to the record the event opens.
        deal_id: e.deal_id ?? null,
        contact_id: e.deal_id ? null : (e.contact_id ?? null),
        company_id: e.deal_id || e.contact_id ? null : (e.company_id ?? null),
        body: e.kind === "mentions" ? (e.note ?? "").slice(0, 140) : (e.bell ?? e.what),
      })),
    );
  if (rows.length === 0) return;
  const { error } = await ctx.db.from("notifications").insert(rows);
  if (error) throw new Error(`notifications not saved: ${error.message}`);
}

async function email(ctx: CrmContext, events: CrmEvent[]) {
  if (!emailConfigured()) return;
  const [people, actor, org, site] = await Promise.all([
    ctx.db.rpc("crm_email_recipients", {
      p_org: ctx.orgId,
      p_users: [...new Set(events.flatMap((e) => e.to as string[]))],
    }),
    ctx.db.from("profiles").select("full_name, email").eq("id", ctx.userId).maybeSingle(),
    ctx.db.from("organizations").select("name, slug").eq("id", ctx.orgId).single(),
    siteUrl(),
  ]);
  if (people.error) throw new Error(`recipients not read: ${people.error.message}`);
  if (org.error) throw new Error(`workspace not read: ${org.error.message}`);
  const base = `${site}/${org.data.slug}`;
  const common = {
    actor: displayName(actor.data),
    workspace: org.data.name,
    settingsUrl: `${base}/settings/notifications`,
  };
  await sendEmails(
    (people.data ?? []).flatMap((p) => {
      const news = events
        .filter((e) => e.to.includes(p.user_id) && wants(p, e.kind))
        .map((e) => ({ ...e, url: `${base}/crm/${place(e)}` }));
      if (news.length === 0) return [];
      const message =
        news.length === 1
          ? crmEmail({ ...common, news: news[0] })
          : crmDigestEmail({ ...common, news, homeUrl: `${base}/crm` });
      return [{ to: p.email, at: sendAt(p), ...message }];
    }),
  );
}
