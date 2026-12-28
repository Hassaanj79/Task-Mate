"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { Building2, CalendarDays, CheckSquare, CircleDollarSign, Contact, FileText, Globe, IdCard, Link2, Mail, MapPin, Phone, Search, UserPlus, type LucideIcon } from "lucide-react";
import { useShell } from "@/components/app/shell-context";
import { useChat } from "@/components/chat/chat-context";
import { Face, ICON_BUTTON } from "@/components/chat/parts";
import { PriorityFlag } from "@/components/task/task-bits";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { appLinks, webLinks, type AppLink } from "@/lib/chat/text";
import type { Preview } from "@/lib/chat/unfurl";
import { priorityMeta } from "@/lib/constants";
import { LIFECYCLE, money, phoneLink } from "@/lib/crm/labels";
import { AREA_TONE, stageTone, type Tone } from "@/lib/crm/tones";
import type { Lifecycle, Properties, StageKind } from "@/lib/crm/types";
import type { TaskPriority } from "@/lib/database.types";
import { toLocalDay } from "@/lib/dates";
import { dueDateLabel } from "@/lib/format";
import { taskHref } from "@/lib/links";
import { createClient } from "@/lib/supabase/client";
import { factOf, PLAN } from "@/lib/support/account";
import { cn } from "@/lib/utils";

type Kind = AppLink["kind"];
/** What a record is called, and its icon and colour, as in the rest of the app. */
export const RECORD: Record<Kind, { label: string; Icon: LucideIcon; tone: Tone }> = {
  task: { label: "Task", Icon: CheckSquare, tone: AREA_TONE.tasks },
  deals: { label: "Deal", Icon: CircleDollarSign, tone: AREA_TONE.deals },
  companies: { label: "Company", Icon: Building2, tone: AREA_TONE.companies },
  contacts: { label: "Contact", Icon: Contact, tone: AREA_TONE.contacts },
  docs: { label: "Document", Icon: FileText, tone: "slate" },
};

/** A lead is a contact, but goes by its own name, icon and colour. */
const LEAD: (typeof RECORD)[Kind] = { label: "Lead", Icon: UserPlus, tone: AREA_TONE.leads };
const LIFECYCLE_TONE: Record<Lifecycle, Tone> = { lead: "blue", trialing: "violet", customer: "green", former: "amber", other: "slate" };
const kindOf = (lifecycle: Lifecycle) => ({ name: LIFECYCLE[lifecycle], tone: LIFECYCLE_TONE[lifecycle] });

type Stage = { id: string; name: string; kind: StageKind; position: number };
type Card = {
  title: string;
  note: string;
  lead?: boolean;
  /** How to reach them, and where they are. */
  details?: { Icon: LucideIcon; label: string; text: string; href?: string }[];
  /** The status, stage or kind. */
  state?: { name: string; color?: string; tone?: Tone };
  done?: boolean;
  person?: string | null;
  priority?: TaskPriority;
  /** A task's due date, or when a deal should close. */
  day?: { text: string; late: boolean } | null;
  amount?: number | null;
  /** How far a deal has come: which of how many stages. */
  steps?: { at: number; of: number };
};
/** The details that are filled in. Only a plain domain becomes a link. */
const details = (c: { email?: string | null; phone: string | null; domain?: string | null; place?: string }): Card["details"] => [
  ...(c.email ? [{ Icon: Mail, label: "Email", text: c.email, href: `mailto:${c.email}` }] : []),
  ...(c.phone ? [{ Icon: Phone, label: "Phone", text: c.phone, href: phoneLink(c.phone) }] : []),
  ...(c.domain ? [{ Icon: Globe, label: "Website", text: c.domain, href: /^[a-z0-9.-]+$/i.test(c.domain) ? `https://${c.domain}` : undefined }] : []),
  ...(c.place ? [{ Icon: MapPin, label: "Place", text: c.place }] : []),
];
const join = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(", ");

