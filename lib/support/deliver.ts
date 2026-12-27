import "server-only";
import type { workerClient } from "@/lib/api/auth";
import { sendAt } from "@/lib/email/hours";
import { emailConfigured, sendEmails } from "@/lib/email/send";
import { answerEmail, waitingEmail } from "@/lib/email/support-templates";

type Db = NonNullable<ReturnType<typeof workerClient>>;

/** To visitors about answers they didn't see, and to the team about visitors nobody answered. */
export async function supportEmails(db: Db, site: string | null): Promise<void> {
  // Where a link in the email would lead nowhere, it's better not sent.
  if (!emailConfigured() || !site) return;
  const { data: mails, error } = await db.rpc("take_support_emails", {});
  if (error) {
    // Before migration 0046.
    if (error.code !== "PGRST202") console.error("support emails:", error.message);
    return;
  }
  if (mails.length === 0) return;
  const sent: { id: string; upto: number }[] = [];
  const failed: string[] = [];
  await Promise.all(
    mails.map(async (m) => {
      if (m.for === "visitor") {
        const url = `${site}/m/${m.site_key}#k=${m.key}&c=${m.id}`;
        if ((await sendEmails([{ to: m.to, ...answerEmail({ site: m.site, url, messages: m.messages }) }])) === "sent") sent.push({ id: m.id, upto: m.upto });
        return;
      }
      if (m.people.length === 0) return;
      const base = `${m.app_url ?? site}/${m.slug}`;
      const email = waitingEmail({ who: m.who, text: m.text, site: m.site, workspace: m.workspace, url: `${base}/support?c=${m.id}`, settingsUrl: `${base}/settings/notifications` });
      if ((await sendEmails(m.people.map((p) => ({ to: p.email, ...email, at: sendAt(p) })))) === "failed") failed.push(m.id);
    }),
  );
  const { error: left } = await db.rpc("done_support_emails", { p_sent: sent, p_failed: failed });
  if (left) console.error("support emails:", left.message);
}
