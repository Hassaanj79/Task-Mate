import Link from "next/link";
import { notFound } from "next/navigation";
import { ActivityComposer, ActivityItem, type About } from "@/components/crm/activities";
import { ChangeItem } from "@/components/crm/changes";
import { LifecyclePill, StagePill, TextLink } from "@/components/crm/parts";
import { OutsideLink, RecordActions, StageBar } from "@/components/crm/record-header";
import { Related, type RelatedList } from "@/components/crm/related";
import { shortDay } from "@/components/reports/format";
import { Card } from "@/components/reports/parts";
import { dayKey } from "@/lib/dates";
import { fieldLabel, money, valueText } from "@/lib/crm/labels";
import { namesIn, or404, pageNumber, readSearch, type Search } from "@/lib/crm/pages";
import {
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
import { crmSession } from "@/lib/crm/session";
import type { Properties } from "@/lib/crm/types";
import type { ApiContext } from "@/lib/api/auth";
import { cn } from "@/lib/utils";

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
        more: `${base}/contacts?company_id=${record.id}`,
      },
      {
        kind: "deal",
        title: "Deals",
        rows: deals.data.map(dealRow),
        total: deals.total,
        preset,
        more: `${base}/deals?view=list&company_id=${record.id}`,
      },
    ];
  }
  const company: RelatedList = {
    kind: "company",
    title: "Company",
    rows: record.company ? [{ ...record.company, note: "" }] : [],
    total: 0,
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
    },
  ];
}

/** Label and value pairs; the empty ones are left out. */
function facts({ kind, record: r }: Loaded): [label: string, value: React.ReactNode][] {
  const mail = (v: string | null) => v && <OutsideLink href={`mailto:${v}`}>{v}</OutsideLink>;
  const call = (v: string | null) => v && <OutsideLink href={`tel:${v.replace(/[^\d+]/g, "")}`}>{v}</OutsideLink>;
  const own: [string, React.ReactNode][] =
    kind === "company"
      ? [
          [
            "Website",
            // Only a plain domain becomes a link.
            r.domain && /^[a-z0-9.-]+$/.test(r.domain) ? (
              <OutsideLink href={`https://${r.domain}`}>{r.domain}</OutsideLink>
            ) : (
              r.domain
            ),
          ],
          ["Phone", call(r.phone)],
          ["Address", [r.address, r.city, [r.state, r.zip].filter(Boolean).join(" "), r.country].filter(Boolean).join(", ")],
          ["Industry", r.industry],
        ]
      : kind === "contact"
        ? [
            ["Email", mail(r.email)],
            ["Phone", call(r.phone)],
            ["Job title", r.job_title],
          ]
        : [
            ["Amount", r.amount !== null && money(r.amount)],
            ["Expected close", r.close_date && shortDay(r.close_date)],
            ["Pipeline", r.pipeline.name],
            ["In this stage since", shortDay(dayKey(r.stage_entered_at))],
            ["Closed", r.closed_at && shortDay(dayKey(r.closed_at))],
            ["Lost because", r.lost_reason],
          ];
  return [
    ...own,
    ["Owner", r.owner?.name ?? "Nobody"] as [string, React.ReactNode],
    ["Added", shortDay(dayKey(r.created_at))] as [string, React.ReactNode],
    ["Description", r.description && <span className="whitespace-pre-wrap">{r.description}</span>] as [
      string,
      React.ReactNode,
    ],
  ].filter(([, value]) => value) as [string, React.ReactNode][];
}

function Facts({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-2.5 text-[13px] sm:grid-cols-2">
      {rows.map(([label, value]) => (
        <div key={label} className={cn("min-w-0", label === "Description" && "sm:col-span-2")}>
          <dt className="text-xs text-muted-foreground">{label}</dt>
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

  const [related, activities, changes] = await Promise.all([
    relatedTo(ctx, loaded, base),
    timeline ? null : listActivities(ctx, { [link]: record.id, limit: 50 }),
    timeline
      ? listChanges(ctx, { record_id: record.id, limit: LOG_PAGE, offset: (pageNumber(search) - 1) * LOG_PAGE })
      : null,
  ]);
  const names = changes && (await namesIn(ctx, changes.data));

  // Something logged on a deal also shows on its contact and company.
  const about: About = {
    [link]: record.id,
    ...(loaded.kind !== "company" && loaded.record.company && { company_id: loaded.record.company.id }),
    ...(loaded.kind === "deal" && loaded.record.contact && { contact_id: loaded.record.contact.id }),
  };
  const other = fieldSet(record.properties);
  const getrepair = loaded.kind === "company" ? fieldSet(loaded.record.getrepair) : [];

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3 md:px-4">
        <h2 className="min-w-0 text-lg font-semibold tracking-tight break-words">{record.name}</h2>
        {loaded.kind === "deal" ? (
          <StagePill stage={loaded.record.stage} />
        ) : (
          <LifecyclePill value={loaded.record.lifecycle} />
        )}
        <div className="ml-auto">
          <RecordActions kind={kind} record={record} />
        </div>
      </div>
      {loaded.kind === "deal" && <StageBar deal={loaded.record} />}
      <div className="flex flex-1 flex-col border-t md:flex-row">
        <aside className="shrink-0 space-y-5 border-b bg-card p-3 md:w-60 md:border-r md:border-b-0 md:p-4">
          {related.map((l) => (
            <Related key={l.title} list={l} />
          ))}
        </aside>
        <div className="min-w-0 flex-1 space-y-4 p-3 md:p-4">
          <nav aria-label="Record" className="flex w-fit gap-1 rounded-lg bg-secondary p-1 text-[13px] font-medium">
            {(
              [
                [here, "Overview", !timeline],
                [`${here}?tab=timeline`, "Change history", timeline],
              ] as const
            ).map(([href, label, active]) => (
              <Link
                key={label}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn("rounded-md px-3 py-1", active ? "bg-card shadow-xs" : "text-muted-foreground")}
              >
                {label}
              </Link>
            ))}
          </nav>
          {changes && names ? (
            <Card title="Change history" subtitle="Every change, who made it and how">
              <div className="divide-y">
                {changes.data.map((c) => (
                  <ChangeItem key={c.id} change={c} names={names} base={base} />
                ))}
              </div>
              {changes.next_offset !== null && (
                <TextLink href={`${here}?tab=timeline&page=${pageNumber(search) + 1}`}>Older changes</TextLink>
              )}
            </Card>
          ) : (
            <div className="grid items-start gap-4 xl:grid-cols-2">
              <div className="min-w-0 space-y-4">
                <Card title="Details">
                  <Facts rows={facts(loaded)} />
                </Card>
                {getrepair.length > 0 && (
                  <Card title="GetRepair account" subtitle="Kept up to date by the GetRepair app">
                    <Facts rows={getrepair} />
                  </Card>
                )}
                {other.length > 0 && (
                  <Card title="Other fields">
                    <Facts rows={other} />
                  </Card>
                )}
              </div>
              <div className="min-w-0 space-y-3">
                <ActivityComposer about={about} />
                <Card title="Notes and activities">
                  {activities!.data.length === 0 ? (
                    <p className="py-6 text-center text-[13px] text-muted-foreground">Nothing logged yet.</p>
                  ) : (
                    <div className="divide-y">
                      {activities!.data.map((a) => (
                        <ActivityItem key={a.id} activity={a} />
                      ))}
                    </div>
                  )}
                  {activities!.next_offset !== null && (
                    <TextLink href={`${base}/activities?${link}=${record.id}`}>
                      Show all {activities!.total.toLocaleString("en-US")}
                    </TextLink>
                  )}
                </Card>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
