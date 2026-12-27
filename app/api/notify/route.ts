import { deliverNews } from "@/lib/push/deliver";

/**
 * Browsers call this after a chat message, and the database's clock when
 * something still waits. Anyone may: it only does what was due anyway.
 */
export async function POST() {
  await deliverNews();
  return new Response(null, { status: 204 });
}
