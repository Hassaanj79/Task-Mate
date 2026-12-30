import { getSchema, type JSONContent } from "@tiptap/core";
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProsemirrorJSON } from "@tiptap/y-tiptap";
import { lexer, type Token, type Tokens } from "marked";
import * as Y from "yjs";
import { docExtensions } from "@/lib/docs/extensions";

// Turns Markdown into what a document is made of (lib/docs/extensions.ts), and
// back. Markdown says less than a document can hold, so:
// - pictures and mentions are written as links to image:… and mention:…, which
//   only work for those the document has already;
// - a change to the Markdown only touches the blocks it changes (reviseDoc).

type Mark = { type: string; attrs?: Record<string, unknown> };

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: "\u00a0" };
const plain = (s: string) => s.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name: string) => ENTITIES[name]);
/** Pictures and mentions a document has, by how the Markdown names them. */
type Kept = Map<string, JSONContent>;
const NONE: Kept = new Map();
const TAGS: Record<string, string> = { u: "underline", mark: "highlight", strong: "bold", em: "italic", s: "strike" };

const text = (s: string, marks: Mark[]): JSONContent[] =>
  s ? [{ type: "text", text: s, ...(marks.length && { marks }) }] : [];

function link(href: string, marks: Mark[]): Mark[] {
  if (!/^(https?:|mailto:|tel:)/i.test(href) || marks.some((m) => m.type === "link")) return marks;
  return [...marks, { type: "link", attrs: { href } }];
}

/** Next to each other and looking the same, texts are one. */
function join(nodes: JSONContent[]): JSONContent[] {
  const out: JSONContent[] = [];
  for (const n of nodes) {
    const last = out.at(-1);
    if (n.type === "text" && last?.type === "text" && JSON.stringify(last.marks) === JSON.stringify(n.marks))
      out[out.length - 1] = { ...last, text: last.text! + n.text };
    else out.push(n);
  }
  return out;
}

function inline(tokens: Token[] = [], kept: Kept, marks: Mark[] = []): JSONContent[] {
  // Opened by a tag such as <u>, until it is closed.
  let open: Mark[] = [];
  const out: JSONContent[] = [];
  for (const t of tokens) {
    const tag = t.type === "html" && /^<(\/?)(u|mark|strong|em|s)(?: data-color="(#[0-9a-f]{3,8})")?>$/i.exec(t.raw.trim());
    if (!tag) {
      out.push(...one(t, kept, [...marks, ...open]));
      continue;
    }
    const type = TAGS[tag[2].toLowerCase()];
    if (tag[1]) open = open.filter((m) => m.type !== type);
    else if (![...marks, ...open].some((m) => m.type === type))
      open = [...open, { type, ...(type === "highlight" && { attrs: { color: tag[3] ?? "#fde68a" } }) }];
  }
  return join(out);
}

function one(t: Token, kept: Kept, marks: Mark[]): JSONContent[] {
  const inside = (more: Mark[]) => inline((t as Tokens.Generic).tokens, kept, more);
  switch (t.type) {
    case "strong":
      return inside([...marks, { type: "bold" }]);
    case "em":
      return inside([...marks, { type: "italic" }]);
    case "del":
      return inside([...marks, { type: "strike" }]);
    case "link": {
      const mention = kept.get(t.href);
      return mention ? [mention] : inside(link(t.href, marks));
    }
    // Shown as a link: a picture from elsewhere would tell its server who reads the document.
    case "image":
      return text(plain(t.text) || t.href, link(t.href, marks));
    // Code can't be bold or a link here.
    case "codespan":
      return text(t.text, [{ type: "code" }]);
    case "br":
      return [{ type: "hardBreak" }];
    case "checkbox":
      return [];
    case "html":
      return /^<br\s*\/?>$/i.test(t.raw.trim()) ? [{ type: "hardBreak" }] : /^<!--/.test(t.raw) ? [] : text(t.raw, marks);
    case "escape":
      return text(t.text, marks);
    default: {
      const nested = (t as Tokens.Generic).tokens;
      return nested ? inline(nested, kept, marks) : text(plain((t as Tokens.Text).text ?? t.raw).replace(/\n/g, " "), marks);
    }
  }
}

const paragraph = (content: JSONContent[]): JSONContent => ({ type: "paragraph", ...(content.length && { content }) });

/** A paragraph, or several blocks when it holds pictures. */
function paragraphs(tokens: Token[], kept: Kept): JSONContent[] {
  const out: JSONContent[] = [];
  let rest: Token[] = [];
  const flush = () => {
    const content = inline(rest, kept);
    if (content.some((n) => n.type !== "text" || n.text!.trim())) out.push(paragraph(content));
    rest = [];
  };
  for (const t of tokens) {
    const picture = t.type === "image" && kept.get(t.href);
    if (!picture) rest.push(t);
    else {
      flush();
      out.push(picture);
    }
  }
  flush();
  // Written as &nbsp; so that it isn't lost.
  return out.length ? out : [paragraph([])];
}

