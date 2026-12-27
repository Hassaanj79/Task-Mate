import { parse } from "@/lib/chat/text";

// Links to help articles in what someone wrote, shown as a card with the title.

type Linked = { id: string; source_url?: string | null };
const plain = (url: string) => url.replace(/[?#].*$/, "").replace(/\/+$/, "");

/** The article an address leads to: on the company's website, or its page here. */
export function articleAt<A extends Linked>(href: string, articles: A[], origin: string): A | null {
  const url = plain(href);
  const id = url.startsWith(`${origin}/h/`) ? url.split("/").at(-1) : null;
  return articles.find((a) => a.id === id || (!!a.source_url && plain(a.source_url) === url)) ?? null;
}

/** Takes out the lines that are only a link to an article; those in code stay. */
export function liftArticles<A extends Linked>(body: string, articles: A[], origin: string): { text: string; links: string[] } {
  const links: string[] = [];
  let code = false;
  const kept = body.split("\n").filter((line) => {
    if (line.split("```").length % 2 === 0) code = !code;
    const link = line.trim();
    if (code || !/^https?:\/\/\S+$/.test(link) || !articleAt(link, articles, origin)) return true;
    links.push(link);
    return false;
  });
  return links.length ? { text: kept.join("\n").trim(), links } : { text: body, links };
}

/** The articles linked to, and the text without the lines that are only such a link. */
export function splitArticles<A extends Linked>(body: string, articles: A[], origin: string): { text: string; cards: { article: A; href: string }[] } {
  const cards = new Map<string, { article: A; href: string }>();
  for (const b of parse(body)) {
    if (b.type === "code") continue;
    for (const p of b.lines.flat()) {
      const article = p.type === "link" ? articleAt(p.href, articles, origin) : null;
      if (article && p.type === "link" && !cards.has(article.id)) cards.set(article.id, { article, href: p.href });
    }
  }
  return { text: liftArticles(body, articles, origin).text, cards: [...cards.values()] };
}
