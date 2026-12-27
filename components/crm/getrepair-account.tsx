import { Activity, CircleAlert, Clock, CreditCard, ExternalLink, Info, Sparkles, Store, UserRoundCog, type LucideIcon } from "lucide-react";
import { Pill } from "@/components/crm/parts";
import { date } from "@/components/reports/format";
import { accountView, type Figure, type Meter, type Row } from "@/lib/crm/account-view";
import { amountOf, invoiceStatus, type Invoice, type InvoiceList } from "@/lib/crm/invoice-list";
import { phoneLink } from "@/lib/crm/labels";
import type { Tone } from "@/lib/crm/tones";
import type { Properties } from "@/lib/crm/types";
import { factOf, PLAN, STATUS, statusText, statusTone } from "@/lib/support/account";
import { cn } from "@/lib/utils";

const ICON = { red: CircleAlert, amber: Clock, blue: Info };
/** Invoices shown before asking for the rest. */
const FEW = 5;

/** The names are those of the cards in lib/crm/record-layout.ts. */
export type AccountSection = { name: "getrepair" | "billing" | "usage" | "stores" | "iris"; title: string; subtitle: string; icon: LucideIcon; tone: Tone; body: React.ReactNode };

/** What the GetRepair app says about an account, one section per subject. Those without anything to say aren't there. */
export function accountSections(
  facts: Properties | null | undefined,
  invoices: InvoiceList | null | undefined,
  /** Where to look for the plan and status, if in more places. */
  sets: Parameters<typeof factOf>[0] = [facts],
): AccountSection[] {
  const plan = factOf(sets, PLAN);
  const status = factOf(sets, STATUS);
  const a = accountView(facts);
  const known = !invoices?.total && a.invoices.length > 0 ? { list: a.invoices, total: a.invoices.length } : invoices;
  const listed = known?.list ?? [];
  // The newest invoice is in the list already.
  const billing = listed.length > 0 ? a.billing.filter((r) => r.label !== "Last invoice") : a.billing;
  const sections: (AccountSection | false)[] = [
    !!(plan || status || a.links.length || a.notices.length || a.account.length || a.more.length) && {
      name: "getrepair", title: "Account details", subtitle: "Kept up to date by the GetRepair app", icon: UserRoundCog, tone: "orange",
      body: (
        <Body>
          <AccountTop facts={facts} sets={sets} />
          <Rows rows={a.account} />
          {a.more.length > 0 && <Sub title="More"><Rows rows={a.more} /></Sub>}
        </Body>
      ),
    },
    (a.prices.length > 0 || billing.length > 0 || listed.length > 0) && {
      name: "billing", title: "Billing", subtitle: "Payments and invoices", icon: CreditCard, tone: "green",
      body: (
        <Body>
          <Figures list={a.prices} />
          <Rows rows={billing} />
          {known && (
            <Sub title={known.total ? `Invoices (${known.total.toLocaleString("en-US")})` : "Invoices"}>
              {listed.length === 0 ? <p className="text-muted-foreground">No invoices yet.</p> : <Invoices list={listed.slice(0, FEW)} />}
              {listed.length > FEW && (
                <details>
                  <summary className="cursor-pointer pt-1 text-xs font-medium text-muted-foreground hover:text-foreground">
                    {known.total > listed.length ? `Older ones, up to the newest ${listed.length}` : `${listed.length - FEW} older`}
                  </summary>
                  <Invoices list={listed.slice(FEW)} />
                </details>
              )}
            </Sub>
          )}
        </Body>
      ),
    },
    (a.activity.length > 0 || a.usage.length > 0 || a.modules.length > 0) && {
      name: "usage", title: "Usage", subtitle: "How much they use GetRepair", icon: Activity, tone: "blue",
      body: (
        <Body>
          <Figures list={a.activity} />
          <Rows rows={a.usage} />
          {a.modules.length > 0 && (
            <Sub title="Modules in use">
              <Rows rows={a.modules.map((m) => ({ label: m.name, value: m.count ?? "In use" }))} />
            </Sub>
          )}
        </Body>
      ),
    },
    (a.limits.length > 0 || a.stores.length > 0) && {
      name: "stores", title: "Users and stores", subtitle: "Against what the plan allows", icon: Store, tone: "violet",
      body: (
        <Body>
          <Meters list={a.limits} />
          {a.stores.length > 0 && (
            <Sub title={a.stores.length === 1 ? "Store" : "Stores"}>
              <ul className="space-y-1">
                {a.stores.map((s, i) => (
                  <li key={i} className="flex flex-wrap justify-between gap-x-3">
                    <span className="min-w-0 break-words">{s.name}</span>
                    {s.phone && <a href={phoneLink(s.phone)} className="text-muted-foreground hover:underline">{s.phone}</a>}
                  </li>
                ))}
              </ul>
            </Sub>
          )}
        </Body>
      ),
    },
    a.iris.length > 0 && { name: "iris", title: "Iris AI", subtitle: "Spending against the limit", icon: Sparkles, tone: "pink", body: <Body><Meters list={a.iris} /></Body> },
  ];
  return sections.filter((s) => s !== false);
}