/** Lists and tables hold blocks that start with a paragraph. */
function item(tokens: Token[], kept: Kept): JSONContent[] {
  const inner = blocks(tokens, kept);
  return inner[0]?.type === "paragraph" ? inner : [paragraph([]), ...inner];
}

function blocks(tokens: Token[], kept: Kept): JSONContent[] {
  return tokens.flatMap((t): JSONContent[] => {
    switch (t.type) {
      case "space":
      case "def":
      case "checkbox":
        return [];
      case "heading":
        return [{ type: "heading", attrs: { level: Math.min(t.depth, 3) }, content: inline(t.tokens, kept) }];
      case "hr":
        return [{ type: "horizontalRule" }];
      case "code":
        return [{ type: "codeBlock", attrs: { language: t.lang || null }, content: text(t.text, []) }];
      case "blockquote": {
        const inner = blocks(t.tokens ?? [], kept);
        return [{ type: "blockquote", content: inner.length ? inner : [paragraph([])] }];
      }
      case "list": {
        const list = t as Tokens.List;
        if (list.items.some((i) => i.task))
          return [
            {
              type: "taskList",
              content: list.items.map((i) => ({ type: "taskItem", attrs: { checked: !!i.checked }, content: item(i.tokens, kept) })),
            },
          ];
        return [
          {
            type: list.ordered ? "orderedList" : "bulletList",
            ...(list.ordered && { attrs: { start: Number(list.start) || 1 } }),
            content: list.items.map((i) => ({ type: "listItem", content: item(i.tokens, kept) })),
          },
        ];
      }
      case "table": {
        const table = t as Tokens.Table;
        const row = (type: string, cells: Tokens.TableCell[]): JSONContent => ({
          type: "tableRow",
          content: cells.map((c) => ({ type, content: [paragraph(inline(c.tokens, kept))] })),
        });
        return [
          { type: "table", content: [row("tableHeader", table.header), ...table.rows.map((r) => row("tableCell", r))] },
        ];
      }
      case "html":
        // Comments keep two lists apart.
        if (/^\s*(<!--[\s\S]*?-->\s*)*$/.test(t.raw)) return [];
        if (/^\s*(<br\s*\/?>\s*)+$/i.test(t.raw))
          return [paragraph(Array.from(t.raw.matchAll(/<br/gi), () => ({ type: "hardBreak" })))];
        return [paragraph(text(t.raw.trim(), []))];
      default:
        return paragraphs((t as Tokens.Generic).tokens ?? [t], kept);
    }
  });
}

const schema = () => getSchema(docExtensions([]));

/** What the editor would make of it. Fills in defaults, and throws on what it couldn't open. */
function parse(markdown: string, kept: Kept): JSONContent[] {
  const content = blocks(lexer(markdown), kept);
  const node = schema().nodeFromJSON({ type: "doc", content: content.length ? content : [paragraph([])] });
  node.check();
  return (node.toJSON() as JSONContent).content!;
}

// ---- And back ----

const LETTER = /[\p{L}\p{N}]/u;

