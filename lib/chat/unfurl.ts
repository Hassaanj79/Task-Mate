import "server-only";
import { lookup } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";

// What a link in a chat message leads to: its title, a line about it and a
// picture. The address comes from users, so it must not reach anything inside
// the network this server runs in: every address a name stands for is checked
// at the moment of connecting, on every redirect.

export type Preview = { url: string; site: string; title: string; text: string; image: string | null };

const inside = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const)
  inside.addSubnet(net, bits, "ipv4");
// Of IPv6 only what is given out to the public internet (2000::/3) is outside,
// less the parts of it that lead back to IPv4 addresses.
const publicV6 = new BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) inside.addSubnet(net, bits, "ipv6");

export function isOutside(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return !inside.check(ip, "ipv4");
  return family === 6 && publicV6.check(ip, "ipv6") && !inside.check(ip, "ipv6");
}

const outsideOnly: LookupFunction = (host, options, done) =>
  lookup(host, { ...options, all: true }, (error, found) => {
    if (error) return done(error, "", 0);
    if (found.length === 0 || !found.every((a) => isOutside(a.address))) return done(new Error("not a public address"), "", 0);
    if (options.all) done(null, found);
    else done(null, found[0].address, found[0].family);
  });

const MOST = 512 * 1024;
const LASTS = 5_000;
type Page = { url: URL; type: string; html: string };

function get(url: URL, signal: AbortSignal): Promise<Page | URL> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!/^https?:$/.test(url.protocol) || url.port || url.username || url.password) throw new Error("not a web address");
  // A bare address isn't looked up, so it's checked here.
  if (isIP(host) && !isOutside(host)) throw new Error("not a public address");
  const by = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const request = by.get(
      url,
      {
        // Not the shared agent, which could hold a connection made without the check.
        agent: new by.Agent({ keepAlive: false }),
        lookup: outsideOnly,
        signal,
        headers: {
          "user-agent": "Mozilla/5.0 (compatible; LinkPreview/1.0)",
          accept: "text/html,application/xhtml+xml,image/*;q=0.8",
          "accept-language": "en",
          "accept-encoding": "identity",
        },
      },
      (res) => {
        const { statusCode = 0, headers } = res;
        const type = (headers["content-type"] ?? "").toLowerCase();
        const stop = (result: Page | URL | Error) => {
          res.destroy();
          if (result instanceof Error) reject(result);
          else resolve(result);
        };
        if (statusCode >= 300 && statusCode < 400 && headers.location)
          return stop(URL.canParse(headers.location, url) ? new URL(headers.location, url) : new Error("bad redirect"));
        if (statusCode !== 200) return stop(new Error(`answered ${statusCode}`));
        if (type.startsWith("image/")) return stop({ url, type, html: "" });
        if (!/^(text\/html|application\/xhtml\+xml)/.test(type)) return stop(new Error(`is ${type}`));
        const parts: Buffer[] = [];
        let size = 0;
        const page = () => ({ url, type, html: new TextDecoder(charset(type)).decode(Buffer.concat(parts)) });
        res.on("data", (part: Buffer) => {
          parts.push(part);
          size += part.length;
          // What describes a page is at its start.
          if (size > MOST) stop(page());
        });
        res.on("end", () => resolve(page()));
        res.on("error", reject);
      },
    );
    request.on("error", reject);
  });
}

function charset(type: string) {
  const named = /charset="?([\w-]+)/.exec(type)?.[1] ?? "utf-8";
  try {
    return new TextDecoder(named).encoding;
  } catch {
    return "utf-8";
  }
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”" };
const plain = (s: string) =>
  s
    .replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w+));/gi, (all, dec, hex, name) => {
      const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : 0;
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : (ENTITIES[name?.toLowerCase()] ?? all);
    })
    .replace(/\s+/g, " ")
    .trim();

export function describe({ url, html }: Pick<Page, "url" | "html">): Preview | null {
  const meta = new Map<string, string>();
  for (const [tag] of html.matchAll(/<meta\s[^>]{1,4000}>/gi)) {
    const name = /\s(?:property|name)\s*=\s*["']?([\w:.-]+)/i.exec(tag)?.[1].toLowerCase();
    const content = /\scontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    if (name && content && !meta.has(name)) meta.set(name, plain(content[1] ?? content[2]));
  }
  const first = (...names: string[]) => names.map((n) => meta.get(n)).find(Boolean) ?? "";
  const title = first("og:title", "twitter:title") || plain(/<title[^>]*>([^<]{1,1000})/i.exec(html)?.[1] ?? "");
  if (!title) return null;
  const picture = first("og:image:secure_url", "og:image", "og:image:url", "twitter:image");
  const image = picture && URL.canParse(picture, url) ? new URL(picture, url) : null;
  return {
    url: url.href,
    site: (first("og:site_name") || url.hostname.replace(/^www\./, "")).slice(0, 80),
    title: title.slice(0, 200),
    text: first("og:description", "twitter:description", "description").slice(0, 300),
    image: image?.protocol === "https:" ? image.href : null,
  };
}

async function fetchPreview(address: string): Promise<Preview | null> {
  const signal = AbortSignal.timeout(LASTS);
  let url = new URL(address);
  for (let hop = 0; hop < 4; hop++) {
    const got = await get(url, signal);
    if (got instanceof URL) {
      url = got;
      continue;
    }
    if (!got.type.startsWith("image/")) return describe(got);
    // Only kinds every browser shows, and none that can hold a script.
    if (!/^image\/(png|jpe?g|gif|webp|avif)/.test(got.type) || got.url.protocol !== "https:") return null;
    return { url: got.url.href, site: got.url.hostname.replace(/^www\./, ""), title: "", text: "", image: got.url.href };
  }
  return null;
}

// Everyone in a channel asks for the same page.
const known = new Map<string, { at: number; preview: Promise<Preview | null> }>();
const HOUR = 60 * 60_000;

export function unfurl(address: string): Promise<Preview | null> {
  const had = known.get(address);
  if (had && Date.now() - had.at < HOUR) return had.preview;
  // Links that lead nowhere, or to a page that doesn't want this, are common.
  const preview = fetchPreview(address).catch(() => null);
  known.set(address, { at: Date.now(), preview });
  if (known.size > 500) known.delete(known.keys().next().value!);
  return preview;
}