/** The plan, how it stands and what needs attention. */
export function AccountTop({ facts, sets = [facts] }: { facts: Properties | null | undefined; sets?: Parameters<typeof factOf>[0] }) {
  const plan = factOf(sets, PLAN);
  const status = factOf(sets, STATUS);
  const a = accountView(facts);
  if (!plan && !status && !a.links.length && !a.notices.length) return null;
  return (
    <div className="space-y-3 text-[13px]">
      {(plan || status || a.links.length > 0) && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {plan && <span className="text-base font-semibold tracking-tight">{plan}</span>}
          {status && <Pill tone={statusTone(status)}>{statusText(status)}</Pill>}
          <span className="ml-auto flex gap-3">{a.links.map((l) => <Out key={l.label} href={l.href}>{l.label}</Out>)}</span>
        </div>
      )}
      {a.notices.length > 0 && (
        <ul aria-label="Good to know" className="space-y-1.5">
          {a.notices.map(({ tone, text }) => {
            const Icon = ICON[tone];
            return (
              <li key={text} data-tone={tone} className="tone-soft flex items-start gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium">
                <Icon className="mt-px size-3.5 shrink-0" aria-hidden /><span className="min-w-0 break-words">{text}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

const Body = ({ children }: { children: React.ReactNode }) => <div className="space-y-3 text-[13px]">{children}</div>;

function Out({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground hover:underline">
      {children}<ExternalLink className="size-3" aria-hidden />
    </a>
  );
}

function Sub({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5 border-t pt-3">
      <h4 className="text-xs font-semibold">{title}</h4>
      {children}
    </div>
  );
}

function Figures({ list }: { list: Figure[] }) {
  if (list.length === 0) return null;
  return (
    <dl className="grid grid-cols-2 gap-2">
      {list.map((h, i) => (
        <div key={h.label} className={cn("min-w-0 rounded-lg border px-2.5 py-2", i === 0 && list.length % 2 === 1 && "col-span-2")}>
          <dt className="text-xs text-muted-foreground">{h.label}</dt>
          <dd className="mt-0.5 text-base leading-tight font-semibold tracking-tight tabular-nums">{h.value}</dd>
          <dd className="mt-0.5 text-[11px] text-muted-foreground">{h.note}</dd>
        </div>
      ))}
    </dl>
  );
}

function Rows({ rows }: { rows: Row[] }) {
  if (rows.length === 0) return null;
  return (
    <dl className="space-y-1">
      {rows.map(({ label, value }) => (
        <div key={label} className="flex justify-between gap-3">
          <dt className="shrink-0 text-muted-foreground">{label}</dt>
          <dd className="min-w-0 text-right break-words tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Meters({ list }: { list: Meter[] }) {
  return list.map(({ label, used, limit, text }) => (
    <div key={label}>
      <div className="flex justify-between gap-3">
        <span className="text-muted-foreground">{label}</span>
        <span className="tabular-nums">{text}</span>
      </div>
      {limit !== null && limit > 0 && (
        <div aria-hidden className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
          <div data-tone={used > limit ? "red" : "blue"} className={cn("tone-dot h-full rounded-full", used > 0 && "min-w-1.5")} style={{ width: `${Math.min(100, (used / limit) * 100)}%` }} />
        </div>
      )}
    </div>
  ));
}

const day = (d: string) => date(d, { month: "short", day: "numeric", year: "numeric" });

function Invoices({ list }: { list: Invoice[] }) {
  return (
    <ul className="divide-y">
      {list.map((i) => {
        const status = invoiceStatus(i);
        const name = i.number || i.description || "Invoice";
        return (
          <li key={i.id} className="flex items-start gap-3 py-2">
            <div className="min-w-0 flex-1">
              {i.url
                ? <a href={i.url} target="_blank" rel="noopener noreferrer" className="font-medium break-words hover:underline">{name}<ExternalLink className="ml-1 inline size-3 text-muted-foreground" aria-hidden /></a>
                : <span className="font-medium break-words">{name}</span>}
              {i.number && i.description && <p className="break-words text-muted-foreground">{i.description}</p>}
              <p className="text-xs text-muted-foreground">
                {day(i.issued_on)}
                {i.paid_on ? ` · paid ${day(i.paid_on)}` : i.due_on && status.tone !== "good" && status.tone !== "neutral" ? ` · due ${day(i.due_on)}` : ""}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p className="font-medium tabular-nums">{amountOf(i)}</p>
              <Pill tone={status.tone}>{status.text}</Pill>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
