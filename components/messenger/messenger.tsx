"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, BookOpen, ChevronLeft, ChevronRight, ExternalLink, Home, MessageCircle, Search, SendHorizontal, ThumbsDown, ThumbsUp, X } from "lucide-react";
import { ArticleText } from "@/components/messenger/article-body";
import { Chat } from "@/components/messenger/conversation";
import { Person, Spinner, Team, useNow } from "@/components/messenger/parts";
import { useMessenger, type Messenger } from "@/components/messenger/use-messenger";
import { inkOn } from "@/lib/support/color";
import { backAt, isOpen, opensAt, REPLY_TIME } from "@/lib/support/hours";
import type { ArticleLink, MyConversation, OpenArticle, SiteConfig } from "@/lib/support/types";
import { call } from "@/lib/support/visitor";
import { cn } from "@/lib/utils";
import "@/components/task/rich-text.css";

/** The chat itself, in a frame on the website or as a page of its own. */
export function MessengerApp({ site, config, where }: { site: string; config: SiteConfig; where: { country?: string; city?: string } }) {
  const m = useMessenger(site, config, where);
  const style = { "--c": config.color, "--ink": inkOn(config.color), "--primary": "#1d4ed8" } as React.CSSProperties;
  if (m.state === "refused") return <p className="p-8 text-center text-sm text-muted-foreground">This chat isn&apos;t set up for this website.</p>;
  const app = (
    <div style={style} className="flex h-full min-h-0 flex-col overflow-hidden bg-white text-[#141414]">
      {m.state === "starting" ? <Spinner /> : <Screen m={m} />}
    </div>
  );
  if (m.framed) return <div className="h-dvh">{app}</div>;
  return (
    <div className="flex h-dvh items-center justify-center bg-[#f5f4f1] sm:p-6">
      <div className="size-full overflow-hidden sm:max-h-[760px] sm:max-w-md sm:rounded-2xl sm:border sm:shadow-lg">{app}</div>
    </div>
  );
}

function Screen({ m }: { m: Messenger }) {
  const { place } = m;
  if (place.view === "conversation") return <Chat key={place.id} m={m} place={place} />;
  if (place.view === "article") return <Reader key={place.id} m={m} id={place.id} onBack={() => m.go(place.back)} />;
  const help = m.config.articles.length > 0;
  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {place.view === "home" ? <Start m={m} /> : place.view === "messages" ? <List m={m} /> : <Help m={m} />}
      </div>
      <nav aria-label="Chat" className="flex shrink-0 border-t">
        {([["home", "Home", Home], ["messages", "Messages", MessageCircle], ...(help ? [["help", "Help", BookOpen] as const] : [])] as const).map(([view, label, Icon]) => (
          <button
            key={view}
            type="button"
            onClick={() => m.go({ view })}
            aria-current={place.view === view ? "page" : undefined}
            className={cn("relative flex flex-1 flex-col items-center gap-0.5 py-2.5 text-[12px] font-medium outline-none focus-visible:bg-muted", place.view === view ? "text-[#141414]" : "text-[#6b6b6b] hover:text-[#141414]")}
          >
            <span className="relative">
              <Icon className="size-[21px]" strokeWidth={place.view === view ? 2.4 : 1.9} />
              {view === "messages" && m.unread > 0 && <span className="absolute -top-1 -right-2 min-w-4 rounded-full bg-[#d92d20] px-1 text-center text-[10px] leading-4 font-bold text-white">{m.unread}</span>}
            </span>
            {label}
            {place.view === view && <span className="absolute inset-x-8 top-0 h-0.5 rounded-full bg-[#141414]" />}
          </button>
        ))}
      </nav>
    </>
  );
}

export function CloseButton({ m, className }: { m: Messenger; className?: string }) {
  if (!m.framed) return null;
  return (
    <button type="button" aria-label="Close the chat" onClick={() => m.post({ tm: "close" })} className={cn("flex size-9 items-center justify-center rounded-full outline-none hover:bg-black/8 focus-visible:ring-2 focus-visible:ring-current", className)}>
      <X className="size-5" />
    </button>
  );
}

