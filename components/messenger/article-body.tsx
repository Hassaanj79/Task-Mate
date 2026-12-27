import { Fragment } from "react";
import type { ArticleBody } from "@/lib/support/types";

// An article as the editor saved it (Tiptap), drawn without the editor: visitors
// needn't load it. Only what's named here is shown, whatever the text holds.

type Mark = { type: string; attrs?: Record<string, unknown> };
type Node = { type?: string; text?: string; marks?: Mark[]; attrs?: Record<string, unknown>; content?: Node[] };

const safe = (href: unknown) => (typeof href === "string" && /^(https?:|mailto:|tel:)/i.test(href) ? href : null);

const spans = (n: Node) => {
  const span = (v: unknown) => (typeof v === "number" && v > 1 ? v : undefined);
  return { colSpan: span(n.attrs?.colspan), rowSpan: span(n.attrs?.rowspan) };
};

function Text({ node }: { node: Node }) {
  return (node.marks ?? []).reduce<React.ReactNode>((inner, m) => {
    if (m.type === "bold") return <strong>{inner}</strong>;
    if (m.type === "italic") return <em>{inner}</em>;
    if (m.type === "strike") return <s>{inner}</s>;
    if (m.type === "underline") return <u>{inner}</u>;
    if (m.type === "code") return <code>{inner}</code>;
    const href = m.type === "link" ? safe(m.attrs?.href) : null;
    return href ? <a href={href} target="_blank" rel="noopener noreferrer">{inner}</a> : inner;
  }, node.text ?? "");
}

function Nodes({ list }: { list?: Node[] }) {
  return list?.map((n, i) => <One key={i} node={n} />);
}

function One({ node: n }: { node: Node }) {
  const inside = <Nodes list={n.content} />;
  switch (n.type) {
    case "text":
      return <Text node={n} />;
    case "paragraph":
      return <p>{n.content?.length ? inside : <br />}</p>;
    case "heading":
      // The title of the article is the h1.
      return n.attrs?.level === 3 ? <h3>{inside}</h3> : <h2>{inside}</h2>;
    case "bulletList":
      return <ul>{inside}</ul>;
    case "orderedList":
      return <ol start={typeof n.attrs?.start === "number" ? n.attrs.start : undefined}>{inside}</ol>;
    case "listItem":
      return <li>{inside}</li>;
    case "blockquote":
      return <blockquote>{inside}</blockquote>;
    case "codeBlock":
      return <pre><code>{inside}</code></pre>;
    case "horizontalRule":
      return <hr />;
    case "hardBreak":
      return <br />;
    case "table":
      return <div className="overflow-x-auto"><table><tbody>{inside}</tbody></table></div>;
    case "tableRow":
      return <tr>{inside}</tr>;
    case "tableHeader":
      return <th {...spans(n)}>{inside}</th>;
    case "tableCell":
      return <td {...spans(n)}>{inside}</td>;
    case "image": {
      const src = safe(n.attrs?.src);
      // eslint-disable-next-line @next/next/no-img-element
      return src && <img src={src} alt={typeof n.attrs?.alt === "string" ? n.attrs.alt : ""} loading="lazy" className="my-3 h-auto max-w-full rounded-lg border" />;
    }
    default:
      return <Fragment>{inside}</Fragment>;
  }
}

export const ArticleText = ({ body }: { body: ArticleBody | null }) => (
  <div className="tm-rich max-w-none"><Nodes list={body?.content as Node[] | undefined} /></div>
);
