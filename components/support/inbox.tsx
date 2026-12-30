"use client";

import { useCallback, useDeferredValue, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlarmClock, Check, ChevronDown, Flag, Globe, Headset, Loader2, Search, Tag, X } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/app/empty-state";
import { useRole, useShell } from "@/components/app/shell-context";
import { useChat } from "@/components/chat/chat-context";
import { Face } from "@/components/chat/parts";
import { useNow } from "@/components/messenger/parts";
import { ConversationPane } from "@/components/support/conversation";
import { ago, called, FACES, PRIORITIES, PRIORITY, PriorityMark, useAway, useSites, VisitorFace } from "@/components/support/parts";
import { useSupport } from "@/components/support/support-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { whenOf } from "@/lib/chat/show";
import { canConfigureOrg } from "@/lib/rbac";
import { createClient } from "@/lib/supabase/client";
import { fetchInbox, fetchReassign, PAGE, supportKeys } from "@/lib/support/api";
import type { InboxRow, Priority, View } from "@/lib/support/types";
import { cn } from "@/lib/utils";

export const VIEWS: Record<Exclude<View, "all">, { title: string; empty: string }> = {
  open: { title: "Open", empty: "Every conversation is taken care of." },
  mine: { title: "Yours", empty: "Conversations given to you show here." },
  unassigned: { title: "Team inbox", empty: "Nothing to pick up: someone is on every open conversation." },
  snoozed: { title: "Snoozed", empty: "Snoozed conversations wait here until their time comes." },
  closed: { title: "Closed", empty: "Conversations you close show here." },
};
const ALL_SITES = "all";

