"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { Building2, CalendarDays, CheckSquare, CircleDollarSign, Contact, FileText, Link2, Search, type LucideIcon } from "lucide-react";
import { useShell } from "@/components/app/shell-context";
import { useChat } from "@/components/chat/chat-context";
import { Face, ICON_BUTTON } from "@/components/chat/parts";
import { PriorityFlag } from "@/components/task/task-bits";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { appLinks, webLinks, type AppLink } from "@/lib/chat/text";
import type { Preview } from "@/lib/chat/unfurl";
import { priorityMeta } from "@/lib/constants";
import { money } from "@/lib/crm/labels";
import { AREA_TONE, stageTone, type Tone } from "@/lib/crm/tones";
import type { StageKind } from "@/lib/crm/types";
import type { TaskPriority } from "@/lib/database.types";
import { toLocalDay } from "@/lib/dates";
import { dueDateLabel } from "@/lib/format";
import { taskHref } from "@/lib/links";
import { createClient } from "@/lib/supabase/client";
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

type Stage = { id: string; name: string; kind: StageKind; position: number };
type Card = {
  title: string;
  note: string;
  /** The status or stage. */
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
    const { data: c } = await db.from("crm_companies").select("name, city, state, owner_id").eq("id", id).maybeSingle();
    return c && { title: c.name, note: join(c.city, c.state) || "Company", person: c.owner_id };
  }
  if (kind === "contacts") {
    const { data } = await db.from("crm_contacts").select("name, job_title, email, owner_id, company:crm_companies(name)").eq("id", id).maybeSingle();
    const c = data as unknown as { name: string; job_title: string | null; email: string | null; owner_id: string | null; company: { name: string } | null } | null;
    return c && { title: c.name, note: join(c.job_title, c.company?.name) || c.email || "Contact", person: c.owner_id };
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

function RecordCard({ link }: { link: AppLink }) {
  const { data: card } = useQuery({ queryKey: ["chat", "card", link.kind, link.id], queryFn: () => fetchCard(link), refetchOnWindowFocus: true });
  if (!card) return null;
  const { Icon, tone, label } = RECORD[link.kind];
  const { state, steps, day, priority } = card;
  const facts = state || day || card.person || card.amount != null || (priority && priority !== "none");
  return (
    <Link
      href={link.href}
      data-record
      aria-label={`${label}: ${card.title}`}
      className="block w-96 max-w-full overflow-hidden rounded-xl border bg-card text-foreground transition hover:border-border-strong hover:shadow-sm"
    >
      <span className="flex items-start gap-3 p-3">
        <span data-tone={tone} className="tone-soft flex size-9 shrink-0 items-center justify-center rounded-lg">
          <Icon className="size-[18px]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn("line-clamp-2 text-sm leading-snug font-semibold", card.done && "text-muted-foreground line-through")}>{card.title}</span>
          {card.note && <span className="block truncate text-xs text-muted-foreground">{card.note}</span>}
        </span>
        {card.amount != null && <span className="shrink-0 text-sm font-semibold tabular-nums">{money(card.amount)}</span>}
      </span>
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
    </Link>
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

type Found = { kind: Kind; id: string; title: string; note: string; href: string };

async function findRecords(orgId: string, slug: string, q: string): Promise<Found[]> {
  const db = createClient();
  const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const [tasks, deals, companies, contacts, docs] = await Promise.all([
    db.from("tasks").select("id, title, project_id, project:projects(name)").eq("org_id", orgId).is("archived_at", null).ilike("title", like).order("updated_at", { ascending: false }).limit(6),
    db.from("crm_deals").select("id, name, stage:crm_stages(name)").eq("org_id", orgId).ilike("name", like).order("updated_at", { ascending: false }).limit(5),
    // Without a word, only what is shared the most.
    q ? db.from("crm_companies").select("id, name").eq("org_id", orgId).ilike("name", like).limit(4) : null,
    q ? db.from("crm_contacts").select("id, name").eq("org_id", orgId).ilike("name", like).limit(4) : null,
    q ? db.from("docs").select("id, title").eq("org_id", orgId).ilike("title", like).limit(4) : null,
  ]);
  const rows = (res: { data: unknown } | null) =>
    (res?.data ?? []) as { id: string; title?: string; name?: string; project_id: string; project?: { name: string }; stage?: { name: string } }[];
  const crm = (kind: Exclude<Kind, "task" | "docs">, res: { data: unknown } | null): Found[] =>
    rows(res).map((r) => ({ kind, id: r.id, title: r.name ?? "", note: r.stage?.name ?? RECORD[kind].label, href: `/${slug}/crm/${kind}/${r.id}` }));
  return [
    ...rows(tasks).map((t): Found => ({ kind: "task", id: t.id, title: t.title ?? "", note: t.project?.name ?? "Task", href: taskHref(slug, t.project_id, t.id) })),
    ...crm("deals", deals),
    ...crm("companies", companies),
    ...crm("contacts", contacts),
    ...rows(docs).map((d): Found => ({ kind: "docs", id: d.id, title: d.title || "Untitled", note: "Document", href: `/${slug}/docs/${d.id}` })),
  ];
}

/** Finds a task, deal, company, contact or document, and gives its address. */
export function RecordPicker({ onPick, onClose }: { onPick: (url: string) => void; onClose: () => void }) {
  const { activeSlug } = useShell();
  const { orgId } = useChat();
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const { data: found = [], isPending } = useQuery({
    queryKey: ["chat", "records", orgId, q.trim()],
    queryFn: () => findRecords(orgId, activeSlug, q.trim()),
    placeholderData: (d) => d,
  });
  const active = Math.min(at, found.length - 1);
  const pick = (f: Found) => {
    onPick(window.location.origin + f.href);
    onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="gap-3 sm:max-w-md">
        <DialogTitle>Share a task or record</DialogTitle>
        <DialogDescription className="sr-only">People see it if they have access to it.</DialogDescription>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            autoFocus
            value={q}
            className="pl-9"
            placeholder="Find a task, deal, company, contact or document"
            aria-label="Find a task or record"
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
        <ul className="-mx-2 h-80 overflow-y-auto">
          {found.map((f, i) => {
            const { Icon, tone } = RECORD[f.kind];
            return (
              <li key={f.id}>
                <button
                  type="button"
                  onClick={() => pick(f)}
                  onPointerEnter={() => setAt(i)}
                  className={cn("flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left", i === active && "bg-accent")}
                >
                  <span data-tone={tone} className="tone-soft flex size-8 shrink-0 items-center justify-center rounded-md"><Icon className="size-4" /></span>
                  <span className="min-w-0">
                    <span className="block truncate text-[13.5px] font-medium">{f.title}</span>
                    <span className="block truncate text-xs text-secondary-foreground">{f.note}</span>
                  </span>
                </button>
              </li>
            );
          })}
          {found.length === 0 && !isPending && <li className="py-12 text-center text-sm text-muted-foreground">Nothing found. Try another word.</li>}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

export const RecordButton = ({ onClick }: { onClick: () => void }) => (
  <button type="button" aria-label="Share a task or record" title="Share a task or record" onClick={onClick} className={ICON_BUTTON}>
    <CheckSquare className="size-4" />
  </button>
);