/** When the team is there, in one line. */
export function useOpening(config: SiteConfig) {
  const now = useNow(60_000);
  if (isOpen(config.hours, now)) return { open: true, text: REPLY_TIME[config.reply_time] };
  const at = opensAt(config.hours, now);
  return { open: false, text: at ? `We're back ${backAt(at)}` : "We're away right now" };
}

function Start({ m }: { m: Messenger }) {
  const { config, mine } = m;
  const opening = useOpening(config);
  const recent = mine.conversations.find((c) => c.status === "open") ?? mine.conversations.find((c) => c.unread > 0);
  const name = mine.visitor?.name?.split(" ")[0] ?? m.who()?.name?.split(" ")[0];
  return (
    <div className="relative pb-6">
      <div className="absolute inset-x-0 top-0 h-64 bg-[linear-gradient(160deg,var(--c),color-mix(in_srgb,var(--c)_72%,black))] [mask-image:linear-gradient(to_bottom,black_62%,transparent)]" />
      <div className="relative px-5 pt-5 text-[var(--ink)]">
        <div className="flex h-9 items-center justify-between">
          <span className="truncate text-[15px] font-semibold">{config.name}</span>
          <div className="flex items-center">
            <Team faces={config.team} className="size-8 text-[12px] ring-2 ring-white" />
            <CloseButton m={m} className="-mr-2 ml-1" />
          </div>
        </div>
        <h1 className="mt-9 text-[27px] leading-tight font-semibold tracking-[-0.03em] text-balance">{config.greeting}{name ? `, ${name}` : ""}</h1>
        <p className="mt-1.5 max-w-[32ch] text-[15px] leading-snug opacity-90">{config.intro}</p>
      </div>
      <div className="relative mt-6 space-y-3 px-4">
        {recent && (
          <div className="overflow-hidden rounded-2xl bg-white shadow-md ring-1 ring-black/6">
            <p className="px-4 pt-3 text-[13px] font-semibold">Your last conversation</p>
            <Row c={recent} m={m} />
          </div>
        )}
        <button type="button" onClick={() => start(m)} className="flex w-full items-center gap-3 rounded-2xl bg-white px-4 py-3.5 text-left shadow-md ring-1 ring-black/6 outline-none hover:bg-[#fafaf8] focus-visible:ring-2 focus-visible:ring-[#141414]">
          <span className="min-w-0 flex-1">
            <span className="block text-[14.5px] font-semibold">Send us a message</span>
            {opening.text && (
              <span className="mt-0.5 flex items-center gap-1.5 text-[13px] text-[#6b6b6b]">
                <span aria-hidden className={cn("size-2 shrink-0 rounded-full", opening.open ? "bg-[#17915a]" : "bg-[#b9b8b3]")} />
                {opening.text}
              </span>
            )}
          </span>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[var(--c)] text-[var(--ink)]"><SendHorizontal className="size-4" /></span>
        </button>
        {config.articles.length > 0 && (
          <div className="rounded-2xl bg-white p-2 shadow-md ring-1 ring-black/6">
            <button type="button" onClick={() => m.go({ view: "help" })} className="flex h-10 w-full items-center justify-between rounded-xl bg-[#f5f4f1] px-3 text-[14px] font-medium outline-none hover:bg-[#eeede9] focus-visible:ring-2 focus-visible:ring-[#141414]">
              Search for help <Search className="size-4" />
            </button>
            <div className="mt-1">{config.articles.slice(0, 4).map((a) => <ArticleRow key={a.id} a={a} onOpen={() => m.go({ view: "article", id: a.id, back: { view: "home" } })} />)}</div>
          </div>
        )}
      </div>
    </div>
  );
}

const start = (m: Messenger) => m.go({ view: "conversation", id: crypto.randomUUID(), fresh: true });