/** The list on the left, the conversation next to it. Which one is open is in the address, as ?c= */
export function Inbox({ view }: { view: Exclude<View, "all"> }) {
  const { orgId, canAnswer } = useSupport();
  const { activeSlug } = useShell();
  const role = useRole("support");
  const params = useSearchParams();
  const open = params.get("c");
  const tag = params.get("tag");
  const [typed, setTyped] = useState("");
  const query = useDeferredValue(typed.trim());
  const [site, setSite] = useState(ALL_SITES);
  const [priority, setPriority] = useState<Priority | null>(null);
  const sites = useSites();
  const now = useNow(30_000);
  const wanted = sites.data?.some((s) => s.id === site) ? site : null;

  const list = useInfiniteQuery({
    queryKey: supportKeys.inbox(orgId, view, query, wanted, tag, priority),
    queryFn: ({ pageParam }) => fetchInbox(orgId, view, query, wanted, tag, priority, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => (last.length < PAGE ? undefined : last.at(-1)!.last_message_at),
  });
  const rows = [...new Map(list.data?.pages.flat().map((r) => [r.id, r])).values()];

  const go = useCallback((next: { c?: string | null; tag?: string | null }, replace = false) => {
    const now = new URLSearchParams(window.location.search);
    // The message someone came for is in the one they leave.
    if ("c" in next) now.delete("m");
    for (const [key, value] of Object.entries(next)) {
      if (value) now.set(key, value);
      else now.delete(key);
    }
    const q = now.toString();
    window.history[replace ? "replaceState" : "pushState"](null, "", q ? `?${q}` : window.location.pathname);
  }, []);
  /** After closing or snoozing one, on to the next in the list. */
  function done(id: string) {
    const i = rows.findIndex((r) => r.id === id);
    go({ c: (rows[i + 1] ?? rows[i - 1])?.id ?? null }, true);
  }

  if (sites.data?.length === 0)
    return (
      <div className="overflow-y-auto p-3 md:p-5">
        <EmptyState
          icon={Headset}
          title="Chat with the people on your website"
          text="Add your website, paste one line of code into it, and what visitors write shows here for the whole team."
        >
          {canConfigureOrg(role) ? (
            <Button asChild><Link href={`/${activeSlug}/settings/support`}>Add your website</Link></Button>
          ) : (
            <p className="text-sm text-muted-foreground">An owner or admin can add it in the settings.</p>
          )}
        </EmptyState>
      </div>
    );

  return (
    <div className="flex h-full min-h-0">
      <div className={cn("flex w-full min-w-0 shrink-0 flex-col border-r bg-card md:w-80", open && "hidden md:flex")}>
        <div className="shrink-0 space-y-2 border-b p-3">
          <div className="flex min-h-7 items-center justify-between gap-2">
            <h1 className="text-base font-semibold tracking-[-0.01em]">{query ? "Search" : VIEWS[view].title}</h1>
            {canAnswer && <MyStatus />}
          </div>
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" aria-label="Search all conversations" placeholder="Search all conversations" value={typed} onChange={(e) => setTyped(e.target.value)} className="pl-8" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={priority ?? ALL_SITES} onValueChange={(v) => setPriority(v === ALL_SITES ? null : (v as Priority))}>
              <SelectTrigger size="sm" aria-label="Priority"><Flag className="size-3.5" /><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_SITES}>Any priority</SelectItem>
                {PRIORITIES.map((p) => <SelectItem key={p} value={p}>{PRIORITY[p].label}</SelectItem>)}
              </SelectContent>
            </Select>
            {(sites.data?.length ?? 0) > 1 && (
              <Select value={wanted ?? ALL_SITES} onValueChange={setSite}>
                <SelectTrigger size="sm" aria-label="Website"><Globe className="size-3.5" /><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_SITES}>All websites</SelectItem>
                  {sites.data!.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            {tag && (
              <button type="button" onClick={() => go({ tag: null })} aria-label={`Stop showing only ${tag}`} className="tone-soft flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium">
                <Tag className="size-3" /> {tag} <X className="size-3" />
              </button>
            )}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto" aria-busy={list.isFetching}>
          {list.isPending ? (
            <div className="space-y-5 p-4">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="flex gap-3">
                  <Skeleton className="size-8 rounded-full" />
                  <div className="flex-1 space-y-2"><Skeleton className="h-3.5 w-1/2" /><Skeleton className="h-3 w-4/5" /></div>
                </div>
              ))}
            </div>
          ) : list.isError ? (
            <div className="p-6 text-center text-sm text-muted-foreground">
              The conversations couldn&apos;t be loaded.
              <Button variant="outline" size="sm" className="mx-auto mt-3 flex" onClick={() => void list.refetch()}>Try again</Button>
            </div>
          ) : rows.length === 0 ? (
            <p className="px-6 py-14 text-center text-sm text-pretty text-muted-foreground">
              {query ? `Nothing found for “${query}”.` : tag ? `Nothing here with the tag ${tag}.` : priority ? "Nothing here with this priority." : VIEWS[view].empty}
            </p>
          ) : (
            <>
              <ul className="divide-y">
                {rows.map((r) => (
                  <Row key={r.id} row={r} current={r.id === open} now={now} site={(sites.data?.length ?? 0) > 1 ? sites.data?.find((s) => s.id === r.site_id)?.name : undefined} onOpen={() => go({ c: r.id }, !!open)} />
                ))}
              </ul>
              {list.hasNextPage && (
                <Button variant="ghost" size="sm" className="mx-auto my-3 flex" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
                  {list.isFetchingNextPage && <Loader2 className="animate-spin" />} Show more
                </Button>
              )}
            </>
          )}
        </div>
      </div>
      {open ? (
        <ConversationPane key={open} id={open} onBack={() => go({ c: null })} onDone={() => done(open)} onTag={(t) => go({ tag: t })} onOpen={(id, instead) => go({ c: id }, instead)} />
      ) : (
        <div className="hidden min-w-0 flex-1 items-center justify-center p-8 md:flex">
          <p className="text-sm text-muted-foreground">{rows.length > 0 ? "Choose a conversation on the left." : ""}</p>
        </div>
      )}
    </div>
  );
}