/** What a link is about. The reader's own access applies: without it there's no card. */
async function fetchCard({ kind, id }: Pick<AppLink, "kind" | "id">): Promise<Card | null> {
  const db = createClient();
  if (kind === "task") {
    const { data } = await db
      .from("tasks")
      .select("title, due_date, priority, assignee_id, status:task_statuses(name, category, color), project:projects(name)")
      .eq("id", id)
      .maybeSingle();
    const t = data as unknown as {
      title: string;
      due_date: string | null;
      priority: TaskPriority;
      assignee_id: string | null;
      status: { name: string; category: string; color: string | null } | null;
      project: { name: string } | null;
    } | null;
    if (!t) return null;
    const done = t.status?.category === "done";
    const due = dueDateLabel(t.due_date);
    return {
      title: t.title,
      note: t.project?.name ?? "",
      state: t.status ? { name: t.status.name, color: t.status.color ?? undefined } : undefined,
      done,
      person: t.assignee_id,
      priority: t.priority,
      day: due && { text: `Due ${due.text.replace(/^To/, "to")}`, late: due.overdue && !done },
    };
  }
  if (kind === "deals") {
    const { data } = await db
      .from("crm_deals")
      .select("name, amount, owner_id, close_date, stage:crm_stages(id, name, kind, position, pipeline:crm_pipelines(stages:crm_stages(id, name, kind, position))), company:crm_companies(name)")
      .eq("id", id)
      .maybeSingle();
    const d = data as unknown as {
      name: string;
      amount: number | null;
      owner_id: string | null;
      close_date: string | null;
      stage: (Stage & { pipeline: { stages: Stage[] } | null }) | null;
      company: { name: string } | null;
    } | null;
    if (!d) return null;
    const stages = [...(d.stage?.pipeline?.stages ?? [])].sort((a, b) => a.position - b.position);
    const open = stages.filter((s) => s.kind === "open");
    const { stage } = d;
    return {
      title: d.name,
      note: d.company && d.company.name !== d.name ? d.company.name : "",
      state: stage ? { name: stage.name, tone: stageTone(stage, stages) } : undefined,
      person: d.owner_id,
      amount: d.amount,
      day: d.close_date && stage?.kind === "open" ? { text: `Closes ${format(toLocalDay(d.close_date), "MMM d")}`, late: toLocalDay(d.close_date) < new Date(new Date().toDateString()) } : null,
      steps: stage && stage.kind !== "lost" && open.length > 1
        ? { at: stage.kind === "won" ? open.length : open.findIndex((s) => s.id === stage.id) + 1, of: open.length }
        : undefined,
    };
  }
  if (kind === "companies") {
    const { data } = await db.from("crm_companies").select("name, domain, phone, city, state, industry, lifecycle, owner_id, getrepair").eq("id", id).maybeSingle();
    const c = data as unknown as {
      name: string;
      domain: string | null;
      phone: string | null;
      city: string | null;
      state: string | null;
      industry: string | null;
      lifecycle: Lifecycle;
      owner_id: string | null;
      getrepair: Properties | null;
    } | null;
    if (!c) return null;
    const plan = factOf([c.getrepair], PLAN);
    return {
      title: c.name,
      note: join(c.industry, plan && (/\bplan$/i.test(plan) ? plan : `${plan} plan`)) || "Company",
      state: kindOf(c.lifecycle),
      details: details({ phone: c.phone, domain: c.domain, place: join(c.city, c.state) }),
      person: c.owner_id,
    };
  }
  if (kind === "contacts") {
    const { data } = await db.from("crm_contacts").select("name, job_title, email, phone, lifecycle, owner_id, company:crm_companies(name)").eq("id", id).maybeSingle();
    const c = data as unknown as {
      name: string;
      job_title: string | null;
      email: string | null;
      phone: string | null;
      lifecycle: Lifecycle;
      owner_id: string | null;
      company: { name: string } | null;
    } | null;
    if (!c) return null;
    const lead = c.lifecycle === "lead";
    return {
      title: c.name,
      note: join(c.job_title, c.company?.name) || (lead ? LEAD : RECORD.contacts).label,
      lead,
      state: kindOf(c.lifecycle),
      details: details({ email: c.email, phone: c.phone }),
      person: c.owner_id,
    };
  }
  const { data: doc } = await db.from("docs").select("title, excerpt").eq("id", id).maybeSingle();
  return doc && { title: doc.title || "Untitled", note: doc.excerpt || "Document" };
}

/** What the links in a message lead to: records of the app, and pages elsewhere. */
export function LinkCards({ body, web = true }: { body: string; web?: boolean }) {
  const { activeSlug } = useShell();
  if (!body.includes("://")) return null;
  const { origin } = window.location;
  return (
    <>
      {appLinks(body, origin, activeSlug).map((l) => <RecordCard key={l.id} link={l} />)}
      {web && webLinks(body, origin).map((href) => <WebCard key={href} href={href} />)}
    </>
  );
}