const escape = (s: string) =>
  s
    .replace(/\s*\n\s*/g, " ")
    .replace(/[\\`*[\]~]/g, "\\$&")
    // Inside a word they mean nothing.
    .replace(/_/g, (_, at: number, all: string) => (LETTER.test(all[at - 1] ?? "") && LETTER.test(all[at + 1] ?? "") ? "_" : "\\_"))
    .replace(/<(?=[a-z/!?])/gi, "\\<")
    .replace(/&(?=#?\w+;)/g, "&amp;")
    .replace(/\u00a0/g, "&nbsp;");
/** What would start a heading, list, quote or line. */
const escapeStart = (s: string) =>
  s.replace(/^\s+/, "").replace(/^(#{1,6}(?=\s|$)|>|[-+](?=\s|$)|-{2,}|=+(?=\s*$))/, "\\$1").replace(/^(\d+)([.)])(?=\s|$)/, "$1\\$2");
const address = (href: string) => (/[\s()<>]/.test(href) ? `<${href.replace(/[<>\n]/g, encodeURIComponent)}>` : href);

const pictureKey = (n: JSONContent) => `image:${n.attrs?.path ?? n.attrs?.src ?? ""}`;
const mentionKey = (n: JSONContent) => `mention:${n.attrs?.id ?? ""}`;

function writeInline(nodes: JSONContent[] = []): string {
  let out = "";
  join(nodes).forEach((n, i, all) => {
    if (n.type === "hardBreak") out += "<br>";
    else if (n.type === "mention") out += `[@${escape(n.attrs?.label ?? "someone")}](${mentionKey(n)})`;
    else if (n.type === "text") {
      const marks = new Map((n.marks ?? []).map((m) => [m.type, m.attrs ?? {}]));
      if (marks.has("code")) {
        const longest = Math.max(0, ...Array.from(n.text!.matchAll(/`+/g), (m) => m[0].length));
        const fence = "`".repeat(longest + 1);
        const pad = /^`|`$|^\s.*\S.*\s$/.test(n.text!) ? " " : "";
        out += fence + pad + n.text + pad + fence;
        return;
      }
      // Spaces at the ends go outside, or ** wouldn't count.
      const [, before, inner, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(n.text!)!;
      if (!inner) {
        out += escape(n.text!);
        return;
      }
      let s = escape(inner);
      const left = before ? " " : (out.at(-1) ?? " ");
      const next = all[i + 1];
      const right = after || !next ? " " : next.type === "text" && !next.marks?.length ? next.text![0] : "*";
      const plainEdge = (c: string) => /\s/.test(c) || LETTER.test(c);
      // Where ** would be read differently, tags say the same.
      const tags =
        /[*~_>]/.test(left) || right === "*" || (LETTER.test(left) && !LETTER.test(s[0])) || (LETTER.test(right) && !LETTER.test(s.at(-1)!)) ||
        (!plainEdge(left) && !LETTER.test(s[0])) || (LETTER.test(left) && marks.has("link"));
      const wrap = (type: string, sign: string, tag: string) => {
        if (marks.has(type)) s = tags ? `<${tag}>${s}</${tag}>` : sign + s + sign;
      };
      wrap("strike", "~~", "s");
      wrap("italic", "*", "em");
      wrap("bold", "**", "strong");
      if (marks.has("underline")) s = `<u>${s}</u>`;
      const color = marks.get("highlight");
      if (color) s = `<mark${color.color ? ` data-color="${color.color}"` : ""}>${s}</mark>`;
      const to = marks.get("link");
      if (to?.href) s = `[${s}](${address(String(to.href))})`;
      out += escape(before) + s + escape(after);
    }
  });
  return out;
}

const isList = (n?: JSONContent) => /^(bullet|ordered|task)List$/.test(n?.type ?? "");
const indent = (s: string, first: string) => first + s.replace(/\n(?=[^\n])/g, "\n" + " ".repeat(first.length));

function writeBlocks(nodes: JSONContent[] = []): string {
  return nodes.reduce((out, n, i) => {
    if (i === 0) return writeBlock(n);
    return `${out}\n\n${isList(n) && isList(nodes[i - 1]) ? "<!-- -->\n\n" : ""}${writeBlock(n)}`;
  }, "");
}

/** Everything in a cell on one line. */
const writeCell = (n: JSONContent): string =>
  (n.content ?? [])
    .map((b) => (b.type === "image" ? writeBlock(b) : b.content?.some((c) => c.type === "text" || c.type === "mention" || c.type === "hardBreak") ? writeInline(b.content) : writeCell(b)))
    .join("<br>");

