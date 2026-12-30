import { readerClient } from "@/lib/api/auth";
import { handoffZip, readLink } from "@/lib/design/handoff";

const say = (status: number, text: string) => new Response(`${text}\n`, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

/** The package of a design, for whoever has the link: no sign-in, so an agent can fetch it. */
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const link = readLink((await params).token);
  if (!link) return say(404, "This link isn't right. Copy it again from the design in Task Mate.");
  if (link.until < Date.now()) return say(410, "This link has ended. Make a new one with Hand off on the design in Task Mate.");
  const zip = await handoffZip(readerClient(link.user), link.design, link.version, process.env.NEXT_PUBLIC_SITE_URL ?? new URL(request.url).origin);
  if (!zip) return say(404, "This design isn't there any more, or whoever made the link lost access to it.");
  // In pieces: a whole answer may only be 4.5 MB on Vercel.
  let at = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (at >= zip.data.length) return controller.close();
      controller.enqueue(zip.data.subarray(at, (at += 65_536)));
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${zip.name}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}
