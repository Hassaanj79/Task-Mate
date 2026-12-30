"use client";

import { useState } from "react";
import Link from "next/link";
import { BadgeCheck, Building2, ChevronRight, Contact, Merge, Pencil, Plus, Unlink, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { useLevel, useShell } from "@/components/app/shell-context";
import { useChat } from "@/components/chat/chat-context";
import { useNow } from "@/components/messenger/parts";
import { RecordSearch } from "@/components/crm/link-picker";
import { accountSections } from "@/components/crm/getrepair-account";
import { LifecyclePill, Pill } from "@/components/crm/parts";
import { phoneLink, webLink } from "@/components/crm/quick-edit";
import { ago, called, FACES, useSites, useTags, VisitorFace } from "@/components/support/parts";
import { useSupport } from "@/components/support/support-context";
import { CustomerTasks } from "@/components/support/tasks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { saveRecord } from "@/lib/actions/crm";
import { fullTime } from "@/lib/chat/show";
import { relativeTime } from "@/lib/format";
import { fieldLabel, money, valueText } from "@/lib/crm/labels";
import { accountSets, isPlanFact } from "@/lib/support/account";
import { callSupport, CHATS, fetchInvoices, supportKeys, type OpenConversation, type SupportContact } from "@/lib/support/api";
import type { Site } from "@/lib/support/types";
import { zoneOf } from "@/lib/support/zone";
import { cn } from "@/lib/utils";

type Act = (work: Promise<{ error: string | null }>, said?: string) => Promise<boolean>;

/** Who the visitor is, as far as is known. */
export function Details({ open, site, act, onTag, onOpen, onNewTask, onMerge }: { onNewTask: () => void; /** Not there when there's nothing to merge. */ onMerge?: () => void; open: OpenConversation; site: Site | undefined; act: Act; onTag: (tag: string) => void; onOpen: (id: string) => void }) {
  const { conversation: c, visitor: v, contact, chats } = open;
  const { activeSlug } = useShell();
  const { canAnswer } = useSupport();
  const crm = useLevel("crm");
  const now = useNow(60_000);
  const [editing, setEditing] = useState(false);
  const name = called(v);
  const a = v.about;
  let country: string | undefined;
  try {
    country = a.country ? new Intl.DisplayNames(["en"], { type: "region" }).of(a.country) : undefined;
  } catch {
    country = a.country;
  }
  const zone = zoneOf(a.tz, now);
  const page = a.page && /^https?:\/\//.test(a.page) ? a.page : null;
  const rows: [string, React.ReactNode][] = [
    ["Page", page && <a key="p" href={page} target="_blank" rel="noopener noreferrer nofollow" title={page} className="underline underline-offset-2">{a.title || page.replace(/^https?:\/\//, "")}</a>],
    ["Came from", a.referrer?.replace(/^https?:\/\//, "").replace(/\/$/, "")],
    ["Place", [a.city, country].filter(Boolean).join(", ")],
    ["Their time", zone && `${zone.clock}, ${zone.apart}`],
    ["Time zone", zone && <span key="z" title={a.tz}>{zone.name}</span>],
    ["Browser", a.browser],
    ["Language", a.lang],
    ["First seen", <time key="f" dateTime={v.first_seen} title={fullTime(v.first_seen)}>{relativeTime(v.first_seen)}</time>],
    ["Last seen", <time key="l" dateTime={v.last_seen} title={fullTime(v.last_seen)}>{relativeTime(v.last_seen)}</time>],
    ["Their ID", v.external_id],
  ];
  const data = Object.entries(v.data);

  return (
    <div className="divide-y text-[13px]">
      <section className="p-4">
        <div className="flex items-start gap-3">
          <VisitorFace id={v.id} name={name} className="size-10" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{name}</p>
            {v.email ? <a href={`mailto:${v.email}`} className="block truncate text-muted-foreground hover:underline">{v.email}</a> : <p className="text-muted-foreground">No email address</p>}
          </div>
          {canAnswer && !v.external_id && <Button variant="ghost" size="icon-sm" aria-label="Change name and email" title="Change name and email" onClick={() => setEditing(!editing)}><Pencil /></Button>}
        </div>
        {v.email && (
          <p className="mt-2 flex items-start gap-1.5 text-xs text-muted-foreground">
            {v.email_ok ? <><BadgeCheck className="size-4 shrink-0 text-success" /> The address is confirmed to be theirs.</> : "They typed this address themselves. Don't share anything private on the strength of it."}
          </p>
        )}
        {editing && <Edit key={`${v.name}${v.email}`} open={open} act={act} onClose={() => setEditing(false)} />}
      </section>

      <Account open={open} />

      <section className="p-4">
        <h3 className="mb-2 text-xs font-semibold text-muted-foreground">Tags</h3>
        <Tags tags={c.tags} onTag={onTag} onChange={canAnswer ? (tags) => void act(callSupport("tag_support", { p_conversation: c.id, p_tags: tags })) : undefined} />
      </section>

      <CustomerTasks conversation={c.id} act={act} onNew={onNewTask} onOpen={onOpen} />

      <Chats chats={chats} current={c.id} now={now} onOpen={onOpen} onMerge={onMerge} />

      <section className="p-4">
        <h3 className="mb-2 text-xs font-semibold text-muted-foreground">Contact in the CRM</h3>
        {contact ? (
          <div className="flex items-center gap-2">
            <Contact className="size-4 shrink-0 text-muted-foreground" />
            {crm ? <Link href={`/${activeSlug}/crm/contacts/${contact.id}`} className="min-w-0 flex-1 truncate font-medium hover:underline">{contact.name}</Link> : <span className="min-w-0 flex-1 truncate font-medium">{contact.name}</span>}
            <LifecyclePill value={contact.lifecycle} />
            {canAnswer && <Button variant="ghost" size="icon-sm" aria-label="This isn't them" title="This isn't them" onClick={() => void act(callSupport("link_support_visitor", { p_visitor: v.id, p_unlink: true }))}><Unlink /></Button>}
          </div>
        ) : !canAnswer ? (
          <p className="text-muted-foreground">None linked yet.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {(v.name || v.email) && <Button variant="outline" size="sm" onClick={() => void act(callSupport("link_support_visitor", { p_visitor: v.id }), "Added to the CRM")}><Plus /> Add as a contact</Button>}
            {crm > 0 && <Find kind="contact" onPick={(id) => void act(callSupport("link_support_visitor", { p_visitor: v.id, p_contact: id }))} />}
          </div>
        )}
        {contact && <FromCrm contact={contact} />}
      </section>

      {contact && <Company key={contact.id} contact={contact} act={act} />}

      <section className="p-4">
        <h3 className="mb-2 text-xs font-semibold text-muted-foreground">Visit</h3>
        <Rows rows={rows} />
      </section>
      {data.length > 0 && (
        <section className="p-4">
          <h3 className="mb-2 text-xs font-semibold text-muted-foreground">From {site?.name ?? "the website"}</h3>
          <Rows rows={data.map(([k, x]) => [k.replaceAll("_", " "), typeof x === "boolean" ? (x ? "Yes" : "No") : String(x)])} />
        </section>
      )}
    </div>
  );
}

const FEW = 5;
/** Every conversation with them, the newest first, with the open one marked. */
function Chats({ chats, current, now, onOpen, onMerge }: { onMerge?: () => void; chats: OpenConversation["chats"]; current: string; now: number; onOpen: (id: string) => void }) {
  const { nameOf } = useChat();
  const sites = useSites();
  const [all, setAll] = useState(false);
  const shown = all ? chats : chats.slice(0, FEW);
  const many = (sites.data?.length ?? 0) > 1;
  return (
    <section className="p-4">
      <div className="mb-2 flex items-center gap-1">
        <h3 className="mr-auto text-xs font-semibold text-muted-foreground">All chats ({chats.length === CHATS ? `last ${CHATS}` : chats.length})</h3>
        {onMerge && <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={onMerge}><Merge /> Merge</Button>}
      </div>
      <ul className="-mx-2 space-y-0.5">
        {shown.map((o) => (
          <li key={o.id}>
            <button
              type="button" aria-current={o.id === current || undefined} onClick={() => o.id !== current && onOpen(o.id)}
              className={cn("block w-full rounded-md px-2 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring", o.id === current ? "tone-soft cursor-default" : "hover:bg-muted")}
            >
              <span className="flex items-baseline gap-2">
                <span className="min-w-0 flex-1 truncate text-foreground">{o.last_from !== "visitor" && "Team: "}{o.last_text || "No messages yet"}</span>
                <time dateTime={o.last_message_at} title={fullTime(o.last_message_at)} className="shrink-0 text-xs text-muted-foreground">{ago(o.last_message_at, now)}</time>
              </span>
              <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                <span data-tone={o.status === "open" ? "green" : undefined} className={cn("shrink-0 rounded-full px-1.5 leading-[18px] font-medium", o.status === "open" ? "tone-soft" : "border")}>{STATE[o.status]}</span>
                <span className="truncate">{[o.id === current && "This chat", o.assignee_id ? nameOf(o.assignee_id) : "Team inbox", many && sites.data?.find((s) => s.id === o.site_id)?.name].filter(Boolean).join(" · ")}</span>
                {o.rating && <span role="img" aria-label={`Rated ${o.rating} out of 5`} className="ml-auto shrink-0">{FACES[o.rating]}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {chats.length > FEW && <Button variant="ghost" size="sm" className="mt-1 -ml-2" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${chats.length}`}</Button>}
    </section>
  );
}
const STATE = { open: "Open", snoozed: "Snoozed", closed: "Closed" };

/** Their account in the GetRepair app, or what the CRM has of it, a section per subject. */
function Account({ open: { visitor: v, contact } }: { open: OpenConversation }) {
  const { orgId } = useSupport();
  const company = contact?.company;
  const invoices = useQuery({ queryKey: supportKeys.invoices(orgId, company?.id ?? ""), queryFn: () => fetchInvoices(orgId, company!.id), enabled: !!company });
  return accountSections(company?.getrepair, invoices.data, accountSets(v, contact)).map((s) =>
    s.name === "getrepair" ? (
      <section key={s.name} className="p-4">
        <h3 className="mb-2 text-xs font-semibold text-muted-foreground">{s.title}</h3>
        {s.body}
      </section>
    ) : (
      <details key={s.name} open={s.name === "billing"} className="group p-4">
        <summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-semibold text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
          {s.title}<ChevronRight aria-hidden className="ml-auto size-4 transition-transform group-open:rotate-90" />
        </summary>
        <div className="mt-2">{s.body}</div>
      </details>
    ),
  );
}

const facts = (set: object | null | undefined): [string, string][] =>
  Object.entries(set ?? {})
    .filter(([, value]) => value !== null && value !== undefined && value !== "" && !(Array.isArray(value) && !value.length))
    .map(([key, value]) => [key, valueText(value)]);

/** The rest of what the CRM has about the person. */
function FromCrm({ contact }: { contact: SupportContact }) {
  const { nameOf } = useChat();
  return (
    <div className="mt-3 space-y-3">
      <Rows
        rows={[
          ["Job title", contact.job_title],
          ["Phone", contact.phone && <a key="t" href={phoneLink(contact.phone)} className="hover:underline">{contact.phone}</a>],
          ["Owner", contact.owner_id && nameOf(contact.owner_id)],
        ]}
      />
      <Deals deals={contact.deals} />
      <More rows={facts(contact.properties)} />
    </div>
  );
}

/** The company they belong to in the CRM, or a way to say which one it is. */
function Company({ contact, act }: { contact: SupportContact; act: Act }) {
  const { activeSlug } = useShell();
  const crm = useLevel("crm");
  const { nameOf } = useChat();
  const [adding, setAdding] = useState(false);
  const { company: c } = contact;
  const link = (id: string) => act(saveRecord(activeSlug, "contact", contact.id, { company_id: id }), "Company linked");
  const site = c?.domain && webLink(c.domain);
  // Deals already listed under the person aren't said twice.
  const deals = c?.deals.filter((d) => !contact.deals.some((x) => x.id === d.id)) ?? [];
  return (
    <section className="p-4">
      <h3 className="mb-2 text-xs font-semibold text-muted-foreground">Company</h3>
      {c ? (
        <>
          <div className="flex items-center gap-2">
            <Building2 className="size-4 shrink-0 text-muted-foreground" />
            {crm ? <Link href={`/${activeSlug}/crm/companies/${c.id}`} className="min-w-0 flex-1 truncate font-medium hover:underline">{c.name}</Link> : <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>}
            <LifecyclePill value={c.lifecycle} />
            {crm === 2 && <Find kind="company" change onPick={(id) => void link(id)} />}
          </div>
          <div className="mt-3 space-y-3">
            <Rows
              rows={[
                ["Website", site ? <a key="w" href={site} target="_blank" rel="noopener noreferrer" className="hover:underline">{c.domain}</a> : c.domain],
                ["Phone", c.phone && <a key="t" href={phoneLink(c.phone)} className="hover:underline">{c.phone}</a>],
                ["Industry", c.industry],
                ["Address", c.address && <span key="a" title={c.address}>{c.address}</span>],
                ["Place", [c.city, [c.state, c.zip].filter(Boolean).join(" "), c.country].filter(Boolean).join(", ")],
                ["Owner", c.owner_id && nameOf(c.owner_id)],
              ]}
            />
            {c.description && <p className="line-clamp-4 break-words whitespace-pre-line text-muted-foreground" title={c.description}>{c.description}</p>}
            <Deals deals={deals} />
            <More rows={facts(c.properties)} />
          </div>
        </>
      ) : adding ? (
        <NewCompany contact={contact} act={act} link={link} onClose={() => setAdding(false)} />
      ) : (
        <>
          <p className="mb-2 text-muted-foreground">No company is linked to this contact yet.</p>
          {crm === 2 && (
            <div className="flex flex-wrap gap-2">
              <Find kind="company" onPick={(id) => void link(id)} />
              <Button variant="outline" size="sm" onClick={() => setAdding(true)}><Plus /> Add a company</Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function NewCompany({ contact, act, link, onClose }: { contact: SupportContact; act: Act; link: (id: string) => Promise<boolean>; onClose: () => void }) {
  const { activeSlug } = useShell();
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [busy, setBusy] = useState(false);
  // Kept, so that trying again after an error doesn't add it twice.
  const [made, setMade] = useState<string | null>(null);
  return (
    <form
      className="space-y-2.5"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        let id = made;
        if (!id) {
          const saving = saveRecord(activeSlug, "company", null, { name, domain: domain.trim() || null, lifecycle: contact.lifecycle });
          await act(saving);
          const saved = await saving;
          if (saved.error === null) id = saved.data.id;
          setMade(id);
        }
        const ok = id !== null && (await link(id));
        setBusy(false);
        if (ok) onClose();
      }}
    >
      <div className="space-y-1"><Label htmlFor="company-name">Name</Label><Input id="company-name" autoFocus required maxLength={300} disabled={made !== null} value={name} onChange={(e) => setName(e.target.value)} /></div>
      <div className="space-y-1"><Label htmlFor="company-domain">Website</Label><Input id="company-domain" maxLength={255} placeholder="example.com" disabled={made !== null} value={domain} onChange={(e) => setDomain(e.target.value)} /></div>
      <div className="flex gap-2"><Button type="submit" size="sm" disabled={busy || !name.trim()}>Add</Button><Button type="button" variant="ghost" size="sm" onClick={onClose}>Cancel</Button></div>
    </form>
  );
}

function Deals({ deals }: { deals: SupportContact["deals"] }) {
  const { activeSlug } = useShell();
  const crm = useLevel("crm");
  if (deals.length === 0) return null;
  return (
    <ul className="space-y-1.5" aria-label="Deals">
      {deals.map((d) => (
        <li key={d.id} className="flex items-center gap-2">
          {crm ? <Link href={`/${activeSlug}/crm/deals/${d.id}`} className="min-w-0 flex-1 truncate hover:underline">{d.name}</Link> : <span className="min-w-0 flex-1 truncate">{d.name}</span>}
          {d.amount !== null && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{money(Number(d.amount))}</span>}
          {d.stage && <Pill tone={d.stage.kind === "won" ? "good" : d.stage.kind === "lost" ? "warn" : "info"}>{d.stage.name}</Pill>}
        </li>
      ))}
    </ul>
  );
}

/** Fields of your own. The plan and status are under Account already. */
function More({ rows }: { rows: [string, string][] }) {
  const rest = rows.filter(([key]) => !isPlanFact(key));
  if (rest.length === 0) return null;
  return (
    <details>
      <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">More from the CRM ({rest.length})</summary>
      <div className="mt-2"><Rows rows={rest.map(([key, value]): [string, string] => [fieldLabel(key), value])} /></div>
    </details>
  );
}

function Rows({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-2 gap-y-1.5">
      {rows.filter(([, value]) => value).map(([label, value]) => (
        <div key={label} className="contents"><dt className="truncate text-muted-foreground first-letter:uppercase">{label}</dt><dd className="truncate">{value}</dd></div>
      ))}
    </dl>
  );
}

function Find({ kind, change = false, onPick }: { kind: "contact" | "company"; change?: boolean; onPick: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {change ? <Button variant="ghost" size="icon-sm" aria-label={`Change the ${kind}`} title={`Change the ${kind}`}><Pencil /></Button> : <Button variant="outline" size="sm">Find a {kind}</Button>}
      </PopoverTrigger>
      <PopoverContent className="w-72 p-0" align="end">
        <RecordSearch kind={kind} onPick={(r) => { setOpen(false); onPick(r.id); }} />
      </PopoverContent>
    </Popover>
  );
}

function Tags({ tags, onTag, onChange }: { tags: string[]; onTag: (tag: string) => void; /** Not there for who may only look. */ onChange?: (tags: string[]) => void }) {
  const [text, setText] = useState("");
  const used = useTags(!!onChange);
  return (
    <div className="space-y-2">
      {tags.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {tags.map((t) => (
            <li key={t} className="tone-soft flex items-center rounded-full pr-1 pl-2.5 text-xs leading-6 font-medium">
              <button type="button" onClick={() => onTag(t)} title={`Show all with ${t}`} className="hover:underline">{t}</button>
              {onChange ? <button type="button" aria-label={`Remove the tag ${t}`} onClick={() => onChange(tags.filter((x) => x !== t))} className="ml-1 rounded-full p-0.5 hover:bg-card"><X className="size-3" /></button> : <span className="w-1.5" />}
            </li>
          ))}
        </ul>
      )}
      {onChange && (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const next = text.trim().toLowerCase();
          setText("");
          if (next && !tags.includes(next)) onChange([...tags, next]);
        }}
      >
        <Input aria-label="Add a tag" placeholder="Add a tag" maxLength={40} value={text} onChange={(e) => setText(e.target.value)} className="h-7 text-[13px]" list="support-tags" />
        <datalist id="support-tags">{used.data?.filter((t) => !tags.includes(t)).map((t) => <option key={t} value={t} />)}</datalist>
      </form>
      )}
      {!onChange && tags.length === 0 && <p className="text-muted-foreground">None.</p>}
    </div>
  );
}

function Edit({ open: { visitor: v }, act, onClose }: { open: OpenConversation; act: Act; onClose: () => void }) {
  const [name, setName] = useState(v.name ?? "");
  const [email, setEmail] = useState(v.email ?? "");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="mt-3 space-y-2.5"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const ok = await act(callSupport("name_support_visitor", { p_visitor: v.id, p_name: name, p_email: email }));
        setBusy(false);
        if (!ok) return;
        toast.success("Saved");
        onClose();
      }}
    >
      <div className="space-y-1"><Label htmlFor="visitor-name">Name</Label><Input id="visitor-name" autoFocus maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></div>
      <div className="space-y-1"><Label htmlFor="visitor-email">Email</Label><Input id="visitor-email" type="email" maxLength={320} value={email} onChange={(e) => setEmail(e.target.value)} /></div>
      <div className="flex gap-2"><Button type="submit" size="sm" disabled={busy}>Save</Button><Button type="button" variant="ghost" size="sm" onClick={onClose}>Cancel</Button></div>
    </form>
  );
}
