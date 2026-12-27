import "server-only";

export type SendResult = "sent" | "off" | "failed";

/** Sending needs a Resend API key and a verified sender address. */
export function emailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
}

export async function sendEmail(message: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<SendResult> {
  if (!emailConfigured()) return "off";
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from: process.env.EMAIL_FROM, ...message, to: [message.to] }),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return "sent";
    console.error("sendEmail: Resend answered", res.status, await res.text());
  } catch (e) {
    console.error("sendEmail:", e);
  }
  return "failed";
}

const BATCH = 100; // the most Resend takes in one request

/**
 * Sends separate emails, so recipients don't see each other's address. With
 * `at`, Resend holds the email until then (30 days at most).
 */
export async function sendEmails(
  messages: { to: string; subject: string; html: string; text: string; at?: Date | null }[],
): Promise<SendResult> {
  if (!emailConfigured()) return "off";
  let result: SendResult = "sent";
  for (let i = 0; i < messages.length; i += BATCH) {
    try {
      const res = await fetch("https://api.resend.com/emails/batch", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
          // One bad address must not hold back the others.
          "x-batch-validation": "permissive",
        },
        body: JSON.stringify(
          messages
            .slice(i, i + BATCH)
            .map(({ at, ...m }) => ({
              from: process.env.EMAIL_FROM,
              ...m,
              to: [m.to],
              ...(at && { scheduled_at: at.toISOString() }),
            })),
        ),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) continue;
      console.error("sendEmails: Resend answered", res.status, await res.text());
    } catch (e) {
      console.error("sendEmails:", e);
    }
    result = "failed";
  }
  return result;
}
