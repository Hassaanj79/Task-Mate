import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ListChecks, ListTree, Tags } from "lucide-react";
import { ToneIcon } from "@/components/app/tone-icon";
import { ActivityComposer, ActivityItem } from "@/components/crm/activities";
import { DealProductsCard } from "@/components/crm/deal-products";
import { ChangeItem } from "@/components/crm/changes";
import { AccountTop, accountSections } from "@/components/crm/getrepair-account";
import { Badge, TextLink } from "@/components/crm/parts";
import { ReachOut } from "@/components/crm/peek";
import { EditableDetails, LifecycleSelect } from "@/components/crm/quick-edit";
import { RecordCards, type RecordCard } from "@/components/crm/record-cards";
import { RecordActions, StageBar } from "@/components/crm/record-header";
import { RecordChats } from "@/components/crm/record-chats";
import { chatsWith } from "@/lib/crm/chats-with";
import { RecordTasksCard } from "@/components/crm/record-tasks";
import { RecordTabs } from "@/components/crm/record-tabs";
import { Related, type RelatedList } from "@/components/crm/related";
import { shortDay } from "@/components/reports/format";
import { Card } from "@/components/reports/parts";
import { dayKey } from "@/lib/dates";
import { allFields, sectionsOf, shownFields } from "@/lib/crm/fields";
import { aboutRecord, fieldLabel, money, valueText } from "@/lib/crm/labels";
import { namesIn, or404, pageNumber, readSearch, type Search } from "@/lib/crm/pages";
import { layoutCookie, sectionCard } from "@/lib/crm/record-layout";
import {
  fieldRows,
  getCompany,
  getContact,
  getDeal,
  listActivities,
  listChanges,
  listContacts,
  listDeals,
  type Company,
  type Contact,
  type Deal,
} from "@/lib/crm/service";
import { accountRows, personRows } from "@/lib/crm/account-view";
import { companyInvoices } from "@/lib/crm/invoices";
import { tasksOf } from "@/lib/crm/record-tasks";
import { crmSession } from "@/lib/crm/session";
import type { Properties } from "@/lib/crm/types";
import type { ApiContext } from "@/lib/api/auth";

const LOG_PAGE = 50;
const RELATED = 10;

type Loaded =
  | { kind: "company"; record: Company }
  | { kind: "contact"; record: Contact }
  | { kind: "deal"; record: Deal };

async function load(ctx: ApiContext, section: string, id: string): Promise<Loaded> {
  if (section === "companies") return { kind: "company", record: await or404(getCompany(ctx, id)) };
  if (section === "contacts") return { kind: "contact", record: await or404(getContact(ctx, id)) };
  if (section === "deals") return { kind: "deal", record: await or404(getDeal(ctx, id)) };
  notFound();
}

const dealRow = (d: Deal) => ({
  id: d.id,
  name: d.name,
  note: [d.stage.name, d.amount !== null && money(d.amount)].filter(Boolean).join(" · "),
});

async function relatedTo(ctx: ApiContext, { kind, record }: Loaded, base: string): Promise<RelatedList[]> {
  const contactRow = (c: Contact) => ({ id: c.id, name: c.name, note: c.job_title ?? c.email ?? c.phone ?? "" });
  if (kind === "company") {
    const [contacts, deals] = await Promise.all([
      listContacts(ctx, { company_id: record.id, limit: RELATED }),
      listDeals(ctx, { company_id: record.id, limit: RELATED }),
    ]);
    const preset = { company_id: { id: record.id, name: record.name } };
    return [
      {
        kind: "contact",
        title: "Contacts",
        rows: contacts.data.map(contactRow),
        total: contacts.total,
        preset: { ...preset, lifecycle: record.lifecycle },
        link: { company_id: record.id },
        more: `${base}/contacts?company_id=${record.id}`,
      },
      {
        kind: "deal",
        title: "Deals",
        rows: deals.data.map(dealRow),
        total: deals.total,
        preset,
        link: { company_id: record.id },
        more: `${base}/deals?view=list&company_id=${record.id}`,
      },
    ];
  }
  const company: RelatedList = {
    kind: "company",
    title: "Company",
    rows: record.company ? [{ ...record.company, note: "" }] : [],
    total: 0,
    preset: kind === "contact" ? { lifecycle: record.lifecycle } : {},
    on: { kind, id: record.id },
  };
  if (kind === "contact") {
    const deals = await listDeals(ctx, { contact_id: record.id, limit: RELATED });
    return [
      company,
      {
        kind: "deal",
        title: "Deals",
        rows: deals.data.map(dealRow),
        total: deals.total,
        preset: {
          contact_id: { id: record.id, name: record.name },
          ...(record.company && { company_id: record.company }),
        },
        link: { contact_id: record.id },
        more: `${base}/deals?view=list&contact_id=${record.id}`,
      },
    ];
  }
  return [
    company,
    {
      kind: "contact",
      title: "Contact",
      rows: record.contact ? [{ ...record.contact, note: "" }] : [],
      total: 0,
      preset: { company_id: record.company },
      on: { kind, id: record.id },
    },
  ];
}