function Row({ row: r, current, now, site, onOpen }: { row: InboxRow; current: boolean; now: number; site?: string; onOpen: () => void }) {
  const { nameOf } = useChat();
  const name = called(r);
  const waits = r.status === "open" && r.waiting_since;
  return (
    <li>
      <a
        href={`?c=${r.id}`}
        aria-current={current || undefined}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey) return;
          e.preventDefault();
          onOpen();
        }}
        className={cn(
          "relative flex gap-3 px-3 py-3 outline-none focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:ring-inset",
          current ? "tone-soft" : "hover:bg-muted",
        )}
      >
        <VisitorFace id={r.visitor_id} name={name} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className={cn("truncate text-[13.5px] text-foreground", r.unread ? "font-semibold" : "font-medium")}>{name}</span>
            <time dateTime={r.last_message_at} title={whenOf(r.last_message_at)} className="ml-auto shrink-0 text-xs text-muted-foreground">{ago(r.last_message_at, now)}</time>
          </span>
          <span className="flex items-center gap-2">
            <span className={cn("min-w-0 flex-1 truncate text-[13px]", r.unread ? "font-medium text-foreground" : "text-muted-foreground")}>
              {r.last_from !== "visitor" && "Team: "}{r.last_text}
            </span>
            {r.unread && <span role="img" aria-label="Unread" className="size-2 shrink-0 rounded-full bg-primary-solid" />}
          </span>
          {(waits || site || r.assignee_id || r.tags.length > 0 || (r.priority ?? "normal") !== "normal" || r.rating || r.status !== "open") && (
            <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <PriorityMark value={r.priority} />
              {r.assignee_id && <span className="flex min-w-0 items-center gap-1"><Face id={r.assignee_id} className="size-4 text-[8px]" dot={false} /><span className="truncate">{nameOf(r.assignee_id)}</span></span>}
              {waits && <span data-tone="amber" className="tone-soft rounded-full px-1.5 leading-5 font-medium">{ago(r.waiting_since!, now) === "now" ? "New" : `Waiting ${ago(r.waiting_since!, now)}`}</span>}
              {r.status === "snoozed" && r.snoozed_until && <span className="flex items-center gap-1"><AlarmClock className="size-3" /> {whenOf(r.snoozed_until)}</span>}
              {r.status === "closed" && <span>Closed</span>}
              {r.rating && <span role="img" aria-label={`Rated ${r.rating} out of 5`}>{FACES[r.rating]}</span>}
              {site && <span className="truncate">{site}</span>}
              {r.tags.slice(0, 3).map((t) => <span key={t} className="rounded-full border px-1.5 leading-[18px]">{t}</span>)}
            </span>
          )}
        </span>
      </a>
    </li>
  );
}

/** Online or offline, as they choose, and where replies go meanwhile. With Task Mate closed they're offline anyway. */
function MyStatus() {
  const { orgId } = useSupport();
  const { me } = useChat();
  const qc = useQueryClient();
  const away = useAway();
  const sites = useSites();
  const own = useQuery({ queryKey: supportKeys.reassign(orgId), queryFn: () => fetchReassign(orgId, me), staleTime: 60_000, retry: 1 });
  const [busy, setBusy] = useState(false);
  if (!away.data) return null;
  const online = !away.data.includes(me);
  const reassign = own.data ?? !!sites.data?.some((s) => s.reassign);
  async function change(to: boolean) {
    if (to === online) return;
    setBusy(true);
    const table = createClient().from("support_away");
    const { error } = await (to ? table.delete().eq("org_id", orgId).eq("user_id", me) : table.insert({ org_id: orgId, user_id: me }));
    await qc.invalidateQueries({ queryKey: supportKeys.away(orgId) });
    setBusy(false);
    if (error) toast.error("That didn't work. Try again.");
    else toast.success(to ? "You're online. New conversations can be given to you." : "You're offline. New conversations go to others.");
  }
  async function choose(to: boolean) {
    setBusy(true);
    const { error } = await createClient().from("support_choices").upsert({ org_id: orgId, user_id: me, reassign: to });
    if (!error) qc.setQueryData(supportKeys.reassign(orgId), to);
    setBusy(false);
    if (error) toast.error("That didn't work. Try again.");
  }
  const dot = (on: boolean) => on
    ? <span data-tone="green" aria-hidden className="tone-strong size-2 rounded-full" />
    : <span aria-hidden className="size-2 rounded-full border-2 border-muted-foreground" />;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" aria-label={`Your status: ${online ? "online" : "offline"}`}>
          {dot(online)}{online ? "Online" : "Offline"}<ChevronDown aria-hidden className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="gap-1 p-1">
        {[true, false].map((to) => (
          <button
            key={String(to)} type="button" aria-pressed={to === online} disabled={busy} onClick={() => void change(to)}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
          >
            {dot(to)}{to ? "Online" : "Offline"}{to === online && <Check aria-hidden className="ml-auto size-4" />}
          </button>
        ))}
        {own.isSuccess && sites.data && (
          <div className="mt-1 flex items-start gap-3 border-t px-2 pt-2.5 pb-1.5">
            <div className="min-w-0 flex-1">
              <label htmlFor="my-reassign" className="cursor-pointer font-medium">Reassign replies</label>
              <p id="my-reassign-note" className="mt-0.5 text-xs text-muted-foreground">
                {reassign ? "While you're offline, replies to your conversations go to the team inbox." : "Replies to your conversations stay with you, even while you're offline."}
              </p>
            </div>
            <Switch id="my-reassign" aria-describedby="my-reassign-note" checked={reassign} disabled={busy} onCheckedChange={(to) => void choose(to)} />
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
