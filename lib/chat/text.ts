import { splitMentions } from "@/lib/crm/mentions";

// How a message is written and shown. It's saved as typed, with people as <@id>
// and everyone as <!all>, so a new name shows in old messages too.

type Named = { id: string; name: string };
export const EVERYONE = "everyone";
const ALL: Named = { id: "all", name: EVERYONE };
const TAG = /<@([0-9a-f-]{36})>|<!all>/g;

/** What's in the text box, as it's saved. */
export function encode(text: string, people: Named[]) {
  const mentions = new Set<string>();
  let all = false;
  const body = splitMentions(text, [...people, ALL])
    .map((part) => {
      if (!part.ids) return part.text;
      if (part.ids.includes(ALL.id)) {
        all = true;
        return "<!all>";
      }
      part.ids.forEach((id) => mentions.add(id));
      return part.ids.map((id) => `<@${id}>`).join(" ");
    })
    .join("");
  return { body: body.trim(), mentions: [...mentions], all };
}

/** Back to what someone would type; also for places that show only text. */
export const decode = (body: string, nameOf: (id: string) => string) =>
  body.replace(TAG, (_, id?: string) => `@${id ? nameOf(id) : EVERYONE}`);

export type Inline =
  | { type: "text" | "bold" | "italic" | "strike" | "code"; text: string }
  | { type: "link"; href: string }
  | { type: "mention"; id: string | null };
export type Block = { type: "text" | "quote"; lines: Inline[][] } | { type: "code"; text: string };

// Marks count only around whole words, so 2*3*4 and snake_case stay as they are.
const INLINE = new RegExp(
  [
    "`([^`\\n]+)`",
    "<@([0-9a-f-]{36})>|(<!all>)",
    "(https?:\\/\\/[^\\s<>\"]+)",
    "(?<![\\p{L}\\p{N}*])\\*{1,2}(?=\\S)([^*\\n]+?)(?<=\\S)\\*{1,2}(?![\\p{L}\\p{N}*])",
    "(?<![\\p{L}\\p{N}_])_(?=\\S)([^_\\n]+?)(?<=\\S)_(?![\\p{L}\\p{N}_])",
    "(?<![\\p{L}\\p{N}~])~{1,2}(?=\\S)([^~\\n]+?)(?<=\\S)~{1,2}(?![\\p{L}\\p{N}~])",
  ].join("|"),
  "gu",
);

function inline(line: string): Inline[] {
  const out: Inline[] = [];
  let done = 0;
  for (const m of line.matchAll(INLINE)) {
    let whole = m[0];
    const [, code, person, all, url, bold, italic, strike] = m;
    let part: Inline;
    if (code) part = { type: "code", text: code };
    else if (person || all) part = { type: "mention", id: person ?? null };
    else if (url) {
      // The full stop or bracket after an address isn't part of it.
      whole = trimUrl(url);
      part = { type: "link", href: whole };
    } else if (bold) part = { type: "bold", text: bold };
    else if (italic) part = { type: "italic", text: italic };
    else part = { type: "strike", text: strike };
    if (m.index > done) out.push({ type: "text", text: line.slice(done, m.index) });
    out.push(part);
    done = m.index + whole.length;
  }
  if (done < line.length) out.push({ type: "text", text: line.slice(done) });
  return out;
}

function trimUrl(url: string) {
  let u = url.replace(/[.,;:!?'*_~]+$/, "");
  while (u.endsWith(")") && u.split(")").length > u.split("(").length) u = u.slice(0, -1);
  return u;
}

export function parse(body: string): Block[] {
  const blocks: Block[] = [];
  body.split(/```/).forEach((piece, i, all) => {
    // An unclosed ``` is just text.
    if (i % 2 === 1 && i < all.length - 1) {
      const text = piece.replace(/^\n|\n$/g, "");
      if (text) blocks.push({ type: "code", text });
      return;
    }
    let lines = i % 2 === 1 ? "```" + piece : piece;
    // The line breaks around a block of code belong to it.
    if (i > 0 && i % 2 === 0) lines = lines.replace(/^\n/, "");
    if (i % 2 === 0 && i < all.length - 2) lines = lines.replace(/\n$/, "");
    if (!lines) return;
    for (const line of lines.split("\n")) {
      const quote = /^>\s?(.*)$/.exec(line);
      const type = quote ? "quote" : "text";
      const last = blocks.at(-1);
      const content = inline(quote ? quote[1] : line);
      if (last?.type === type) last.lines.push(content);
      else blocks.push({ type, lines: [content] });
    }
  });
  return blocks;
}

/** One to three emoji and nothing else, shown large. */
export const onlyEmoji = (body: string) =>
  /^(?:(?:\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|[\u{E0020}-\u{E007F}]|\u200D\p{Extended_Pictographic})*|\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3)\s*){1,3}$/u.test(
    body,
  );

export type AppLink = { kind: "task" | "deals" | "contacts" | "companies" | "docs"; id: string; href: string };
const UUID = "[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}";

/**
 * What a link to this workspace is about, to show it as a card. The app has more
 * than one address, so any counts: `href` always stays at the one that's open.
 */
export function appLink(href: string, slug: string): AppLink | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol) || !url.pathname.startsWith(`/${slug}/`)) return null;
  const path = url.pathname.slice(slug.length + 1);
  const task = url.searchParams.get("task");
  const local = url.pathname + url.search;
  if (path.startsWith("/projects/") && task && new RegExp(`^${UUID}$`).test(task)) return { kind: "task", id: task, href: local };
  const m = new RegExp(`^/(?:crm/(deals|contacts|companies)|(docs))/(${UUID})$`).exec(path);
  return m ? { kind: (m[1] ?? m[2]) as AppLink["kind"], id: m[3], href: local } : null;
}

const links = (body: string) =>
  parse(body)
    .flatMap((b) => (b.type === "code" ? [] : b.lines.flat()))
    .flatMap((p) => (p.type === "link" ? [p.href] : []));

/** Pages elsewhere, to show what they are. */
export const webLinks = (body: string, origin: string, slug: string): string[] =>
  [...new Set(links(body))].filter((href) => URL.canParse(href) && new URL(href).origin !== origin && !appLink(href, slug)).slice(0, 2);

export const appLinks = (body: string, slug: string): AppLink[] => {
  const found = links(body).flatMap((href) => appLink(href, slug) ?? []);
  return found.filter((l, i) => found.findIndex((x) => x.id === l.id) === i).slice(0, 4);
};
