"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, Download, File as FileIcon, Loader2, Mail, Paperclip, SendHorizontal, X } from "lucide-react";
import { ArticleRow, CloseButton, useOpening } from "@/components/messenger/messenger";
import { Person, Spinner, Team } from "@/components/messenger/parts";
import { Words } from "@/components/messenger/text";
import type { Messenger, Place } from "@/components/messenger/use-messenger";
import { dayOf, fileSize, timeOf } from "@/lib/chat/show";
import { deliverNews } from "@/lib/push/ping";
import type { ArticleLink, First, MyMessage, MyMessages, SupportFile } from "@/lib/support/types";
import { ACCEPT, call, Refused, uploadAsVisitor, visitorFileUrl } from "@/lib/support/visitor";
import { cn } from "@/lib/utils";

type Outgoing = { id: string; body: string; files: SupportFile[]; created_at: string; problem: string | null; refused: boolean };
const words = (e: unknown) => (e instanceof Error ? e.message : "That didn't work. Try again.");

export function Chat({ m, place }: { m: Messenger; place: Extract<Place, { view: "conversation" }> }) {
  const { id, prompt } = place;
  const { config, site, turn, visible } = m;
  const opening = useOpening(config);
  const [data, setData] = useState<MyMessages | null>(null);
  const [fresh, setFresh] = useState(!!place.fresh);
  const [missing, setMissing] = useState(false);
  const [out, setOut] = useState<Outgoing[]>([]);
  const [given, setGiven] = useState<{ email: string; name: string } | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const sending = useRef(false);
  const first = config.prompts.find((p) => p.id === prompt);
  const visitor = m.mine.visitor;
  const email = visitor?.email ?? given?.email ?? m.who()?.email;

  // A workflow may have something to say first.
  const [hello, setHello] = useState<First | null>(null);
  const asks = fresh && !prompt;
  useEffect(() => {
    if (!asks) return;
    let on = true;
    void call("support_first", { p_site: site, p_key: m.key(), p_who: m.who(), p_about: m.about() }).then((f) => on && setHello(f), () => {});
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asks, site]);

  const load = useCallback(async () => {
    const key = m.key();
    if (!key) return setMissing(true);
    try {
      const next = await call("support_read_mine", { p_key: key, p_conversation: id });
      // The team put it together with another one: go on there, once nothing is on its way.
      if (next?.id && next.id !== id && !sending.current) return m.go({ view: "conversation", id: next.id });
      setData(next);
      setMissing(!next);
      if (next) setOut((o) => o.filter((x) => !next.messages.some((y) => y.id === x.id)));
    } catch {
      // The next turn tries again.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => {
    if (!fresh) void load();
  }, [fresh, load, turn]);

  useEffect(() => {
    sending.current = out.length > 0;
  }, [out.length]);

  const last = data?.messages.at(-1)?.seq ?? 0;
  const lastTeam = data?.messages.findLast((x) => x.kind !== "visitor")?.seq ?? 0;
  useEffect(() => {
    const look = () => {
      const key = m.key();
      if (visible && key && lastTeam > 0 && document.visibilityState === "visible" && m.mine.conversations.find((c) => c.id === id)?.unread)
        void call("support_seen", { p_key: key, p_conversation: id, p_seq: lastTeam }).then(m.refresh, () => {});
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, lastTeam, id, m.mine]);

  const typing = m.typing?.conversation === id ? m.typing : null;
  useLayoutEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [last, out.length, typing, data?.status, visible, hello]);

  async function send(message: Outgoing, who = given) {
    setOut((o) => [...o.filter((x) => x.id !== message.id), { ...message, problem: null }]);
    try {
      const key = m.ensureKey();
      let mine = await call("support_send", {
        p_site: site, p_key: key, p_conversation: id, p_id: message.id, p_body: message.body, p_files: message.files,
        p_who: m.who(), p_about: m.about(), p_prompt: prompt ?? hello?.id ?? null,
      });
      // The message is there, whatever becomes of the address.
      if (who && !mine.visitor?.email) mine = await call("support_i_am", { p_site: site, p_key: key, p_name: who.name, p_email: who.email }).catch(() => mine);
      m.setMine(mine);
      setFresh(false);
      deliverNews();
      await load();
    } catch (e) {
      setOut((o) => o.map((x) => (x.id === message.id ? { ...x, problem: words(e), refused: e instanceof Refused } : x)));
    }
  }

  const shown: (MyMessage | (Outgoing & { kind: "out" }))[] = [...(data?.messages ?? []), ...out.map((o) => ({ ...o, kind: "out" as const }))];
  const face = data?.messages.findLast((x) => x.kind === "team")?.author ?? null;
  const askFirst = config.ask_email === "before" && !email && shown.length === 0;
  const askAfter = config.ask_email !== "never" && !!data && !email && !visitor?.known;
  // Buttons are there until they, or a person of the team, wrote something after them.
  const since = shown.findLastIndex((x) => x.kind !== "auto");
  const choices = askFirst || data?.status === "closed" ? null
    : shown.length === 0 ? hello?.messages.at(-1)?.choices
    : (shown.slice(since + 1) as MyMessage[]).findLast((x) => x.choices?.length)?.choices;
  const say = (body: string, files: SupportFile[] = []) => void send({ id: crypto.randomUUID(), body, files, created_at: new Date().toISOString(), problem: null, refused: false });
  const lastMine = shown.findLast((x) => x.kind === "visitor");

  return (
    <>
      <header className="flex h-16 shrink-0 items-center gap-2 bg-[var(--c)] px-2 text-[var(--ink)]">
        <button type="button" aria-label="Back" onClick={() => m.go({ view: m.mine.conversations.length ? "messages" : "home" })} className="flex size-9 items-center justify-center rounded-full outline-none hover:bg-black/10 focus-visible:ring-2 focus-visible:ring-current">
          <ChevronLeft className="size-5" />
        </button>
        {face ? <Person face={face} className="size-9 bg-white/90 text-[14px] text-[#141414]" /> : (
          <Team faces={config.team.slice(0, 3)} className="size-8 bg-white text-[12px] text-[#141414]" />
        )}
        <div className="min-w-0 flex-1 pl-0.5">
          <h1 className="truncate text-[15px] leading-tight font-semibold">{face?.name ?? config.name}</h1>
          <p className="truncate text-[12.5px] opacity-90">{opening.text || config.name}</p>
        </div>
        <CloseButton m={m} />
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4" role="log" aria-label="Messages">
        {!fresh && !data && !missing ? <Spinner /> : missing ? (
          <p className="py-10 text-center text-[14px] text-[#6b6b6b]">This conversation isn&apos;t here anymore.</p>
        ) : (
          <div className="space-y-1">
            {shown.length === 0 && (first ? (
              <Bubble mine={false} face={first.sender ?? { name: config.name, avatar: null }}><Words body={first.body} /></Bubble>
            ) : hello ? hello.messages.map((x, i) => (
              <Bubble key={i} mine={false} joined={i > 0} face={{ name: config.name, avatar: null }}>
                <Words body={x.body} articles={config.articles} onArticle={(a) => m.go({ view: "article", id: a, back: { view: "conversation", id, fresh: true } })} />
              </Bubble>
            )) : (
              <p className="mx-auto max-w-[34ch] py-4 text-center text-[14px] text-pretty text-[#6b6b6b]">{opening.open ? config.intro : config.away}</p>
            ))}
            {shown.map((x, i) => {
              const before = shown[i - 1];
              const day = !before || new Date(before.created_at).toDateString() !== new Date(x.created_at).toDateString();
              const own = x.kind === "visitor" || x.kind === "out";
              const author = "author" in x ? x.author : null;
              const same = !day && before && (before.kind === "visitor" || before.kind === "out") === own && ("author" in before ? before.author?.name : undefined) === author?.name;
              return (
                <div key={x.id}>
                  {day && <p className="py-3 text-center text-[12px] font-medium text-[#6b6b6b]">{dayOf(x.created_at)}</p>}
                  <Bubble mine={own} face={own ? null : (author ?? { name: config.name, avatar: null })} joined={!!same} dim={x.kind === "out" && !x.problem} title={timeOf(x.created_at)}>
                    {x.body && <Words body={x.body} articles={config.articles} onArticle={(a) => m.go({ view: "article", id: a, back: { view: "conversation", id } })} />}
                    {x.files.map((f) => <Attachment key={f.path} file={f} visitorKey={m.key()} />)}
                  </Bubble>
                  {x.kind === "out" && x.problem && (
                    <p role="alert" className="mt-1 text-right text-[12.5px] text-[#b42318]">
                      {x.problem} <button type="button" onClick={() => void send(x)} className="font-semibold underline underline-offset-2">Try again</button>
                    </p>
                  )}
                  {x === lastMine && i === shown.length - 1 && data && <p className="mt-1 text-right text-[12px] text-[#6b6b6b]">{data.seen >= (x as MyMessage).seq ? "Seen" : "Sent"}</p>}
                </div>
              );
            })}
            {!!choices?.length && (
              <div role="group" aria-label="Answers to choose from" className="flex flex-wrap justify-end gap-2 pt-3 pl-9">
                {choices.map((c) => (
                  <button key={c} type="button" onClick={() => say(c)} className="min-h-10 rounded-full bg-white px-4 py-2 text-left text-[14px] font-medium ring-1 ring-black/20 outline-none hover:bg-[#f5f4f1] focus-visible:ring-2 focus-visible:ring-[#141414]">{c}</button>
                ))}
              </div>
            )}
            {!opening.open && data && data.messages.length > 0 && !data.messages.some((x) => x.kind === "team") && <p className="mx-auto max-w-[34ch] pt-4 text-center text-[13px] text-pretty text-[#6b6b6b]">{config.away}</p>}
            {askAfter && <AskEmail m={m} />}
            {data?.status === "closed" && <Closed key={data.rating ?? 0} m={m} id={id} rating={data.rating} ask={config.ask_rating && data.messages.some((x) => x.kind === "team")} />}
            {typing && (
              <div className="flex items-center gap-2 pt-2 text-[13px] text-[#6b6b6b]" role="status">
                <span aria-hidden className="flex gap-1 rounded-full bg-[#f1f0ec] px-3 py-2.5">{[0, 1, 2].map((d) => <span key={d} style={{ animationDelay: `${d * 160}ms` }} className="size-1.5 animate-bounce rounded-full bg-[#8a8984] motion-reduce:animate-none" />)}</span>
                {typing.name || "Someone"} is writing
              </div>
            )}
          </div>
        )}
        <div ref={end} />
      </div>

      {missing ? null : askFirst ? <Introduce onDone={setGiven} /> : (
        <Writer
          m={m}
          id={id}
          text={place.text}
          suggest={shown.length === 0}
          onSend={say}
        />
      )}
    </>
  );
}

function Bubble({ mine, face, joined, dim, title, children }: { mine: boolean; face: { name: string; avatar: string | null } | null; joined?: boolean; dim?: boolean; title?: string; children: React.ReactNode }) {
  return (
    <div className={cn("flex items-end gap-2", mine && "justify-end", !joined && "pt-2")}>
      {!mine && face && (joined ? <span className="w-7 shrink-0" /> : <Person face={face} className="mb-0.5 size-7 self-start text-[11px]" />)}
      <div className="max-w-[80%]">
        {!mine && !joined && face && <p className="mb-0.5 pl-1 text-[12px] font-medium text-[#6b6b6b]">{face.name}</p>}
        <div title={title} className={cn("w-fit space-y-2 rounded-[18px] px-3.5 py-2 transition-opacity", mine ? "ml-auto rounded-br-md bg-[var(--c)] text-[var(--ink)]" : "rounded-bl-md bg-[#f1f0ec]", dim && "opacity-60")}>{children}</div>
      </div>
    </div>
  );
}

const addresses = new Map<string, Promise<string | null>>();
function Attachment({ file, visitorKey }: { file: SupportFile; visitorKey: string | null }) {
  const [url, setUrl] = useState<string | null>(null);
  const picture = /^image\/(png|jpeg|gif|webp)$/.test(file.mime);
  useEffect(() => {
    if (!picture || !visitorKey) return;
    let on = true;
    const found = addresses.get(file.path) ?? visitorFileUrl(visitorKey, file.path).catch(() => null);
    addresses.set(file.path, found);
    void found.then((u) => {
      if (!u) addresses.delete(file.path);
      if (on) setUrl(u);
    });
    return () => {
      on = false;
    };
  }, [picture, visitorKey, file.path]);
  async function save() {
    // Opened before waiting, or the browser takes it for an advert.
    const tab = window.open("", "_blank");
    const address = visitorKey ? await visitorFileUrl(visitorKey, file.path, picture ? undefined : file.name).catch(() => null) : null;
    if (tab && address) tab.location.href = address;
    else tab?.close();
  }
  if (picture)
    return (
      <button type="button" onClick={save} aria-label={`Open ${file.name}`} style={{ aspectRatio: file.width && file.height ? `${file.width} / ${file.height}` : "4 / 3" }} className="block max-h-72 w-52 max-w-full overflow-hidden rounded-xl bg-black/8">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {url && <img src={url} alt={file.name} className="size-full object-cover" />}
      </button>
    );
  return (
    <button type="button" onClick={save} className="flex w-full items-center gap-2 rounded-lg bg-black/6 px-2.5 py-2 text-left text-[13px]">
      <FileIcon className="size-4 shrink-0" />
      <span className="min-w-0 flex-1"><span className="block truncate font-medium">{file.name}</span><span className="opacity-75">{fileSize(file.size)}</span></span>
      <Download className="size-4 shrink-0" />
    </button>
  );
}

const field = "h-11 w-full rounded-xl bg-white px-3 text-[16px] ring-1 ring-black/15 outline-none placeholder:text-[#6b6b6b] focus:ring-2 focus:ring-[#141414]";
const solid = "h-11 rounded-xl bg-[var(--c)] px-4 text-[14px] font-semibold text-[var(--ink)] outline-none focus-visible:ring-3 focus-visible:ring-[#141414]/40 disabled:opacity-50";

/** Before the first message, where that's wanted. */
function Introduce({ onDone }: { onDone: (who: { name: string; email: string }) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  return (
    <form
      className="shrink-0 space-y-2 border-t p-4"
      onSubmit={(e) => {
        e.preventDefault();
        onDone({ name: name.trim(), email: email.trim() });
      }}
    >
      <p className="text-[14px] font-medium">Who are we talking to?</p>
      <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Your name" placeholder="Your name" autoComplete="name" maxLength={120} className={field} />
      <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Your email" placeholder="Your email" autoComplete="email" maxLength={320} className={field} />
      <button type="submit" className={cn(solid, "w-full")}>Start the conversation</button>
    </form>
  );
}

function AskEmail({ m }: { m: Messenger }) {
  const [email, setEmail] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="mt-4 rounded-2xl bg-[#f5f4f1] p-3.5"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          m.setMine(await call("support_i_am", { p_site: m.site, p_key: m.ensureKey(), p_email: email }));
        } catch (e) {
          setProblem(words(e));
          setBusy(false);
        }
      }}
    >
      <label htmlFor="chat-email" className="flex items-center gap-2 text-[14px] font-medium"><Mail className="size-4" /> Get the answer by email too</label>
      <div className="mt-2 flex gap-2">
        <input id="chat-email" required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" maxLength={320} className={field} />
        <button type="submit" disabled={busy} className={solid}>Save</button>
      </div>
      {problem && <p role="alert" className="mt-1.5 text-[13px] text-[#b42318]">{problem}</p>}
    </form>
  );
}

