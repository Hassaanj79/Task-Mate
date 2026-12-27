import { publicClient } from "@/lib/api/auth";

/** How a website's chat looks, for public/messenger.js to draw its button. It says only what every visitor sees. */
export async function GET(_: Request, { params }: { params: Promise<{ key: string }> }) {
  const { data, error } = await publicClient().rpc("support_site", { p_site: (await params).key });
  const headers = {
    "Access-Control-Allow-Origin": "*",
    // Changes in the settings show within a minute.
    "Cache-Control": error ? "no-store" : "public, max-age=30, s-maxage=30, stale-while-revalidate=300, stale-if-error=86400",
  };
  // Not "off": the website asks again in a moment.
  if (error) return Response.json({ state: "error" }, { status: 503, headers });
  if (data.state !== "on") return Response.json({ state: "off" }, { headers });
  const { name, color, side, domains, prompts } = data;
  return Response.json({ state: "on", name, color, side, domains, prompts }, { headers });
}
