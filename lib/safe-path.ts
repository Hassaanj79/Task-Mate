// Only allow same-site relative redirects (block "//evil.com", "https://...",
// and backslash or control-character tricks) so a crafted ?redirect= can't
// bounce users off-site.
export function safePath(p: unknown, fallback = "/"): string {
  if (typeof p !== "string") return fallback;
  if (!p.startsWith("/") || p.startsWith("//") || /[\\\x00-\x1f]/.test(p)) return fallback;
  return p;
}

/**
 * Where an email link leads after confirming. Supabase fills in the full
 * address the app asked for, usually /auth/callback?next=…; only the path is
 * used, so the result always stays on this site.
 */
export function pathFromEmailLink(next: unknown): string {
  if (typeof next !== "string" || !next) return "/";
  let url: URL;
  try {
    url = new URL(next, "http://localhost");
  } catch {
    return "/";
  }
  if (url.pathname === "/auth/callback") return safePath(url.searchParams.get("next"));
  return safePath(url.pathname + url.search);
}
