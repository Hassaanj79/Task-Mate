import { publicClient, workerClient } from "@/lib/api/auth";

/** Gives a visitor the address of a file in one of their own conversations. */
export async function POST(request: Request) {
  const { key, path, name } = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  if (typeof key !== "string" || typeof path !== "string") return new Response(null, { status: 400 });
  const { data: mine } = await publicClient().rpc("support_file_ok", { p_key: key, p_path: path });
  if (mine !== true) return new Response(null, { status: 404 });
  const { data } =
    (await workerClient()
      ?.storage.from("support-files")
      .createSignedUrl(path, 3600, typeof name === "string" ? { download: name.slice(0, 255) } : undefined)) ?? {};
  if (!data) return new Response(null, { status: 502 });
  return Response.json({ url: data.signedUrl }, { headers: { "Cache-Control": "no-store" } });
}
