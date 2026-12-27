/** "https://www.Example.com/shop" as example.com; null when it isn't a website. */
export function cleanDomain(typed: string): string | null {
  const text = typed.trim().toLowerCase();
  if (!text) return null;
  try {
    const { hostname } = new URL(/^https?:\/\//.test(text) ? text : `https://${text}`);
    const host = hostname.replace(/^www\./, "");
    return /^([a-z0-9-]+\.)+[a-z0-9-]{2,}$/.test(host) ? host : null;
  } catch {
    return null;
  }
}

/** Whether a page there may show the chat. One's own computer always may, to try it out. */
export function mayShow(domains: string[], origin: string): boolean {
  if (domains.length === 0) return true;
  if (!URL.canParse(origin)) return false;
  const host = new URL(origin).hostname;
  if (host === "localhost" || host === "127.0.0.1") return true;
  return domains.some((d) => host === d || host.endsWith(`.${d}`));
}
