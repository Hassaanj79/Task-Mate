"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Plus } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/app/empty-state";
import { PageBody, PageHeader } from "@/components/app/page-header";
import { listClass, Section } from "@/components/app/section";
import { useArticles, useSites } from "@/components/support/parts";
import { useSupport } from "@/components/support/support-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { createClient } from "@/lib/supabase/client";
import { supportKeys } from "@/lib/support/api";

export function Articles() {
  const { orgId, base, canAnswer } = useSupport();
  const articles = useArticles();
  const sites = useSites();
  const qc = useQueryClient();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [making, setMaking] = useState(false);
  const found = (articles.data ?? []).filter((a) => `${a.title} ${a.summary} ${a.topic}`.toLowerCase().includes(q.trim().toLowerCase()));

  async function add() {
    setMaking(true);
    const { data, error } = await createClient().from("support_articles").insert({ org_id: orgId }).select("id").single();
    setMaking(false);
    if (error) return void toast.error("The article couldn't be made. Try again.");
    void qc.invalidateQueries({ queryKey: supportKeys.articles(orgId) });
    router.push(`${base}/articles/${data.id}`);
  }
  const make = canAnswer && <Button size="sm" disabled={making} onClick={() => void add()}><Plus /> New article</Button>;

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        text="Answers people can find by themselves: in the chat, and on a page of their own."
        action={
          <>
            {sites.data?.map((s) => (
              <Button key={s.id} variant="outline" size="sm" asChild>
                <a href={`/h/${s.key}`} target="_blank" rel="noopener noreferrer"><ExternalLink /> {sites.data.length > 1 ? s.name : "Help page"}</a>
              </Button>
            ))}
            {make}
          </>
        }
      />
      <PageBody>
        {articles.isPending ? (
          <Skeleton className="h-64 rounded-xl" />
        ) : articles.isError ? (
          <EmptyState text="The articles couldn't be loaded."><Button variant="outline" onClick={() => void articles.refetch()}>Try again</Button></EmptyState>
        ) : articles.data.length === 0 ? (
          <EmptyState title="No help articles yet" text="Start with the question you answer most often.">{make}</EmptyState>
        ) : (
          <>
            <Input type="search" aria-label="Search articles" placeholder="Search articles" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
            {found.length === 0 && <EmptyState text={`Nothing found for “${q}”.`} />}
            {[...Map.groupBy(found, (a) => a.topic)].map(([topic, list]) => (
              <Section key={topic} title={topic || "Without a topic"} count={list.length}>
                <ul className={listClass}>
                  {list.map((a) => (
                    <li key={a.id}>
                      <Link href={`${base}/articles/${a.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-muted">
                        <span className="min-w-0 flex-1 basis-60">
                          <span className="block truncate text-sm font-medium">{a.title || "Untitled"}</span>
                          {a.summary && <span className="block truncate text-[13px] text-muted-foreground">{a.summary}</span>}
                        </span>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {a.site_id && `${sites.data?.find((s) => s.id === a.site_id)?.name ?? ""} · `}
                          {a.views} {a.views === 1 ? "view" : "views"}
                          {a.helped + a.not_helped > 0 && ` · helped ${Math.round((a.helped / (a.helped + a.not_helped)) * 100)}% of ${a.helped + a.not_helped}`}
                        </span>
                        <span data-tone={a.published ? "green" : undefined} className={a.published ? "tone-soft rounded-full px-2 text-xs leading-5 font-medium" : "rounded-full border px-2 text-xs leading-5 text-muted-foreground"}>{a.published ? "Published" : "Draft"}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Section>
            ))}
          </>
        )}
      </PageBody>
    </div>
  );
}
