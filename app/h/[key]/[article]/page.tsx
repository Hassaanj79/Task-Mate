import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArticleText } from "@/components/messenger/article-body";
import { HelpFrame } from "@/components/messenger/help-frame";
import { publicClient } from "@/lib/api/auth";
import "@/components/task/rich-text.css";

type Props = { params: Promise<{ key: string; article: string }> };

// Once for the title and the page together, so it counts as one view.
const load = cache(async (key: string, id: string) => {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) notFound();
  const db = publicClient();
  const [site, article] = await Promise.all([db.rpc("support_site", { p_site: key }), db.rpc("support_article", { p_site: key, p_id: id })]);
  if (site.error || site.data.state !== "on" || !article.data) notFound();
  return { site: site.data, article: article.data };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { key, article: id } = await params;
  const { site, article } = await load(key, id);
  return { title: `${article.title} | ${site.name}`, description: article.summary || undefined, alternates: article.source_url ? { canonical: article.source_url } : undefined };
}

export default async function HelpArticlePage({ params }: Props) {
  const { key, article: id } = await params;
  const { site, article } = await load(key, id);
  return (
    <HelpFrame site={site} siteKey={key}>
      <Link href={`/h/${key}`} className="text-sm font-medium text-muted-foreground hover:text-foreground hover:underline">All articles</Link>
      <article className="mt-4">
        <h1 className="text-3xl font-semibold tracking-[-0.03em] text-balance">{article.title}</h1>
        {article.summary && <p className="mt-2 text-lg text-pretty text-muted-foreground">{article.summary}</p>}
        <div className="mt-7 text-base [&_.tm-rich]:text-base"><ArticleText body={article.body} /></div>
      </article>
    </HelpFrame>
  );
}
