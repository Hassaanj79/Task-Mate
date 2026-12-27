import "server-only";
import { after } from "next/server";
import { workerClient } from "@/lib/api/auth";
import { APP_NAME } from "@/lib/brand";
import { crmDigestEmail, crmEmail } from "@/lib/email/crm-templates";
import { sendAt, wants } from "@/lib/email/hours";
import { emailConfigured, sendEmails } from "@/lib/email/send";
import { siteUrl } from "@/lib/site-url";

// Emails of workflows and lead routing. The database leaves them in an outbox;
// they go out after any change made through the app or its API, and otherwise
// when the database's own clock calls /api/crm/deliver (migration 0033).

/** More than this for one person go together. */
const SEPARATE = 3;

export async function deliver(): Promise<void> {
  if (!emailConfigured()) return;
  const db = workerClient();
  if (!db) return;
  const { data: items, error } = await db.rpc("take_crm_outbox", {});
  if (error) {
    // Not there until the migration is applied.
    if (error.code !== "PGRST202") console.error("crm outbox:", error.message);
    return;
  }
  if (items.length === 0) return;
  const site = await siteUrl();
  const each = new Map<string, typeof items>();
  for (const i of items) {
    if (!i.email || !wants(i, i.kind)) continue;
    const key = `${i.org_id} ${i.email}`;
    each.set(key, [...(each.get(key) ?? []), i]);
  }
  const messages = [...each.values()].flatMap((mine) => {
    const [first] = mine;
    const base = `${site}/${first.slug}`;
    const common = { actor: APP_NAME, workspace: first.workspace, settingsUrl: `${base}/settings/notifications` };
    const news = mine.map((i) => ({
      what: i.what,
      title: i.title,
      note: i.note,
      url: i.section && i.record_id ? `${base}/crm/${i.section}/${i.record_id}` : `${base}/crm`,
      details: [["Set up in", i.source]] as [string, string][],
      why: i.kind === "assigned" ? "it's yours now" : "a workflow was set up to tell you",
    }));
    const to = { to: first.email!, at: sendAt(first) };
    return news.length > SEPARATE
      ? [{ ...to, ...crmDigestEmail({ ...common, news, homeUrl: `${base}/crm` }) }]
      : news.map((n) => ({ ...to, ...crmEmail({ ...common, news: n }) }));
  });
  // What fails stays in the outbox, to be tried again.
  if (messages.length > 0 && (await sendEmails(messages)) === "failed") return;
  const { error: left } = await db.rpc("done_crm_outbox", { p_ids: items.map((i) => i.id) });
  if (left) console.error("crm outbox:", left.message);
}

const planned = new WeakSet<object>();
/** Once per request, after the response. */
export function deliverSoon(request: object) {
  if (planned.has(request)) return;
  planned.add(request);
  try {
    after(() => deliver().catch((e) => console.error("crm outbox:", e)));
  } catch (e) {
    console.error("crm outbox: not scheduled", e);
  }
}
