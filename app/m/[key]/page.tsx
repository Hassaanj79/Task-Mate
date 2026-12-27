import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { MessengerApp } from "@/components/messenger/messenger";
import { publicClient } from "@/lib/api/auth";

// The chat of a website: in a frame there (public/messenger.js), or by itself
// from the link in an email.
type Props = { params: Promise<{ key: string }> };

export const metadata: Metadata = { title: "Chat", robots: { index: false }, referrer: "no-referrer" };
export const viewport: Viewport = { width: "device-width", initialScale: 1, interactiveWidget: "resizes-content" };

export default async function MessengerPage({ params }: Props) {
  const { key } = await params;
  const { data, error } = await publicClient().rpc("support_site", { p_site: key });
  if (error || data.state !== "on")
    return <p className="p-10 text-center text-sm text-muted-foreground">This chat isn&apos;t available right now.</p>;
  // Where the visitor roughly is, as Vercel sees it.
  const h = await headers();
  const city = h.get("x-vercel-ip-city");
  const where = { country: h.get("x-vercel-ip-country") ?? undefined, city: city ? decodeURIComponent(city) : undefined };
  return <MessengerApp site={key} config={data} where={where} />;
}
