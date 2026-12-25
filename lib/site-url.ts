import "server-only";
import { headers } from "next/headers";

/** The address this request came in on. */
export async function requestOrigin(): Promise<string> {
  const h = await headers();
  const origin = h.get("origin");
  if (origin && origin !== "null") return origin;
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const local = /^(localhost|127\.0\.0\.1)(:|$)/.test(host);
  const proto = h.get("x-forwarded-proto") ?? (local ? "http" : "https");
  return `${proto}://${host}`;
}

/**
 * The app's public address, for links that leave the browser (emails, API).
 * A localhost setting left over from development is ignored when deployed.
 */
export async function siteUrl(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "");
  const current = await requestOrigin();
  if (configured && (!configured.includes("//localhost") || current.includes("//localhost")))
    return configured;
  return current;
}
