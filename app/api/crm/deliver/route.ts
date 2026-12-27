import { deliver } from "@/lib/email/crm-deliver";

/** The database calls this when workflows left emails to send. Anyone may: it only does what was due anyway. */
export async function POST() {
  try {
    await deliver();
  } catch (e) {
    console.error("crm outbox:", e);
  }
  return new Response(null, { status: 204 });
}
