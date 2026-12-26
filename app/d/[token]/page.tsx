import type { Metadata } from "next";
import Link from "next/link";
import { LogoMark } from "@/components/brand/logo";
import { DocIcon } from "@/components/docs/doc-icon";
import { DocText } from "@/components/docs/doc-text";
import { APP_NAME, BRAND } from "@/lib/brand";
import { docTitle, type PublicPage } from "@/lib/docs/types";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

// A document's public link. The database hands out the text and the names of its
// pages, nothing about people (get_public_doc in migration 0041).
type Props = { params: Promise<{ token: string }>; searchParams: Promise<{ page?: string | string[] }> };

async function load({ params, searchParams }: Props) {
  const [{ token }, { page }] = await Promise.all([params, searchParams]);
  const id = typeof page === "string" && /^[0-9a-f-]{36}$/i.test(page) ? page : null;
  const { data, error } = await (await createClient()).rpc("get_public_doc", { p_token: token, p_page: id });
  if (error) throw new Error(`get_public_doc: ${error.message}`);
  return { token, doc: data };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { doc } = await load(props);
  return { title: doc ? docTitle(doc) : APP_NAME, robots: { index: false } };
}

export default async function PublicDocPage(props: Props) {
  const { token, doc } = await load(props);
  if (!doc)
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-2 p-6 text-center">
        <h1 className="text-xl font-semibold">This document isn&apos;t available</h1>
        <p className="text-muted-foreground">The link may be wrong, or sharing was turned off.</p>
      </main>
    );
  const list = (parent: string | null, depth: number): React.ReactNode =>
    doc.pages
      .filter((p) => p.parent_id === parent)
      .map((p: PublicPage) => (
        <div key={p.id}>
          <Link
            href={p.parent_id ? `/d/${token}?page=${p.id}` : `/d/${token}`}
            aria-current={p.id === doc.id ? "page" : undefined}
            className={cn(
              "flex items-center gap-2 rounded-md py-1.5 pr-2 text-sm hover:bg-muted",
              p.id === doc.id && "bg-accent font-medium text-accent-foreground",
            )}
            style={{ paddingLeft: 8 + Math.min(depth, 6) * 14 }}
          >
            <DocIcon icon={p.icon} />
            <span className="truncate">{docTitle(p)}</span>
          </Link>
          {list(p.id, depth + 1)}
        </div>
      ));
  return (
    <div className="mx-auto flex min-h-dvh max-w-6xl flex-col gap-8 px-5 py-8 lg:flex-row lg:py-14">
      {doc.pages.length > 1 && (
        <nav aria-label="Pages" className="shrink-0 rounded-xl border bg-card p-2 lg:w-60 lg:self-start">
          {list(null, 0)}
        </nav>
      )}
      <main className="mx-auto w-full min-w-0 max-w-3xl">
        <h1 className="mb-6 flex items-start gap-3 text-[2rem] font-semibold leading-tight tracking-[-0.035em]">
          {doc.icon && <DocIcon icon={doc.icon} className="mt-1 size-8 text-3xl" />}
          {docTitle(doc)}
        </h1>
        <DocText key={doc.id} content={doc.content} />
        <p className="mt-16 flex items-center gap-1.5 border-t pt-4 text-xs text-muted-foreground">
          <LogoMark className="size-4" /> {BRAND}
        </p>
      </main>
    </div>
  );
}