const useCard = (link: AppLink) =>
  useQuery({ queryKey: ["chat", "card", link.kind, link.id], queryFn: () => fetchCard(link), refetchOnWindowFocus: true });

/** What a link in a text is called: the record's name, for whoever can open it. */
export function RecordName({ link }: { link: AppLink }) {
  return useCard(link).data?.title || RECORD[link.kind].label;
}

function RecordCard({ link }: { link: AppLink }) {
  const { data: card } = useCard(link);
  if (!card) return null;
  const { Icon, tone, label } = card.lead ? LEAD : RECORD[link.kind];
  const { state, steps, day, priority } = card;
  const facts = state || day || card.person || card.amount != null || (priority && priority !== "none");
  return (
    <div
      data-record
      className="relative w-96 max-w-full overflow-hidden rounded-xl border bg-card text-foreground transition focus-within:border-border-strong hover:border-border-strong hover:shadow-sm"
    >
      <span className="flex items-start gap-3 p-3">
        <span data-tone={tone} className="tone-soft flex size-9 shrink-0 items-center justify-center rounded-lg">
          <Icon className="size-[18px]" />
        </span>
        <span className="min-w-0 flex-1">
          {/* The whole card opens the record, but for the links in it. */}
          <Link href={link.href} aria-label={`${label}: ${card.title}`} className="outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset">
            <span className={cn("line-clamp-2 text-sm leading-snug font-semibold [overflow-wrap:anywhere]", card.done && "text-muted-foreground line-through")}>{card.title}</span>
          </Link>
          {card.note && <span className="block truncate text-xs text-muted-foreground">{card.note}</span>}
        </span>
        {card.amount != null && <span className="shrink-0 text-sm font-semibold tabular-nums">{money(card.amount)}</span>}
      </span>
      {!!card.details?.length && (
        <span className="flex flex-wrap gap-x-4 gap-y-1 px-3 pb-3 text-xs">
          {card.details.map(({ Icon, label, text, href }) => (
            <span key={label} title={label} className="inline-flex max-w-full min-w-0 items-center gap-1.5 text-secondary-foreground">
              <Icon aria-label={label} className="size-3.5 shrink-0 text-muted-foreground" />
              {href ? (
                <a
                  href={href}
                  {...(href.startsWith("https:") && { target: "_blank", rel: "noopener noreferrer" })}
                  className="relative z-10 truncate underline-offset-2 hover:text-foreground hover:underline"
                >
                  {text}
                </a>
              ) : (
                <span className="truncate">{text}</span>
              )}
            </span>
          ))}
        </span>
      )}
      {facts && (
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t bg-muted/60 px-3 py-2 text-xs">
          {state && (
            <span
              data-tone={state.tone}
              className={cn("rounded-md px-1.5 py-0.5 font-medium", state.tone ? "tone-soft" : "inline-flex items-center gap-1.5 border bg-card")}
            >
              {!state.tone && <span className="size-2 rounded-full" style={{ background: state.color ?? "var(--muted-foreground)" }} />}
              {state.name}
            </span>
          )}
          {steps && (
            <span data-tone={state?.tone} role="img" aria-label={`Stage ${steps.at} of ${steps.of}`} className="flex w-20 gap-0.5">
              {Array.from({ length: steps.of }, (_, i) => (
                <span key={i} className={cn("h-1 flex-1 rounded-full", i < steps.at ? "tone-dot" : "bg-border-strong")} />
              ))}
            </span>
          )}
          {priority && priority !== "none" && (
            <span title={`Priority: ${priorityMeta(priority).label}`}><PriorityFlag priority={priority} /></span>
          )}
          {day && (
            <span className={cn("inline-flex items-center gap-1", day.late ? "font-medium text-destructive" : "text-secondary-foreground")}>
              <CalendarDays className="size-3.5" /> {day.text}
            </span>
          )}
          {card.person && <Person id={card.person} />}
        </span>
      )}
    </div>
  );
}

function Person({ id }: { id: string }) {
  const { nameOf } = useChat();
  return (
    <span className="ml-auto inline-flex min-w-0 items-center gap-1.5 text-secondary-foreground">
      <Face id={id} dot={false} /> <span className="truncate">{nameOf(id)}</span>
    </span>
  );
}

