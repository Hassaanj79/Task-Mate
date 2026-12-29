import { getSchema, type JSONContent } from "@tiptap/core";
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProsemirrorJSON } from "@tiptap/y-tiptap";
import { lexer, type Token, type Tokens } from "marked";
import * as Y from "yjs";
import { docExtensions } from "@/lib/docs/extensions";

// Turns Markdown into what a document is made of (lib/docs/extensions.ts).

type Mark = { type: string; attrs?: Record<string, unknown> };

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: "\u00a0" };
const plain = (s: string) => s.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name: string) => ENTITIES[name]);
const text = (s: string, marks: Mark[]): JSONContent[] =>
  s ? [{ type: "text", text: s, ...(marks.length && { marks }) }] : [];

function link(href: string, marks: Mark[]): Mark[] {
  if (!/^(https?:|mailto:|tel:)/i.test(href) || marks.some((m) => m.type === "link")) return marks;
  return [...marks, { type: "link", attrs: { href } }];
}

function inline(tokens: Token[] = [], marks: Mark[] = []): JSONContent[] {
  return tokens.flatMap((t): JSONContent[] => {
    const inside = (more: Mark[]) => inline((t as Tokens.Generic).tokens, more);
    switch (t.type) {
      case "strong":
        return inside([...marks, { type: "bold" }]);
      case "em":
        return inside([...marks, { type: "italic" }]);
      case "del":
        return inside([...marks, { type: "strike" }]);
      case "link":
        return inside(link(t.href, marks));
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
        return /^<br\s*\/?>$/i.test(t.raw.trim()) ? [{ type: "hardBreak" }] : text(t.raw, marks);
      case "escape":
        return text(t.text, marks);
      default: {
        const nested = (t as Tokens.Generic).tokens;
        return nested ? inline(nested, marks) : text(plain((t as Tokens.Text).text ?? t.raw).replace(/\n/g, " "), marks);
      }
    }
  });
}

const paragraph = (content: JSONContent[]): JSONContent => ({ type: "paragraph", ...(content.length && { content }) });

/** Lists and tables hold blocks that start with a paragraph. */
function item(tokens: Token[]): JSONContent[] {
  const inner = blocks(tokens);
  return inner[0]?.type === "paragraph" ? inner : [paragraph([]), ...inner];
}

function blocks(tokens: Token[]): JSONContent[] {
  return tokens.flatMap((t): JSONContent[] => {
    switch (t.type) {
      case "space":
      case "def":
      case "checkbox":
        return [];
      case "heading":
        return [{ type: "heading", attrs: { level: Math.min(t.depth, 3) }, content: inline(t.tokens) }];
      case "hr":
        return [{ type: "horizontalRule" }];
      case "code":
        return [{ type: "codeBlock", attrs: { language: t.lang || null }, content: text(t.text, []) }];
      case "blockquote": {
        const inner = blocks(t.tokens ?? []);
        return [{ type: "blockquote", content: inner.length ? inner : [paragraph([])] }];
      }
      case "list": {
        const list = t as Tokens.List;
        if (list.items.some((i) => i.task))
          return [
            {
              type: "taskList",
              content: list.items.map((i) => ({ type: "taskItem", attrs: { checked: !!i.checked }, content: item(i.tokens) })),
            },
          ];
        return [
          {
            type: list.ordered ? "orderedList" : "bulletList",
            ...(list.ordered && { attrs: { start: Number(list.start) || 1 } }),
            content: list.items.map((i) => ({ type: "listItem", content: item(i.tokens) })),
          },
        ];
      }
      case "table": {
        const table = t as Tokens.Table;
        const row = (type: string, cells: Tokens.TableCell[]): JSONContent => ({
          type: "tableRow",
          content: cells.map((c) => ({ type, content: [paragraph(inline(c.tokens))] })),
        });
        return [
          { type: "table", content: [row("tableHeader", table.header), ...table.rows.map((r) => row("tableCell", r))] },
        ];
      }
      case "html":
        return t.raw.trim() ? [paragraph(text(t.raw.trim(), []))] : [];
      default:
        return [paragraph(inline((t as Tokens.Generic).tokens ?? [t]))];
    }
  });
}

/** A new document's first change, and its text as the editor would save it. */
export function docFromMarkdown(markdown: string): { update: Uint8Array; content: JSONContent } {
  const content = blocks(lexer(markdown));
  const schema = getSchema(docExtensions([]));
  // Fills in defaults, and throws on what the editor couldn't open.
  const node = schema.nodeFromJSON({ type: "doc", content: content.length ? content : [paragraph([])] });
  node.check();
  const ydoc = new Y.Doc();
  const fragment = ydoc.getXmlFragment("default");
  prosemirrorJSONToYXmlFragment(schema, node.toJSON(), fragment);
  return { update: Y.encodeStateAsUpdate(ydoc), content: yXmlFragmentToProsemirrorJSON(fragment) as JSONContent };
}