function ago(iso: string, now: number) {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}h`;
  if (minutes < 60 * 24 * 7) return `${Math.floor(minutes / 60 / 24)}d`;
  return new Date(iso).toLocaleDateString([], { month: "short", day: "numeric" });
}

function Row({ c, m }: { c: MyConversation; m: Messenger }) {
  const now = useNow(60_000);
  return (
    <button type="button" onClick={() => m.go({ view: "conversation", id: c.id })} className="flex w-full items-center gap-3 px-4 py-3 text-left outline-none hover:bg-[#fafaf8] focus-visible:bg-[#f5f4f1]">
      <Person face={c.author ?? { name: m.config.name, avatar: null }} className="size-9 text-[13px]" />
      <span className="min-w-0 flex-1">
        <span className={cn("block truncate text-[14px]", c.unread > 0 && "font-semibold")}>{c.last_from === "visitor" && "You: "}{c.last_text}</span>
        <span className="block text-[12.5px] text-[#6b6b6b]">{c.author?.name ?? m.config.name}, {ago(c.last_message_at, now)}{c.status === "closed" && ", closed"}</span>
      </span>
      {c.unread > 0 ? <span className="size-2.5 shrink-0 rounded-full bg-[#d92d20]" aria-label="New" /> : <ChevronRight className="size-4 shrink-0 text-[#9b9a95]" />}
    </button>
  );
}

function Title({ m, children }: { m: Messenger; children: React.ReactNode }) {
  return (
    <div className="sticky top-0 z-10 flex h-14 items-center border-b bg-white px-4">
      <h1 className="flex-1 text-[16px] font-semibold">{children}</h1>
      <CloseButton m={m} className="-mr-2" />
    </div>
  );
}

function List({ m }: { m: Messenger }) {
  const list = m.mine.conversations;
  return (
    <div className="flex min-h-full flex-col">
      <Title m={m}>Messages</Title>
      {m.problem && <p role="alert" className="px-4 py-2 text-[13px] text-[#b42318]">{m.problem}</p>}
      {list.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-8 py-12 text-center">
          <MessageCircle className="size-8 text-[#9b9a95]" />
          <p className="mt-3 text-[15px] font-semibold">No messages yet</p>
          <p className="text-[14px] text-[#6b6b6b]">What you write to us shows up here.</p>
        </div>
      ) : (
        <div className="flex-1 divide-y">{list.map((c) => <Row key={c.id} c={c} m={m} />)}</div>
      )}
      <div className="sticky bottom-0 flex justify-center bg-gradient-to-t from-white via-white p-4">
        <button type="button" onClick={() => start(m)} className="flex h-10 items-center gap-2 rounded-full bg-[var(--c)] px-5 text-[14px] font-semibold text-[var(--ink)] shadow-md outline-none focus-visible:ring-3 focus-visible:ring-[#141414]/40">
          Send us a message <ArrowRight className="size-4" />
        </button>
      </div>
    </div>
  );
}

export function ArticleRow({ a, onOpen }: { a: ArticleLink; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left outline-none hover:bg-[#f5f4f1] focus-visible:bg-[#f5f4f1]">
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] leading-snug">{a.title}</span>
        {a.summary && <span className="block truncate text-[12.5px] text-[#6b6b6b]">{a.summary}</span>}
      </span>
      <ChevronRight className="size-4 shrink-0 text-[#9b9a95]" />
    </button>
  );
}

function Help({ m }: { m: Messenger }) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; list: ArticleLink[] } | null>(null);
  const q = query.trim();
  useEffect(() => {
    if (q.length < 2) return;
    let on = true;
    const timer = setTimeout(
      () => void call("support_find", { p_site: m.site, p_query: q }).then((list) => on && setFound({ query: q, list }), () => on && setFound({ query: q, list: [] })),
      250,
    );
    return () => {
      on = false;
      clearTimeout(timer);
    };
  }, [q, m.site]);
  const open = (a: ArticleLink) => m.go({ view: "article", id: a.id, back: { view: "help" } });
  const topics = Map.groupBy(m.config.articles, (a) => a.topic);
  return (
    <>
      <Title m={m}>Help</Title>
      <div className="p-3">
        <label className="flex h-11 items-center gap-2 rounded-xl bg-[#f5f4f1] px-3 focus-within:ring-2 focus-within:ring-[#141414]">
          <Search className="size-4 shrink-0 text-[#6b6b6b]" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search for help" aria-label="Search for help" className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-[#6b6b6b]" />
        </label>
        <div className="mt-2" aria-live="polite">
          {q.length >= 2 ? (
            !found ? <Spinner /> : found.list.length ? found.list.map((a) => <ArticleRow key={a.id} a={a} onOpen={() => open(a)} />) : (
              <div className="px-3 py-8 text-center text-[14px] text-[#6b6b6b]">
                Nothing found for “{found.query}”.
                <button type="button" onClick={() => m.go({ view: "conversation", id: crypto.randomUUID(), fresh: true, text: q })} className="mt-1 block w-full font-semibold text-[#141414] underline underline-offset-2">Ask us instead</button>
              </div>
            )
          ) : (
            [...topics].map(([topic, list]) => (
              <section key={topic} className="mb-3">
                {topic && <h2 className="px-3 pt-2 pb-1 text-[13px] font-semibold text-[#6b6b6b]">{topic}</h2>}
                {list.map((a) => <ArticleRow key={a.id} a={a} onOpen={() => open(a)} />)}
              </section>
            ))
          )}
        </div>
      </div>
    </>
  );
}

function Reader({ m, id, onBack }: { m: Messenger; id: string; onBack: () => void }) {
  const [article, setArticle] = useState<OpenArticle | null | undefined>(undefined);
  const [said, setSaid] = useState<boolean | null>(null);
  const asked = useRef(false);
  useEffect(() => {
    // Each time counts as a view.
    if (asked.current) return;
    asked.current = true;
    void call("support_article", { p_site: m.site, p_id: id }).then(setArticle, () => setArticle(null));
  }, [m.site, id]);
  function vote(helped: boolean) {
    if (said !== null) return;
    setSaid(helped);
    void call("support_article_helped", { p_site: m.site, p_id: id, p_helped: helped }).catch(() => {});
  }
  return (
    <>
      <div className="flex h-14 shrink-0 items-center gap-1 border-b px-2">
        <button type="button" aria-label="Back" onClick={onBack} className="flex size-9 items-center justify-center rounded-full outline-none hover:bg-black/6 focus-visible:ring-2 focus-visible:ring-[#141414]"><ChevronLeft className="size-5" /></button>
        <span className="flex-1 truncate text-[14px] text-[#6b6b6b]">{article?.topic || "Help"}</span>
        {article?.source_url && <a href={article.source_url} target="_blank" rel="noopener noreferrer" aria-label="Open on the website" title="Open on the website" className="flex size-9 items-center justify-center rounded-full outline-none hover:bg-black/6 focus-visible:ring-2 focus-visible:ring-[#141414]"><ExternalLink className="size-4" /></a>}
        <CloseButton m={m} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {article === undefined ? <Spinner /> : article === null ? (
          <p className="p-8 text-center text-[14px] text-[#6b6b6b]">This article isn&apos;t there anymore.</p>
        ) : (
          <article className="px-5 py-5">
            <h1 className="text-[21px] leading-tight font-semibold tracking-[-0.02em] text-balance">{article.title}</h1>
            {article.summary && <p className="mt-1.5 mb-4 text-[14.5px] text-[#6b6b6b]">{article.summary}</p>}
            <div className="mt-4 text-[15px]"><ArticleText body={article.body} /></div>
            <div className="mt-8 rounded-2xl bg-[#f5f4f1] p-4 text-center text-[14px]" aria-live="polite">
              {said === null ? (
                <>
                  <p className="font-medium">Did this help?</p>
                  <div className="mt-2 flex justify-center gap-2">
                    {([[true, "Yes", ThumbsUp], [false, "No", ThumbsDown]] as const).map(([v, label, Icon]) => (
                      <button key={label} type="button" onClick={() => vote(v)} className="flex h-9 items-center gap-2 rounded-full bg-white px-4 font-medium ring-1 ring-black/10 outline-none hover:bg-[#fafaf8] focus-visible:ring-2 focus-visible:ring-[#141414]"><Icon className="size-4" /> {label}</button>
                    ))}
                  </div>
                </>
              ) : said ? <p>Good to hear. Thank you!</p> : (
                <>
                  <p>Sorry about that.</p>
                  <button type="button" onClick={() => start(m)} className="mt-1 font-semibold underline underline-offset-2">Ask us</button>
                </>
              )}
            </div>
          </article>
        )}
      </div>
    </>
  );
}
