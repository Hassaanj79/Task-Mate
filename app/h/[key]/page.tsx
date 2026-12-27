import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { HelpFrame } from "@/components/messenger/help-frame";
import { publicClient } from "@/lib/api/auth";

// The help articles of a website, as pages anyone can find and share.
type Props = { params: Promise<{ key: string }>; searchParams: Promise<{ q?: string | string[] }> };

async function load(key: string) {
  const { data, error } = await publicClient().rpc("support_site", { p_site: key });
  if (error || data.state !== "on") notFound();
  return data;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { name } = await load((await params).key);
  return { title: `Help: ${name}`, description: `Answers to common questions about ${name}.` };
}

export default async function HelpPage({ params, searchParams }: Props) {
  const { key } = await params;
  const { q } = await searchParams;
  const query = typeof q === "string" ? q.trim() : "";
  const site = await load(key);
  const found = query ? ((await publicClient().rpc("support_find", { p_site: key, p_query: query })).data ?? []) : site.articles;
  const topics = query ? new Map([[`${found.length || "No"} ${found.length === 1 ? "article" : "articles"} for “${query}”`, found]]) : Map.groupBy(found, (a) => a.topic || "Articles");
  return (
    <HelpFrame site={site} siteKey={key}>
      <h1 className="text-3xl font-semibold tracking-[-0.03em]">How can we help?</h1>
      <form className="mt-5">
        <input type="search" name="q" defaultValue={query} aria-label="Search the articles" placeholder="Search the articles" className="h-12 w-full rounded-xl border border-input bg-card px-4 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30" />
      </form>
      {site.articles.length === 0 && <p className="mt-10 text-muted-foreground">There are no articles yet.</p>}
      {[...topics].map(([topic, list]) => (
        <section key={topic} className="mt-9">
          <h2 className="text-sm font-semibold text-muted-foreground">{topic}</h2>
          <ul className="mt-2 divide-y rounded-xl border bg-card empty:hidden">
            {list.map((a) => (
              <li key={a.id}>
                <Link href={`/h/${key}/${a.id}`} prefetch={false} className="block px-4 py-3.5 hover:bg-muted">
                  <span className="font-medium">{a.title}</span>
                  {a.summary && <span className="block text-sm text-muted-foreground">{a.summary}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </HelpFrame>
  );
}