const FACES = [["😞", "Terrible"], ["🙁", "Bad"], ["😐", "Okay"], ["🙂", "Good"], ["🤩", "Great"]] as const;
function Closed({ m, id, rating, ask }: { m: Messenger; id: string; rating: number | null; ask: boolean }) {
  const [chosen, setChosen] = useState(rating);
  const [text, setText] = useState("");
  const [sent, setSent] = useState(false);
  const rate = (n: number, words?: string) => {
    setChosen(n);
    void call("support_rate", { p_key: m.ensureKey(), p_conversation: id, p_rating: n, p_text: words ?? null }).catch(() => {});
  };
  return (
    <div className="mt-5 rounded-2xl p-4 text-center ring-1 ring-black/10">
      <p className="text-[14px] font-semibold">This conversation is closed</p>
      <p className="text-[13px] text-[#6b6b6b]">Write again any time to open it.</p>
      {ask && (
        <>
          <p className="mt-4 text-[14px] font-medium">How did we do?</p>
          <div className="mt-2 flex justify-center gap-1.5">
            {FACES.map(([face, label], i) => (
              <button key={label} type="button" aria-label={label} title={label} aria-pressed={chosen === i + 1} onClick={() => rate(i + 1)} className={cn("size-11 rounded-full text-[26px] leading-none transition outline-none hover:scale-110 focus-visible:ring-2 focus-visible:ring-[#141414] motion-reduce:transition-none", chosen !== null && chosen !== i + 1 && "opacity-35 grayscale", chosen === i + 1 && "bg-[#f1f0ec]")}>{face}</button>
            ))}
          </div>
          {chosen !== null && (sent ? <p className="mt-2 text-[13px]">Thank you!</p> : (
            <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); rate(chosen, text); setSent(true); }}>
              <input value={text} onChange={(e) => setText(e.target.value)} aria-label="Anything to add?" placeholder="Anything to add?" maxLength={1000} className={field} />
              <button type="submit" className={solid}>Send</button>
            </form>
          ))}
        </>
      )}
    </div>
  );
}