/** What can't be edited here; the empty ones are left out. */
function dates({ kind, record: r }: Loaded): [label: string, value: React.ReactNode][] {
  return [
    ...(kind === "deal"
      ? ([
          ["In this stage since", shortDay(dayKey(r.stage_entered_at))],
          ["Closed", r.closed_at && shortDay(dayKey(r.closed_at))],
          ["Lost because", r.lost_reason],
        ] as [string, React.ReactNode][])
      : []),
    ["Added", shortDay(dayKey(r.created_at))] as [string, React.ReactNode],
    ["Last changed", shortDay(dayKey(r.updated_at))] as [string, React.ReactNode],
  ].filter(([, value]) => value) as [string, React.ReactNode][];
}

function Facts({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="text-[13px]">
      {rows.map(([label, value], i) => (
        <div key={i} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2 border-b py-1.5 last:border-0">
          <dt className="pt-0.5 text-xs text-muted-foreground">{label}</dt>
          <dd className="break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const fieldSet = (fields: Properties | null): [string, React.ReactNode][] =>
  Object.entries(fields ?? {}).map(([k, v]) => [fieldLabel(k), valueText(v)]);

export default async function RecordPage({
  params,
  searchParams,
}: {
  params: Promise<{ orgSlug: string; section: string; id: string }>;
  searchParams: Search;
}) {
  const [{ orgSlug, section, id }, search] = await Promise.all([params, readSearch(searchParams)]);
  const { ctx } = await crmSession(orgSlug);
  const loaded = await load(ctx, section, id);
  const { kind, record } = loaded;
  const base = `/${orgSlug}/crm`;
  const here = `${base}/${section}/${record.id}`;
  const timeline = search.tab === "timeline";
  const link = `${kind}_id` as "company_id";

  const [fields, related, tasks, invoices, theirs, activities, changes] = await Promise.all([
    fieldRows(ctx),
    relatedTo(ctx, loaded, base),
    tasksOf(ctx, { [link]: record.id }),
    kind === "company" ? companyInvoices(ctx, record.id) : null,
    kind === "contact" && record.company ? getCompany(ctx, record.company.id) : null,
    timeline ? null : listActivities(ctx, { [link]: record.id, limit: 50 }),
    timeline
      ? listChanges(ctx, { record_id: record.id, limit: LOG_PAGE, offset: (pageNumber(search) - 1) * LOG_PAGE })
      : null,
  ]);
  const who = chatsWith(kind, record);
  const names = changes && (await namesIn(ctx, changes.data));

  // Hidden fields stay hidden here as well.
  const own = allFields(kind, fields).map((f) => f.prop);
  const sections = sectionsOf(shownFields(kind, fields, loaded.kind === "contact" ? loaded.record.lifecycle : undefined));
  const rest = Object.entries(record.properties).filter(([name]) => !own.includes(name));
  const synced = (name: string) => kind === "contact" && name.startsWith("getrepair_");
  const gr = Object.fromEntries(rest.filter(([name]) => synced(name)));
  const other = fieldSet(Object.fromEntries(rest.filter(([name]) => !synced(name))));
  // What GetRepair knows is part of the details; the rest of it has cards of its own.
  const facts = loaded.kind === "company" ? loaded.record.getrepair : theirs?.getrepair;
  const account = loaded.kind === "company" ? accountSections(facts, invoices).filter((s) => s.name !== "getrepair") : [];
  const known = loaded.kind === "company" ? accountRows(facts) : loaded.kind === "contact" ? personRows(gr) : [];

  const saved = (await cookies()).get(layoutCookie(kind))?.value ?? "";
  // By the names in lib/crm/record-layout.ts.
  const cards: Record<string, RecordCard> = {
    details: {
      title: "Details",
      body: (
        <Card title="Details" subtitle={!ctx.canWrite ? undefined : known.length > 0 || facts ? "Click a value to change it. GetRepair keeps the rest up to date." : "Click a value to change it"} icon={<ToneIcon icon={ListTree} tone="slate" />}>
          <div className="mb-2 empty:hidden"><AccountTop facts={facts} /></div>
          <EditableDetails kind={kind} record={record} section={null} />
          <div className="border-t">
            <Facts rows={[...known.map((r): [string, React.ReactNode] => [r.label, r.value]), ...dates(loaded)]} />
          </div>
        </Card>
      ),
    },
    ...Object.fromEntries(
      sections.map((name) => [
        sectionCard(name),
        {
          title: name,
          body: (
            <Card title={name} icon={<ToneIcon icon={ListChecks} tone="teal" />}>
              <EditableDetails kind={kind} record={record} section={name} />
            </Card>
          ),
        },
      ]),
    ),
    ...Object.fromEntries(
      related.map((l) => [l.title.toLowerCase(), { title: l.title, body: <Related list={l} /> }]),
    ),
    ...(loaded.kind === "deal" && loaded.record.products && {
      products: { title: "Products", body: <DealProductsCard id={record.id} products={loaded.record.products} /> },
    }),
    ...(tasks && {
      tasks: {
        title: "Tasks",
        body: <RecordTasksCard kind={kind} record={{ id: record.id, name: record.name }} tasks={tasks} />,
      },
    }),
    ...(who && { chats: { title: "Support chats", body: <RecordChats who={who} /> } }),
    ...Object.fromEntries(
      account.map(({ name, title, subtitle, icon, tone, body }) => [
        name,
        { title, body: <Card title={title} subtitle={subtitle} icon={<ToneIcon icon={icon} tone={tone} />}>{body}</Card> },
      ]),
    ),
    ...(other.length > 0 && {
      other: {
        title: "Other fields",
        body: (
          <Card title="Other fields" icon={<ToneIcon icon={Tags} tone="teal" />}>
            <Facts rows={other} />
          </Card>
        ),
      },
    }),
    activity: {
      title: "Activity",
      body: (
        <div className="space-y-3">
          <RecordTabs timeline={timeline}>
          {changes && names ? (
            <div className="rounded-xl border bg-card px-4 py-1">
              <div className="divide-y">
                {changes.data.map((c) => (
                  <ChangeItem key={c.id} change={c} names={names} base={base} />
                ))}
              </div>
              {changes.next_offset !== null && (
                <p className="border-t py-3 text-center text-[13px]">
                  <TextLink href={`${here}?tab=timeline&page=${pageNumber(search) + 1}`}>Older changes</TextLink>
                </p>
              )}
            </div>
          ) : (
            <>
              <ActivityComposer about={aboutRecord(kind, record)} />
              <div className="rounded-xl border bg-card px-4 py-1">
                {activities!.data.length === 0 && (
                  <p className="py-12 text-center text-[13px] text-muted-foreground">
                    Nothing logged yet. Notes, calls and follow-ups show up here.
                  </p>
                )}
                <div className="divide-y">
                  {activities!.data.map((a) => (
                    <ActivityItem key={a.id} activity={a} />
                  ))}
                </div>
                {activities!.next_offset !== null && (
                  <p className="border-t py-3 text-center text-[13px]">
                    <TextLink href={`${base}/activities?${link}=${record.id}`}>
                      Show all {activities!.total.toLocaleString("en-US")}
                    </TextLink>
                  </p>
                )}
              </div>
            </>
          )}
          </RecordTabs>
        </div>
      ),
    },
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <header className="tone-wash space-y-3 border-b px-3 py-4 md:px-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-3">
          <Badge id={record.id} name={record.name} square={kind !== "contact"} size="lg" />
          <div className="min-w-0 flex-1 basis-60">
            <p className="text-xs text-muted-foreground">
              <Link href={`${base}/${section}`} className="hover:text-foreground hover:underline">
                {{ company: "Companies", contact: "Contacts", deal: "Deals" }[kind]}
              </Link>
              {loaded.kind === "deal" && ` / ${loaded.record.pipeline.name}`}
            </p>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h2 className="text-lg leading-tight font-semibold tracking-tight break-words">{record.name}</h2>
              {loaded.kind === "deal" ? (
                loaded.record.amount !== null && (
                  <span className="text-lg text-muted-foreground tabular-nums">{money(loaded.record.amount)}</span>
                )
              ) : (
                <LifecycleSelect kind={loaded.kind} id={record.id} value={loaded.record.lifecycle} />
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <ReachOut record={record} />
            <RecordActions kind={kind} record={record} />
          </div>
        </div>
        {loaded.kind === "deal" && <StageBar deal={loaded.record} />}
      </header>
      <RecordCards
        key={kind}
        kind={kind}
        saved={saved}
        cards={cards}
        sections={sections.map(sectionCard)}
      />
    </div>
  );
}