function WebCard({ href }: { href: string }) {
  const { data } = useQuery({
    queryKey: ["chat", "preview", href],
    queryFn: async (): Promise<Preview | null> => {
      const res = await fetch(`/api/unfurl?url=${encodeURIComponent(href)}`);
      return res.ok ? res.json() : null;
    },
    staleTime: Infinity,
    retry: false,
  });
  const [broken, setBroken] = useState(false);
  if (!data) return null;
  const image = broken ? null : data.image;
  // eslint-disable-next-line @next/next/no-img-element
  const picture = (style: string) => image && <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} className={style} />;
  // A link to a picture is the picture.
  if (!data.title)
    return image ? (
      <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`Picture from ${data.site}`} className="block h-52 max-w-full overflow-hidden rounded-xl border bg-muted">
        {picture("h-full max-w-full object-contain")}
      </a>
    ) : null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="flex w-[28rem] max-w-full overflow-hidden rounded-xl border bg-card text-foreground transition hover:border-border-strong hover:shadow-sm"
    >
      <span className="min-w-0 flex-1 p-3">
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Link2 className="size-3 shrink-0" /> <span className="truncate">{data.site}</span></span>
        <span className="mt-0.5 line-clamp-2 text-sm leading-snug font-semibold">{data.title}</span>
        {data.text && <span className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{data.text}</span>}
      </span>
      {image && <span className="w-28 shrink-0 bg-muted sm:w-36">{picture("size-full max-h-32 object-cover")}</span>}
    </a>
  );
}

// -- Choosing a record to share ---------------------------------------------------

type Found = { kind: Kind; lead?: boolean; id: string; title: string; note: string; href: string };
type Only = Kind | "leads";
const FILTERS: { only: Only | null; name: string }[] = [
  { only: null, name: "All" },
  { only: "leads", name: "Leads" },
  { only: "contacts", name: "Contacts" },
  { only: "companies", name: "Companies" },
  { only: "deals", name: "Deals" },
  { only: "task", name: "Tasks" },
  { only: "docs", name: "Documents" },
];

/** The latest ones that fit; without a word, simply the latest. */
async function findRecords(orgId: string, slug: string, q: string, only: Only | null): Promise<Found[]> {
  const db = createClient();
  const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const wants = (kind: Only) => only === null || only === kind;
  const most = only ? 25 : 5;
  const latest = { ascending: false };
  const people = () => {
    // Its search column has the email address and phone number too.
    const found = db.from("crm_contacts").select("id, name, email, phone, lifecycle, company:crm_companies(name)").eq("org_id", orgId).ilike("search", like);
    return (only === "leads" ? found.eq("lifecycle", "lead") : found).order("updated_at", latest).limit(most);
  };
  const [tasks, contacts, companies, deals, docs] = await Promise.all([
    wants("task") ? db.from("tasks").select("id, title, project_id, project:projects(name)").eq("org_id", orgId).is("archived_at", null).ilike("title", like).order("updated_at", latest).limit(most) : null,
    wants("contacts") || only === "leads" ? people() : null,
    wants("companies") ? db.from("crm_companies").select("id, name, city, state, domain").eq("org_id", orgId).ilike("search", like).order("updated_at", latest).limit(most) : null,
    wants("deals") ? db.from("crm_deals").select("id, name, stage:crm_stages(name)").eq("org_id", orgId).ilike("name", like).order("updated_at", latest).limit(most) : null,
    // Without a word, only what is shared the most.
    wants("docs") && (q || only) ? db.from("docs").select("id, title").eq("org_id", orgId).ilike("title", like).order("updated_at", latest).limit(most) : null,
  ]);
  const rows = <T,>(res: { data: unknown } | null) => (res?.data ?? []) as T[];
  const crm = (kind: Exclude<Kind, "task" | "docs">, id: string) => ({ kind, id, href: `/${slug}/crm/${kind}/${id}` });
  type Named = { id: string; name: string };
  return [
    ...rows<{ id: string; title: string; project_id: string; project: { name: string } | null }>(tasks).map(
      (t): Found => ({ kind: "task", id: t.id, title: t.title, note: t.project?.name ?? "Task", href: taskHref(slug, t.project_id, t.id) }),
    ),
    ...rows<Named & { email: string | null; phone: string | null; lifecycle: Lifecycle; company: { name: string } | null }>(contacts).map(
      (c): Found => {
        const lead = c.lifecycle === "lead";
        const more = [c.company?.name, c.email, c.phone].filter((x) => x !== c.name);
        return { ...crm("contacts", c.id), lead, title: c.name, note: join(...more) || (lead ? LEAD : RECORD.contacts).label };
      },
    ),
    ...rows<Named & { city: string | null; state: string | null; domain: string | null }>(companies).map(
      (c): Found => ({ ...crm("companies", c.id), title: c.name, note: join(c.city, c.state) || c.domain || "Company" }),
    ),
    ...rows<Named & { stage: { name: string } | null }>(deals).map((d): Found => ({ ...crm("deals", d.id), title: d.name, note: d.stage?.name ?? "Deal" })),
    ...rows<{ id: string; title: string }>(docs).map((d): Found => ({ kind: "docs", id: d.id, title: d.title || "Untitled", note: "Document", href: `/${slug}/docs/${d.id}` })),
  ];
}

