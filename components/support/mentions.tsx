"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useInfiniteQuery } from "@tanstack/react-query";
import { AtSign } from "lucide-react";
import { EmptyState } from "@/components/app/empty-state";
import { PageBody, PageHeader } from "@/components/app/page-header";
import { Chip, listClass } from "@/components/app/section";
import { useShell } from "@/components/app/shell-context";
import { useChat } from "@/components/chat/chat-context";
import { Face } from "@/components/chat/parts";
import { NotReady } from "@/components/crm/not-ready";
import { useSupport } from "@/components/support/support-context";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { fullTime, whenOf } from "@/lib/chat/show";
import { callSupport, fetchMentions, PAGE, supportKeys } from "@/lib/support/api";
import type { MentionKind, SupportMention } from "@/lib/support/types";
import { cn } from "@/lib/utils";

const VIEWS: { id: MentionKind; label: string; title: string; none: string }[] = [
  { id: "all", label: "All", title: "Nothing here yet", none: "When a teammate mentions you or reacts to something you wrote, it shows here." },
  { id: "mentions", label: "Mentions", title: "No mentions yet", none: "Teammates mention you by typing @ and your name in a note or in team chat." },
  { id: "reactions", label: "Reactions", title: "No reactions yet", none: "When a teammate reacts to your note, answer or chat message, it shows here." },
];

/** Who mentioned this person and who reacted to what they wrote, in Support and in team chat. */
export function Mentions() {
  const { orgId, refresh } = useSupport();
  const path = usePathname();
  const wanted = useSearchParams().get("view");
  const view = VIEWS.find((v) => v.id === wanted) ?? VIEWS[0];
  const list = useInfiniteQuery({
    queryKey: supportKeys.mentions(orgId, view.id),
    queryFn: ({ pageParam }) => fetchMentions(orgId, view.id, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => (!last || last.length < PAGE ? undefined : last.at(-1)!.at),
    refetchInterval: 60_000,
  });
  const notReady = list.data?.pages[0] === null;
  const rows = list.data?.pages.flatMap((p) => p ?? []) ?? [];

  // Looked at once it's on screen. What came since the last time stays marked until they leave.
  const [since, setSince] = useState<string | null>(null);
  const looked = useRef("");
  const newest = rows[0]?.at;
  useEffect(() => {
    const look = () => {
      if (!newest || looked.current >= newest || document.visibilityState !== "visible") return;
      looked.current = newest;
      void callSupport("look_at_support_mentions", { p_org: orgId }).then(({ data }) => {
        if (!data) return;
        setSince((s) => s ?? data);
        refresh();
      });
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newest, orgId]);

  if (notReady) return <div className="p-3 md:p-5"><NotReady what="Mentions and reactions" migration="0062" /></div>;
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        text="Where teammates mentioned you, and their reactions to what you wrote, in Support and in team chat."
        nav={VIEWS.map((v) => <Chip key={v.id} active={v === view} onClick={() => window.history.replaceState(null, "", v === VIEWS[0] ? path : `${path}?view=${v.id}`)}>{v.label}</Chip>)}
      />
      <PageBody>
        {list.isPending ? (
          <Skeleton className="h-64 rounded-xl" />
        ) : list.isError ? (
          <EmptyState text="The list couldn't be loaded."><Button variant="outline" onClick={() => void list.refetch()}>Try again</Button></EmptyState>
        ) : rows.length === 0 ? (
          <EmptyState icon={AtSign} title={view.title} text={view.none} />
        ) : (
          <>
            <ul className={listClass}>
              {rows.map((r) => <Item key={`${r.kind}${r.message_id}${r.actor_id}${r.emoji}`} r={r} fresh={!!since && Date.parse(r.at) > Date.parse(since)} />)}
            </ul>
            {list.hasNextPage && (
              <div className="mt-3 text-center">
                <Button variant="outline" size="sm" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{list.isFetchingNextPage ? "Loading…" : "Show older"}</Button>
              </div>
            )}
          </>
        )}
      </PageBody>
    </div>
  );
}

function Item({ r, fresh }: { r: SupportMention; fresh: boolean }) {
  const { activeSlug } = useShell();
  const { base } = useSupport();
  const { nameOf } = useChat();
  const support = r.source === "support";
  const where = support ? `the chat with ${r.place}` : r.place ? `#${r.place}` : "a direct message";
  const href = support
    ? `${base}?c=${r.place_id}&m=${r.message_id}`
    : `/${activeSlug}/chat/${r.place_id}?${r.thread_id ? `thread=${r.thread_id}&` : ""}m=${r.message_id}`;
  const what = r.kind === "mention" ? `mentioned you in ${support && r.note ? "a note in " : ""}${where}`
    : `reacted to your ${r.note ? "note" : support ? "answer" : "message"} in ${where}`;
  return (
    <li>
      <Link href={href} className="flex items-start gap-3 px-3 py-3 outline-none hover:bg-muted focus-visible:bg-muted">
        <span className="relative shrink-0">
          <Face id={r.actor_id} className="size-8 text-xs" dot={false} />
          <span aria-hidden className="absolute -right-1.5 -bottom-1 flex size-5 items-center justify-center rounded-full border bg-card text-xs leading-none">
            {r.emoji ?? <AtSign className="size-3 text-primary" />}
          </span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] leading-snug break-words">
            <span className="font-semibold">{nameOf(r.actor_id)}</span> {what}
            {r.emoji && <span className="sr-only"> with {r.emoji}</span>}
          </span>
          <span className="mt-0.5 line-clamp-2 text-[13px] break-words text-muted-foreground">{r.body || "Sent a file"}</span>
          <time dateTime={r.at} title={fullTime(r.at)} className="mt-0.5 block text-xs text-muted-foreground">{whenOf(r.at)}</time>
        </span>
        <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", fresh && "bg-primary")}>{fresh && <span className="sr-only">New</span>}</span>
      </Link>
    </li>
  );
}
