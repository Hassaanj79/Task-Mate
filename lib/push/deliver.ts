import "server-only";
import { after } from "next/server";
import { generateRequestDetails, type RequestOptions } from "web-push";
import { workerClient } from "@/lib/api/auth";
import { missedEmail } from "@/lib/email/chat-templates";
import { sendAt } from "@/lib/email/hours";
import { emailConfigured, sendEmails } from "@/lib/email/send";
import { chatNews, newsOf, type News } from "@/lib/push/news";
import { supportEmails } from "@/lib/support/deliver";
import type { MissedMessage, PushItem } from "@/lib/push/types";
import { publicUrl } from "@/lib/site-url";

// Notifications for browsers, and emails about chat messages nobody read. The
// database keeps both in outboxes (migration 0045). They go out after a change
// made in the app, and otherwise when the database's clock calls /api/notify.

const NOT_THERE = "PGRST202";
type Db = NonNullable<ReturnType<typeof workerClient>>;

/** More than this for one person at once go together. */
const SEPARATE = 3;

export async function deliverNews(): Promise<void> {
  const db = workerClient();
  if (!db) return;
  const site = await publicUrl();
  for (const result of await Promise.allSettled([push(db, site), emails(db, site), supportEmails(db, site)]))
    if (result.status === "rejected") console.error("deliverNews:", result.reason);
}

/** After the response of a server action or route that may have made notifications. */
export function deliverNewsSoon() {
  try {
    after(deliverNews);
  } catch (e) {
    console.error("deliverNews: not scheduled", e);
  }
}

// -- Browsers -------------------------------------------------------------------

function vapid(site: string | null) {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return null;
  // Where the browser makers can find who sends too much. They refuse localhost.
  const subject = process.env.VAPID_SUBJECT || (site?.startsWith("https://") ? site : "https://getrepair.co");
  return { subject, publicKey, privateKey };
}

export function pushesFor(mine: PushItem[]): News[] {
  const all = mine.map((i) => {
    const { chat, task = null, ...rest } = i.about;
    // A reaction is about a message, but isn't one.
    return chat && i.type === "chat"
      ? chatNews(i.slug, {
          actor: i.actor ?? "Someone",
          why: i.why,
          body: i.body ?? "",
          chat: { ...chat, thread_id: chat.thread_id ?? null },
        })
      : newsOf(i.slug, { id: String(i.id), type: i.type, actor: i.actor, body: i.body, about: { ...rest, task, chat: chat && { ...chat, thread_id: chat.thread_id ?? null } } });
  });
  if (all.length <= SEPARATE) return all;
  const chat = mine.every((i) => i.type === "chat");
  return [
    {
      title: `${all.length} new ${chat ? "messages" : "notifications"}`,
      body: all.slice(-3).map((n) => n.title).join("\n"),
      url: `/${mine[0].slug}/${chat ? "chat" : "inbox"}`,
      tag: `many-${mine.at(-1)!.id}`,
    },
  ];
}

async function push(db: Db, site: string | null) {
  const keys = vapid(site);
  if (!keys) return;
  const { data: items, error } = await db.rpc("take_push_outbox", { p_app_url: site });
  if (error) {
    if (error.code !== NOT_THERE) console.error("push outbox:", error.message);
    return;
  }
  if (items.length === 0) return;
  // Which conversation a notification is about came later than the outbox.
  const about = items.filter((i) => !i.about.chat && Object.keys(i.about).length === 0).map((i) => i.id);
  if (about.length > 0) {
    const { data: found } = await db.rpc("support_of_pushes", { p_ids: about });
    for (const f of found ?? []) {
      const item = items.find((i) => i.id === f.id);
      if (item) item.about.support = { id: f.conversation_id, visitor: { name: f.name, email: null } };
    }
  }
  const each = Map.groupBy(items, (i) => `${i.user_id} ${i.slug}`);
  const done: number[] = [];
  const gone = new Set<string>();
  await Promise.all(
    [...each.values()].map(async (mine) => {
      const { devices } = mine[0];
      const results = await Promise.all(
        devices.flatMap((d) =>
          pushesFor(mine).map(async (news) => {
            const result = await toDevice(d, news, keys);
            if (result === "gone") gone.add(d.id);
            return result;
          }),
        ),
      );
      // Tried again only when it reached no device at all.
      if (!results.includes("failed") || results.includes("sent")) done.push(...mine.map((i) => i.id));
    }),
  );
  const { error: left } = await db.rpc("done_push_outbox", { p_ids: done, p_gone: [...gone] });
  if (left) console.error("push outbox:", left.message);
}

async function toDevice(
  d: PushItem["devices"][number],
  news: News,
  vapidDetails: RequestOptions["vapidDetails"],
): Promise<"sent" | "gone" | "failed"> {
  try {
    const payload = JSON.stringify({ ...news, title: news.title.slice(0, 120), body: news.body.slice(0, 400) });
    const { endpoint, method, headers, body } = generateRequestDetails(
      { endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } },
      payload,
      // Late news about work is still news, but not tomorrow.
      { vapidDetails, TTL: 6 * 60 * 60, urgency: "high" },
    );
    const res = await fetch(endpoint, {
      method,
      headers: headers as Record<string, string>,
      body: new Uint8Array(body!),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return "sent";
    // 403: it was made with keys the app no longer has.
    if ([403, 404, 410].includes(res.status)) return "gone";
    console.error("push:", res.status, (await res.text()).slice(0, 200));
  } catch (e) {
    console.error("push:", e);
  }
  return "failed";
}

// -- Emails ---------------------------------------------------------------------

async function emails(db: Db, site: string | null) {
  if (!emailConfigured()) return;
  const { data: items, error } = await db.rpc("take_chat_emails", {});
  if (error) {
    if (error.code !== NOT_THERE) console.error("chat emails:", error.message);
    return;
  }
  const messages: Parameters<typeof sendEmails>[0] = [];
  const sent: number[] = [];
  for (const mine of Map.groupBy(items, (i) => `${i.user_id} ${i.org_id}`).values()) {
    const [first] = mine;
    const ids = mine.map((i) => i.id);
    const later = sendAt(first);
    if (later) {
      // Kept here rather than at Resend: once it's read, it needn't be sent.
      const { error } = await db.rpc("hold_chat_emails", { p_ids: ids, p_until: later.toISOString() });
      if (error) console.error("chat emails:", error.message);
      continue;
    }
    const base = first.app_url ?? site;
    if (!base) continue;
    sent.push(...ids);
    if (first.email) messages.push({ to: first.email, ...emailFor(base, mine) });
  }
  if (sent.length === 0) return;
  // What fails stays in the outbox, to be tried again.
  if (messages.length > 0 && (await sendEmails(messages)) === "failed") return;
  const { error: left } = await db.rpc("done_chat_emails", { p_ids: sent });
  if (left) console.error("chat emails:", left.message);
}

const emailFor = (site: string, mine: MissedMessage[]) => {
  const base = `${site}/${mine[0].slug}`;
  return missedEmail({
    workspace: mine[0].workspace,
    settingsUrl: `${base}/settings/notifications`,
    chatUrl: `${base}/chat`,
    messages: mine.map((m) => ({
      author: m.author,
      mention: m.why === "mention",
      channel: m.kind === "dm" ? null : m.channel,
      body: m.body,
      url: `${base}/chat/${m.channel_id}?${m.thread_id ? `thread=${m.thread_id}&` : ""}m=${m.message_id}`,
    })),
  });
};