/** Finds a lead, contact, company, deal, task or document, and gives its address. */
export function RecordPicker({ onPick, onClose }: { onPick: (url: string) => void; onClose: () => void }) {
  const { activeSlug } = useShell();
  const { orgId } = useChat();
  const [q, setQ] = useState("");
  const [only, setOnly] = useState<Only | null>(null);
  const [at, setAt] = useState(0);
  const { data: found = [], isPending } = useQuery({
    queryKey: ["chat", "records", orgId, only, q.trim()],
    queryFn: () => findRecords(orgId, activeSlug, q.trim(), only),
    // While typing, not after choosing something else to look for.
    placeholderData: (d, before) => (before?.queryKey[3] === only ? d : undefined),
  });
  const active = Math.min(at, found.length - 1);
  const pick = (f: Found) => {
    onPick(window.location.origin + f.href);
    onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="gap-3 sm:max-w-md">
        <DialogTitle>Share a record</DialogTitle>
        <DialogDescription className="sr-only">People see it if they have access to it.</DialogDescription>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            autoFocus
            value={q}
            className="pl-9"
            placeholder="Name, email address or phone number"
            aria-label="Find a record"
            onChange={(e) => {
              setQ(e.target.value);
              setAt(0);
            }}
            onKeyDown={(e) => {
              if (!found.length || !["ArrowDown", "ArrowUp", "Enter"].includes(e.key)) return;
              e.preventDefault();
              if (e.key === "Enter") pick(found[active]);
              else setAt((active + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length);
            }}
          />
        </div>
        <div role="group" aria-label="What to look for" className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.name}
              type="button"
              aria-pressed={only === f.only}
              // The arrow keys keep working in the text box.
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setOnly(f.only);
                setAt(0);
              }}
              className={cn(
                "rounded-full border px-2.5 py-1 text-xs font-medium outline-none transition focus-visible:ring-2 focus-visible:ring-ring/50",
                only === f.only ? "border-transparent bg-primary-solid text-white" : "text-secondary-foreground hover:bg-accent",
              )}
            >
              {f.name}
            </button>
          ))}
        </div>
        <ul className="-mx-2 h-80 overflow-y-auto">
          {found.map((f, i) => {
            const { Icon, tone, label } = f.lead ? LEAD : RECORD[f.kind];
            return (
              <li key={f.id}>
                <button
                  type="button"
                  onClick={() => pick(f)}
                  onPointerEnter={() => setAt(i)}
                  className={cn("flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left", i === active && "bg-accent")}
                >
                  <span data-tone={tone} className="tone-soft flex size-8 shrink-0 items-center justify-center rounded-md"><Icon className="size-4" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-medium">{f.title}</span>
                    <span className="block truncate text-xs text-secondary-foreground">{f.note}</span>
                  </span>
                  {only === null && <span className="shrink-0 text-xs text-muted-foreground">{label}</span>}
                </button>
              </li>
            );
          })}
          {found.length === 0 && !isPending && <li className="py-12 text-center text-sm text-muted-foreground">{q.trim() ? "Nothing found. Try another word." : "Nothing here yet."}</li>}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

export const RecordButton = ({ onClick }: { onClick: () => void }) => (
  <button type="button" aria-label="Share a lead, contact, company, deal or task" title="Share a lead, contact, company, deal or task" onClick={onClick} className={ICON_BUTTON}>
    <IdCard className="size-4" />
  </button>
);
