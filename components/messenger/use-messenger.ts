"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen, type Live } from "@/lib/chat/live";
import { mayShow } from "@/lib/support/domains";
import type { About, Mine, SiteConfig, Who } from "@/lib/support/types";
import { browserName, call, newKey, Refused, visitorClient } from "@/lib/support/visitor";

const NOBODY: Mine = { visitor: null, conversations: [] };

export type Place =
  | { view: "home" | "messages" | "help" }
  | { view: "conversation"; id: string; fresh?: boolean; prompt?: string; text?: string }
  | { view: "article"; id: string; back: Place };

/** Who types in which conversation. */
export type Typing = { conversation: string; name: string } | null;

/**
 * Everything the chat knows, and its line to the website it's shown on
 * (public/messenger.js). Opened by itself, from the link in an email, it has
 * no website around it.
 */
export function useMessenger(site: string, saved: SiteConfig, where: { country?: string; city?: string }) {
  const [state, setState] = useState<"starting" | "on" | "refused">("starting");
  const [framed, setFramed] = useState(true);
  const [visible, setVisible] = useState(false);
  const [mine, setMine] = useState<Mine>(NOBODY);
  const [team, setTeam] = useState(saved.team);
  const config = useMemo(() => ({ ...saved, team }), [saved, team]);
  const [problem, setProblem] = useState<string | null>(null);
  /** Something that may go by itself, such as no connection. */
  const [passing, setPassing] = useState(false);
  const [place, go] = useState<Place>({ view: "home" });
  /** Counts up whenever something may have changed. */
  const [turn, setTurn] = useState(0);
  const [joined, setJoined] = useState(false);
  const [typing, setTyping] = useState<Typing>(null);

  const key = useRef<string | null>(null);
  const who = useRef<Who | null>(null);
  const page = useRef<About>({});
  const origin = useRef<string | null>(null);
  const live = useRef<Live | null>(null);
  const told = useRef(new Map<string, string>());

  const about = useCallback(
    (): About => ({
      ...page.current,
      ...where,
      browser: browserName(navigator.userAgent),
      lang: navigator.language,
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }),
    [where],
  );
  const post = useCallback((message: Record<string, unknown>) => {
    if (origin.current) window.parent.postMessage(message, origin.current);
  }, []);
  const saveKey = useCallback(
    (next: string) => {
      key.current = next;
      if (origin.current) post({ tm: "key", key: next });
      else localStorage.setItem(`site-chat:${site}`, next);
    },
    [post, site],
  );
  /** Made when there's something to say; just looking leaves no trace. */
  const ensureKey = useCallback(() => {
    if (!key.current) saveKey(newKey());
    return key.current!;
  }, [saveKey]);

  const refresh = useCallback(async () => {
    const signed = !!who.current?.hash;
    if (!key.current && !signed) return setMine(NOBODY);
    const hello = () => call("support_hello", { p_site: site, p_key: ensureKey(), p_who: who.current, p_about: about() });
    const greet = async () => {
      setMine(await hello());
      setProblem(null);
      setTurn((n) => n + 1);
    };
    try {
      await greet();
    } catch (e) {
      if (e instanceof Refused && e.other) {
        // The website's own sign-in changed hands: start anew for this person.
        saveKey(newKey());
        go({ view: "home" });
        return setMine(await hello().catch(() => NOBODY));
      }
      if (e instanceof Refused && signed) {
        // Goes on as with anyone; whoever runs the website can see why.
        console.warn(`SiteChat: ${e.message}`);
        who.current = { ...who.current, hash: undefined, id: undefined };
        return greet().catch(() => setMine(NOBODY));
      }
      setProblem(e instanceof Error ? e.message : null);
      setPassing(!(e instanceof Refused));
    }
  }, [site, about, ensureKey, saveKey]);

  // The website says who, where and when.
  useEffect(() => {
    if (window.parent === window) {
      const link = new URLSearchParams(window.location.hash.slice(1));
      const saved = `site-chat:${site}`;
      if (link.get("k")) localStorage.setItem(saved, link.get("k")!);
      // The key shouldn't stay in the address, to be copied along with it.
      if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
      key.current = localStorage.getItem(saved);
      const id = link.get("c");
      const article = link.get("a");
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFramed(false);
      setVisible(true);
      setState("on");
      if (id) go({ view: "conversation", id });
      else if (article) go({ view: "article", id: article, back: { view: "help" } });
      return void refresh();
    }
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window.parent || typeof e.data?.tm !== "string") return;
      const m = e.data;
      if (m.tm === "init") {
        // The browser says where the message is from, so this can't be made up.
        if (!mayShow(saved.domains, e.origin)) return setState("refused");
        origin.current = e.origin;
        key.current = typeof m.key === "string" ? m.key : null;
        who.current = m.who ?? null;
        page.current = m.page ?? {};
        setVisible(m.visible === true);
        setState("on");
        return void refresh();
      }
      if (e.origin !== origin.current) return;
      if (m.tm === "visible") setVisible(m.visible === true);
      else if (m.tm === "page") page.current = m.page ?? {};
      else if (m.tm === "who") {
        who.current = m.who ?? null;
        void refresh();
      } else if (m.tm === "view") go({ view: m.view === "help" ? "help" : "messages" });
      else if (m.tm === "conversation") go({ view: "conversation", id: String(m.id) });
      else if (m.tm === "article") go({ view: "article", id: String(m.id), back: { view: "help" } });
      else if (m.tm === "prompt") go({ view: "conversation", id: crypto.randomUUID(), fresh: true, prompt: String(m.id) });
      else if (m.tm === "write") go({ view: "conversation", id: crypto.randomUUID(), fresh: true, text: String(m.text) });
    };
    window.addEventListener("message", onMessage);
    window.parent.postMessage({ tm: "ready" }, "*");
    return () => window.removeEventListener("message", onMessage);
  }, [site, saved.domains, refresh]);

  // News, without what it is: that's then read with the key.
  const topic = mine.visitor?.live;
  useEffect(() => {
    if (!topic) return;
    let quiet: ReturnType<typeof setTimeout> | undefined;
    const line = listen(`support-live:${topic}`, {
      open: true,
      client: visitorClient() as never,
      on: {
        change: () => {
          setTyping(null);
          void refresh();
        },
        typing: (p) => {
          if (p.from !== "team") return;
          clearTimeout(quiet);
          setTyping({ conversation: String(p.conversation), name: String(p.name ?? "").slice(0, 40) });
          quiet = setTimeout(() => setTyping(null), 5_000);
        },
      },
      onState: (is) => {
        setJoined(is);
        if (is) void refresh();
      },
    });
    live.current = line;
    return () => {
      clearTimeout(quiet);
      live.current = null;
      line.stop();
    };
  }, [topic, refresh]);
  useEffect(() => {
    if (!topic) return;
    const every = joined ? 120_000 : visible ? 6_000 : 30_000;
    const timer = setInterval(() => document.visibilityState === "visible" && void refresh(), every);
    return () => clearInterval(timer);
  }, [topic, joined, visible, refresh]);

  // The first try failed: there's no line to hear news on yet.
  useEffect(() => {
    if (!problem || !passing || state !== "on") return;
    const again = () => void refresh();
    const timer = setInterval(again, 10_000);
    window.addEventListener("online", again);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", again);
    };
  }, [problem, passing, state, refresh]);
  // Back in the tab, or online again: anything may have happened.
  useEffect(() => {
    if (!topic) return;
    const look = () => document.visibilityState === "visible" && void refresh();
    window.addEventListener("online", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      window.removeEventListener("online", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, [topic, refresh]);

  // Which conversation is open, so the website can go on with it on its next page.
  const at = place.view === "conversation" && mine.conversations.some((c) => c.id === place.id) ? place.id : null;
  useEffect(() => {
    if (state === "on") post({ tm: "at", id: at });
  }, [at, state, post]);
  // The website doesn't hear keys that are pressed in here.
  useEffect(() => {
    if (!framed) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && !e.isComposing && post({ tm: "close" });
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [framed, post]);

  // Who is online changes while the page stays open.
  useEffect(() => {
    if (!visible || state !== "on") return;
    const look = () => {
      if (document.visibilityState === "visible") void call("support_faces", { p_site: site }).then(setTeam, () => {});
    };
    look();
    const timer = setInterval(look, 60_000);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [site, visible, state]);

  // The number on the button, and a bubble with a new answer.
  const unread = mine.conversations.reduce((n, c) => n + c.unread, 0);
  useEffect(() => {
    if (state !== "on") return;
    const latest = mine.conversations.find((c) => c.unread > 0 && c.last_from === "team");
    const fresh = latest && told.current.get(latest.id) !== latest.last_message_at;
    if (latest) told.current.set(latest.id, latest.last_message_at);
    post({ tm: "unread", count: unread, news: fresh ? { id: latest.id, name: latest.author?.name, avatar: latest.author?.avatar, text: latest.last_text, at: latest.last_message_at } : null });
  }, [state, unread, mine, post]);

  return useMemo(
    () => ({
      site, config, state, framed, visible, mine, unread, problem, place, go, turn, typing, joined,
      refresh, setMine, ensureKey, about, post,
      who: () => who.current,
      key: () => key.current,
      say: (event: string, payload: Record<string, unknown>) => live.current?.send(event, payload),
    }),
    [site, config, state, framed, visible, mine, unread, problem, place, turn, typing, joined, refresh, ensureKey, about, post],
  );
}
export type Messenger = ReturnType<typeof useMessenger>;
