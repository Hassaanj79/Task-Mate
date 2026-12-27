"use client";

import { Fragment } from "react";
import { BookOpen } from "lucide-react";
import { onlyEmoji, parse, type Inline } from "@/lib/chat/text";
import { articleAt, splitArticles } from "@/lib/support/article-links";
import type { ArticleLink } from "@/lib/support/types";

/** What someone wrote. Links open elsewhere, but those to help articles right here. */
export function Words({ body, articles = [], onArticle }: { body: string; articles?: ArticleLink[]; onArticle?: (id: string) => void }) {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const { text, cards } = splitArticles(body, articles, origin);
  const show = (p: Inline, i: number) => {
    switch (p.type) {
      case "bold":
        return <strong key={i} className="font-semibold">{p.text}</strong>;
      case "italic":
        return <em key={i}>{p.text}</em>;
      case "strike":
        return <s key={i}>{p.text}</s>;
      case "code":
        return <code key={i} className="rounded bg-black/8 px-1 font-mono text-[0.9em]">{p.text}</code>;
      case "link": {
        const article = articleAt(p.href, articles, origin);
        return (
          <a
            key={i}
            href={p.href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => {
              if (!article || !onArticle || e.metaKey || e.ctrlKey || e.shiftKey) return;
              e.preventDefault();
              onArticle(article.id);
            }}
            className="underline underline-offset-2"
          >
            {article ? article.title : p.href.replace(/^https?:\/\//, "")}
          </a>
        );
      }
      case "mention":
        return null;
      default:
        return <Fragment key={i}>{p.text}</Fragment>;
    }
  };
  if (onlyEmoji(body)) return <p className="text-4xl leading-snug">{body}</p>;
  return (
    <div className="space-y-1 text-[14.5px] leading-[1.5] [overflow-wrap:anywhere]">
      {text && parse(text).map((b, i) =>
        b.type === "code" ? (
          <pre key={i} className="overflow-x-auto rounded-lg bg-black/8 px-2.5 py-2 font-mono text-[12.5px]">{b.text}</pre>
        ) : (
          <div key={i} className={b.type === "quote" ? "border-l-2 border-current/30 pl-2.5 opacity-80" : undefined}>
            {b.lines.map((line, j) => (
              <div key={j} className="min-h-[1.5em] whitespace-pre-wrap">{line.map(show)}</div>
            ))}
          </div>
        ),
      )}
      {cards.map(({ article: a, href }) => (
        <a
          key={a.id}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => {
            if (!onArticle || e.metaKey || e.ctrlKey || e.shiftKey) return;
            e.preventDefault();
            onArticle(a.id);
          }}
          className="my-1 flex gap-2.5 rounded-xl bg-white p-3 text-left text-[#141414] ring-1 ring-black/10 outline-none hover:bg-[#fafaf8] focus-visible:ring-2 focus-visible:ring-[#141414]"
        >
          <BookOpen aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 leading-snug font-semibold">{a.title}</span>
            {a.summary && <span className="mt-0.5 line-clamp-2 text-[12.5px] leading-snug text-[#6b6b6b]">{a.summary}</span>}
            <span className="mt-1.5 block text-[12.5px] font-medium underline underline-offset-2">Read the article</span>
          </span>
        </a>
      ))}
    </div>
  );
}
