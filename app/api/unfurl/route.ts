import { unfurl } from "@/lib/chat/unfurl";
import { createClient } from "@/lib/supabase/server";

/** What a link in a chat message leads to, for people who are signed in. */
export async function GET(request: Request) {
  const { data } = await (await createClient()).auth.getUser();
  if (!data.user) return Response.json({ error: "Sign in first." }, { status: 401 });
  const url = new URL(request.url).searchParams.get("url") ?? "";
  if (url.length > 2000 || !URL.canParse(url)) return Response.json({ error: "Not an address." }, { status: 400 });
  const preview = await unfurl(url);
  return Response.json(preview, { headers: { "Cache-Control": `private, max-age=${preview ? 86_400 : 600}` } });
}