function writeBlock(n: JSONContent): string {
  switch (n.type) {
    case "paragraph":
      return escapeStart(writeInline(n.content)) || "&nbsp;";
    case "heading":
      return `${"#".repeat(n.attrs?.level ?? 1)} ${writeInline(n.content).trim()}`.trim();
    case "horizontalRule":
      return "---";
    case "image":
      return `![${escape(n.attrs?.alt ?? "")}](${address(pictureKey(n))})`;
    case "codeBlock": {
      const code = (n.content ?? []).map((c) => c.text ?? "").join("");
      const fence = "`".repeat(Math.max(3, ...Array.from(code.matchAll(/`+/g), (m) => m[0].length + 1)));
      return `${fence}${n.attrs?.language ?? ""}\n${code}\n${fence}`;
    }
    case "blockquote":
      return writeBlocks(n.content).replace(/^/gm, "> ").replace(/^> $/gm, ">");
    case "bulletList":
    case "orderedList":
    case "taskList":
      return (n.content ?? [])
        .map((li, i) => {
          const first =
            n.type === "orderedList" ? `${(n.attrs?.start ?? 1) + i}. ` : n.type === "taskList" ? `- [${li.attrs?.checked ? "x" : " "}] ` : "- ";
          const [head, ...rest] = li.content ?? [];
          const body = writeBlock(head ?? paragraph([]));
          const more = writeBlocks(rest);
          const text = more ? body + (isList(rest[0]) ? "\n" : "\n\n") + more : body;
          // What hangs under a checkbox lines up with the box.
          return n.type === "taskList" ? indent(first.slice(2) + text, "- ") : indent(text, first);
        })
        .join("\n");
    case "table": {
      const rows = (n.content ?? []).map((r) =>
        (r.content ?? []).flatMap((c) => [
          writeCell(c).replace(/\|/g, "\\|"),
          ...Array.from({ length: (c.attrs?.colspan ?? 1) - 1 }, () => ""),
        ]),
      );
      const width = Math.max(1, ...rows.map((r) => r.length));
      const line = (cells: string[]) => `| ${Array.from({ length: width }, (_, i) => cells[i] ?? "").join(" | ")} |`;
      return [line(rows[0] ?? []), `|${" --- |".repeat(width)}`, ...rows.slice(1).map(line)].join("\n");
    }
    default:
      return writeBlocks(n.content);
  }
}

// ---- Documents ----

const FRAGMENT = "default";
const jsonOf = (ydoc: Y.Doc) => yXmlFragmentToProsemirrorJSON(ydoc.getXmlFragment(FRAGMENT)) as JSONContent;

/** A new document's first change, and its text as the editor would save it. */
export function docFromMarkdown(markdown: string): { update: Uint8Array; content: JSONContent } {
  const ydoc = new Y.Doc();
  prosemirrorJSONToYXmlFragment(schema(), { type: "doc", content: parse(markdown, NONE) }, ydoc.getXmlFragment(FRAGMENT));
  return { update: Y.encodeStateAsUpdate(ydoc), content: jsonOf(ydoc) };
}

/** A document from its changes. */
export function openDoc(updates: Uint8Array[]): Y.Doc {
  const ydoc = new Y.Doc();
  ydoc.transact(() => updates.forEach((u) => Y.applyUpdate(ydoc, u)));
  return ydoc;
}
export const docContent = jsonOf;
export const docMarkdown = (ydoc: Y.Doc) => writeBlocks(jsonOf(ydoc).content);

function keptIn(nodes: JSONContent[] = [], kept: Kept = new Map()): Kept {
  for (const n of nodes) {
    if (n.type === "image") kept.set(pictureKey(n), n);
    if (n.type === "mention") kept.set(mentionKey(n), n);
    keptIn(n.content, kept);
  }
  return kept;
}

/** Which of `b` is which of `a`, in order: pairs of the longest run they share. */
function same(a: string[], b: string[]): [number, number][] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const pairs: [number, number][] = Array.from({ length: start }, (_, i) => [i, i]);
  const [n, m] = [a.length - start - end, b.length - start - end];
  // Both almost entirely different, and huge: not worth the memory.
  if (n * m <= 4_000_000) {
    const best = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        best[i][j] = a[start + i] === b[start + j] ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
    for (let i = 0, j = 0; i < n && j < m; )
      if (a[start + i] === b[start + j]) pairs.push([start + i++, start + j++]);
      else if (best[i + 1][j] >= best[i][j + 1]) i++;
      else j++;
  }
  for (let k = end; k > 0; k--) pairs.push([a.length - k, b.length - k]);
  return pairs;
}

/** A changed block keeps what Markdown can't say: alignment and column widths. */
function carry(old: JSONContent, now: JSONContent): JSONContent {
  if (old.type !== now.type) return now;
  const attrs = { ...now.attrs };
  for (const k of ["textAlign", "colwidth"]) if (old.attrs?.[k] != null) attrs[k] = old.attrs[k];
  const [a, b] = [old.content ?? [], now.content ?? []];
  return {
    ...now,
    ...(Object.keys(attrs).length && { attrs }),
    ...(now.content && { content: a.length === b.length ? b.map((c, i) => carry(a[i], c)) : b }),
  };
}

/** Makes the document say this Markdown, and returns the change; null when nothing is different. */
export function reviseDoc(ydoc: Y.Doc, markdown: string): Uint8Array | null {
  const old = jsonOf(ydoc).content ?? [];
  const kept = keptIn(old);
  const now = parse(markdown, kept);
  // As it reads after a round trip, so what looks the same is recognized.
  const pairs = same(
    old.map((n) => writeBlocks(parse(writeBlock(n), kept))),
    now.map(writeBlock),
  );
  const next: JSONContent[] = [];
  let [i, j] = [0, 0];
  for (const [a, b] of [...pairs, [old.length, now.length]]) {
    const changed = now.slice(j, b);
    next.push(...(changed.length === a - i ? changed.map((n, k) => carry(old[i + k], n)) : changed));
    if (a < old.length) next.push(old[a]);
    [i, j] = [a + 1, b + 1];
  }
  const before = Y.encodeStateVector(ydoc);
  const was = JSON.stringify(jsonOf(ydoc));
  prosemirrorJSONToYXmlFragment(schema(), { type: "doc", content: next }, ydoc.getXmlFragment(FRAGMENT));
  return JSON.stringify(jsonOf(ydoc)) === was ? null : Y.encodeStateAsUpdate(ydoc, before);
}