type Upload = { id: string; name: string; done: SupportFile | null };
function Writer({ m, id, text: given = "", suggest, onSend }: { m: Messenger; id: string; text?: string; suggest: boolean; onSend: (body: string, files: SupportFile[]) => void }) {
  const [text, setText] = useState(given);
  const [files, setFiles] = useState<Upload[]>([]);
  const [problem, setProblem] = useState("");
  const [found, setFound] = useState<ArticleLink[]>([]);
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const said = useRef(0);
  const ready = files.every((f) => f.done) && (text.trim() !== "" || files.length > 0);

  useEffect(() => {
    if (m.visible && window.matchMedia("(pointer: fine)").matches) box.current?.focus();
  }, [m.visible]);

  // What may already be answered, while the question is being written.
  const question = suggest && m.config.articles.length > 0 && text.trim().length >= 12 ? text.trim() : "";
  useEffect(() => {
    if (!question) return;
    let on = true;
    const timer = setTimeout(() => void call("support_find", { p_site: m.site, p_query: question }).then((f) => on && setFound(f.slice(0, 3)), () => {}), 500);
    return () => {
      on = false;
      clearTimeout(timer);
    };
  }, [question, m.site]);

  async function attach(list: File[]) {
    setProblem("");
    if (files.length + list.length > 5) setProblem("A message holds up to 5 files.");
    await Promise.all(
      list.slice(0, 5 - files.length).map(async (file) => {
        const upload = { id: crypto.randomUUID(), name: file.name, done: null };
        setFiles((f) => [...f, upload]);
        try {
          const done = await uploadAsVisitor(m.site, m.ensureKey(), file, m.about());
          setFiles((f) => f.map((x) => (x.id === upload.id ? { ...x, done } : x)));
        } catch (e) {
          setProblem(words(e));
          setFiles((f) => f.filter((x) => x.id !== upload.id));
        }
      }),
    );
  }
  function send() {
    if (!ready) return;
    onSend(text.trim(), files.flatMap((f) => f.done ?? []));
    setText("");
    setFiles([]);
    setProblem("");
    box.current?.focus();
  }
  return (
    <div className="shrink-0 px-3 pb-3">
      {question && found.length > 0 && (
        <div className="mb-2 rounded-2xl p-1.5 ring-1 ring-black/10">
          <p className="px-3 pt-1.5 text-[12.5px] font-medium text-[#6b6b6b]">This may help right away</p>
          {found.map((a) => <ArticleRow key={a.id} a={a} onOpen={() => m.go({ view: "article", id: a.id, back: { view: "conversation", id, fresh: true, text } })} />)}
        </div>
      )}
      {problem && <p role="alert" className="mb-1.5 px-1 text-[13px] text-[#b42318]">{problem}</p>}
      <div className="rounded-2xl px-3 py-2 ring-1 ring-black/15 focus-within:ring-2 focus-within:ring-[#141414]">
        {files.length > 0 && (
          <ul className="mb-2 flex flex-wrap gap-1.5">
            {files.map((f) => (
              <li key={f.id} className="flex max-w-48 items-center gap-1.5 rounded-lg bg-[#f1f0ec] px-2 py-1 text-[12.5px]">
                {f.done ? <FileIcon className="size-3.5 shrink-0" /> : <Loader2 aria-label="Uploading" className="size-3.5 shrink-0 animate-spin" />}
                <span className="truncate">{f.name}</span>
                <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((all) => all.filter((x) => x.id !== f.id))}><X className="size-3.5" /></button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-end gap-1">
          <textarea
            ref={box}
            rows={1}
            value={text}
            maxLength={5000}
            aria-label="Your message"
            placeholder="Write a message"
            onChange={(e) => {
              setText(e.target.value);
              if (e.target.value.trim() && Date.now() - said.current > 2_500) {
                said.current = Date.now();
                m.say("typing", { from: "visitor", conversation: id });
              }
            }}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              send();
            }}
            onPaste={(e) => {
              const pasted = [...e.clipboardData.files];
              if (!pasted.length || e.clipboardData.types.includes("text/plain")) return;
              e.preventDefault();
              void attach(pasted);
            }}
            className="field-sizing-content max-h-36 min-h-9 min-w-0 flex-1 resize-none bg-transparent py-1.5 text-[16px] leading-6 outline-none placeholder:text-[#6b6b6b] sm:text-[15px]"
          />
          <input ref={picker} type="file" multiple hidden accept={ACCEPT} onChange={(e) => { void attach([...(e.target.files ?? [])]); e.target.value = ""; }} />
          <button type="button" aria-label="Attach a file" onClick={() => picker.current?.click()} className="flex size-9 shrink-0 items-center justify-center rounded-full text-[#6b6b6b] outline-none hover:bg-black/6 hover:text-[#141414] focus-visible:ring-2 focus-visible:ring-[#141414]"><Paperclip className="size-[18px]" /></button>
          <button type="button" aria-label="Send" disabled={!ready} onPointerDown={(e) => e.preventDefault()} onClick={send} className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[var(--c)] text-[var(--ink)] transition outline-none focus-visible:ring-3 focus-visible:ring-[#141414]/40 disabled:bg-[#eeede9] disabled:text-[#8a8984]"><SendHorizontal className="size-4" /></button>
        </div>
      </div>
    </div>
  );
}
