import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { APP_NAME } from "@/lib/brand";
import { apiReference, type Endpoint, type Field } from "@/lib/api/reference";
import { siteUrl } from "@/lib/site-url";
import { Code, OpenLinked } from "./code";
import { ANSWER, BACKFILL, CANCELLED, customerSamples, ERROR, invoiceSample } from "./samples";

export const metadata: Metadata = {
  title: `API documentation · ${APP_NAME}`,
  description: "Send customers from your admin panel, and read and change tasks and the CRM from your own programs.",
  robots: { index: false },
};

const GUIDE = [
  ["how-it-works", "How it works"],
  ["steps", "Set it up in 4 steps"],
  ["fields", "What to send"],
  ["when", "When to send it"],
  ["invoices", "Send invoices"],
  ["existing", "Customers you already have"],
  ["where", "Where it shows"],
];
const BASICS = [
  ["key", "Address and key"],
  ["errors", "When something goes wrong"],
];

const ERRORS: [code: string, meaning: string, todo: string][] = [
  ["400", "Something in the request is wrong", "The message names the field. Fix it before sending again."],
  ["401", "The key is missing or wrong", "Check the Authorization header, or make a new key."],
  ["403", "The key may only read, or its owner isn't allowed to do that", "Use a key with read and write access."],
  ["404", "There is no such record or address", "Check the id and the path."],
  ["405", "The address is right, but not the method", "The message says which one to use."],
  ["500", "Something went wrong on our side", "Wait a moment and send it again."],
  ["503", "The API isn't fully set up", "Someone who runs this app has to look at it."],
];

const TONE: Record<string, string> = { GET: "blue", POST: "green", PATCH: "amber", DELETE: "red" };

export default async function DevelopersPage() {
  const origin = await siteUrl();
  const base = `${origin}/api/v1`;
  const groups = apiReference(origin);
  const customers = groups.flatMap((g) => g.endpoints).find((e) => e.path === "/crm/customers")!;

  const invoices = groups.flatMap((g) => g.endpoints).find((e) => e.path === "/crm/invoices" && e.method === "POST")!;

  return (
    <div className="min-h-dvh">
      <OpenLinked />
      <header className="sticky top-0 z-10 flex h-14 items-center gap-3 border-b bg-background px-4 md:px-6">
        <Link href="/" aria-label={APP_NAME}><Logo markClassName="size-7" textClassName="text-lg max-sm:hidden" /></Link>
        <span className="border-l pl-3 text-sm font-medium text-muted-foreground">API documentation</span>
        <Button asChild variant="outline" size="sm" className="ml-auto"><Link href="/">Open the app</Link></Button>
      </header>

      <div className="mx-auto grid max-w-6xl gap-x-12 px-4 md:px-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <nav aria-label="On this page" className="top-14 max-h-[calc(100dvh-3.5rem)] self-start overflow-y-auto py-6 max-lg:border-b max-lg:pb-4 lg:sticky lg:py-10">
          {/* On a phone the list would push everything down. */}
          <details className="lg:hidden">
            <summary className="cursor-pointer text-sm font-semibold">On this page</summary>
            <div className="pt-4"><Contents groups={groups} /></div>
          </details>
          <div className="max-lg:hidden"><Contents groups={groups} /></div>
        </nav>

        <main className="min-w-0 space-y-16 py-8 text-[15px] leading-relaxed lg:py-10 [&_section]:scroll-mt-20">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">API documentation</h1>
            <p className="mt-3 max-w-[65ch] text-muted-foreground">
              Send your customers here from your admin panel, or read and change tasks and the CRM from your own programs.
            </p>
          </div>

          <div className="space-y-12">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight">Connect your admin panel</h2>
              <p className="mt-2 max-w-[65ch] text-muted-foreground">One request per customer keeps their plan and status up to date in the CRM and in Support.</p>
            </div>

            <Part id="how-it-works" title="How it works">
              <P>Your admin panel sends a customer whenever something about them changes. This app then does the rest:</P>
              <ul className="max-w-[65ch] list-disc space-y-1.5 pl-5">
                <li>It finds the <strong>contact</strong> by email address, or adds one.</li>
                <li>It finds the <strong>company</strong> by your account ID, or adds one, and links the contact to it.</li>
                <li>It saves the plan, the status and any details you send with the company.</li>
                <li>It fills empty fields, such as the phone number and address. What your team typed is never replaced.</li>
              </ul>
              <P>Sending the same customer again is safe: it updates them and doesn&apos;t make a second one.</P>
            </Part>

            <Part id="steps" title="Set it up in 4 steps">
              <ol className="space-y-8">
                <Step n={1} title="Make a key">
                  <P>In the app, open <strong>Settings</strong>, then <strong>Integrations</strong>. Name the key after your admin panel, choose <strong>Read and write</strong>, and copy it. It&apos;s shown only once. If you don&apos;t see Integrations, or can&apos;t choose Read and write, ask an admin for API access.</P>
                  <P>The key belongs to the workspace you make it in, and that&apos;s where the customers go.</P>
                </Step>
                <Step n={2} title="Check that the key works">
                  <Code label="Check the key" samples={[{ name: "cURL", code: `curl "${base}/me" \\\n  -H "Authorization: Bearer YOUR_API_KEY"` }]} />
                  <P>The answer names your workspace. <C>access</C> should say <C>read_write</C>.</P>
                </Step>
                <Step n={3} title="Send one customer">
                  <Code label="Send a customer" samples={customerSamples(base)} />
                  <P>If it worked, you get <C>201</C> and the saved contact and company:</P>
                  <Code label="Answer" samples={[{ name: "Answer, shortened", code: ANSWER }]} />
                </Step>
                <Step n={4} title="Send it from your server">
                  <P>Call it from your admin panel&apos;s server, never from a web page: anyone who sees the key can read and change your data.</P>
                </Step>
              </ol>
            </Part>

            <Part id="fields" title="What to send">
              <P>Only <C>account_id</C> and <C>email</C> are required. Any other field name is refused, so put extra information in <C>details</C>.</P>
              <Fields rows={customers.body} />
              <ul className="max-w-[65ch] list-disc space-y-1.5 pl-5">
                <li><strong>Leave out what you don&apos;t have.</strong> An empty <C>name</C> or <C>company</C> is refused.</li>
                <li><strong>Send the account ID as text</strong>, also when it&apos;s a number: <C>&quot;1042&quot;</C>, not <C>1042</C>.</li>
                <li><strong>Details are single values:</strong> text, a number, true or false. Lists and nested objects are refused.</li>
                <li><strong>Several people in one account:</strong> send each of them with the same <C>account_id</C>. The plan and status are kept once, with the company.</li>
              </ul>
              <h4 className="pt-2 font-semibold">Status names</h4>
              <P>Use your own names; they show as you send them. The colour follows the word:</P>
              <ul className="flex flex-wrap gap-2 text-sm">
                {([["green", "active, paid"], ["blue", "trial, trialing"], ["amber", "cancelled, past_due, expired, suspended"], ["slate", "anything else"]] as const).map(([tone, names]) => (
                  <li key={tone} data-tone={tone} className="tone-soft rounded-full px-3 py-0.5 font-medium">{names}</li>
                ))}
              </ul>
            </Part>

            <Part id="when" title="When to send it">
              <ul className="max-w-[65ch] list-disc space-y-1.5 pl-5">
                <li>Someone signs up or starts a trial</li>
                <li>Their plan changes</li>
                <li>A payment fails, or is made after all</li>
                <li>They cancel, or come back</li>
              </ul>
              <P>Send only what changed, together with the two required fields. What you leave out stays as it was, and <C>null</C> removes a detail. For example, when someone cancels:</P>
              <Code label="Someone cancels" samples={[{ name: "Request body", code: CANCELLED }]} />
            </Part>

            <Part id="invoices" title="Send invoices">
              <P>Invoices have their own address. Send the customer first, then their invoices with the same <C>account_id</C>, up to 100 at a time:</P>
              <Code label="Send invoices" samples={[{ name: "cURL", code: invoiceSample(base) }]} />
              <Fields rows={invoices.body} />
              <ul className="max-w-[65ch] list-disc space-y-1.5 pl-5">
                <li><strong>Send an invoice again when it changes,</strong> for example when it&apos;s paid. The same <C>id</C> updates it and doesn&apos;t add a second one.</li>
                <li><strong>Always send the whole invoice.</strong> What you leave out is emptied.</li>
                <li><strong>Amounts are in dollars, not cents:</strong> <C>79.99</C>. Stripe gives cents, so divide by 100.</li>
              </ul>
            </Part>

            <Part id="existing" title="Customers you already have">
              <P>Send them all once. Go one at a time: two requests for the same new customer at the same moment could add them twice.</P>
              <Code label="Send all customers once" samples={[{ name: "Node.js", code: BACKFILL }]} />
              <P>If some fail, fix what the messages say and run it again. Those already sent are only updated.</P>
            </Part>

            <Part id="where" title="Where it shows">
              <ul className="max-w-[65ch] list-disc space-y-1.5 pl-5">
                <li><strong>CRM:</strong> on the company&apos;s page, under <strong>Details</strong>, and in the sections <strong>Billing</strong>, <strong>Usage</strong>, <strong>Users and stores</strong> and <strong>Iris AI</strong>. Invoices are under Billing.</li>
                <li><strong>Support:</strong> beside a chat, in the same sections, when the visitor is linked to that contact. That happens by itself when the email address is the same.</li>
              </ul>
              <P>The status also decides what the contact and the company are in the CRM:</P>
              <dl className="grid max-w-[65ch] grid-cols-[7rem_minmax(0,1fr)] gap-x-4 gap-y-1.5">
                <dt className="font-semibold">Customer</dt><dd>active, paid, past_due, suspended, paused</dd>
                <dt className="font-semibold">Former</dt><dd>cancelled, expired, inactive, closed</dd>
                <dt className="font-semibold">Trialing</dt><dd>trial, trialing</dd>
                <dt className="font-semibold">Lead</dt><dd>new ones with any other status or none</dd>
              </dl>
              <P>It follows the status when that changes. If someone on your team chose something else in the CRM, their choice stays, except that a lead becomes trialing when a trial starts.</P>
            </Part>
          </div>

          <div className="space-y-12">
            <h2 className="text-2xl font-semibold tracking-tight">The basics</h2>
            <Part id="key" title="Address and key">
              <P>Every address below starts with:</P>
              <Code label="Address" samples={[{ name: "Address", code: base }]} />
              <P>Send the key with each request in the <C>Authorization</C> header, as <C>Bearer YOUR_API_KEY</C>. Send data as JSON, with <C>Content-Type: application/json</C>. A key acts as the person who made it, in one workspace.</P>
              <P>Dates look like <C>2027-01-31</C>, and times like <C>2027-01-31T09:00:00Z</C>. Long lists come in pages: when <C>next_offset</C> isn&apos;t <C>null</C>, send it as <C>offset</C> to get the next page.</P>
            </Part>
            <Part id="errors" title="When something goes wrong">
              <P>The answer says what in <C>message</C>:</P>
              <Code label="Error" samples={[{ name: "Error", code: ERROR }]} />
              <div className="overflow-x-auto rounded-xl border bg-card">
                <table className="w-full min-w-[34rem] text-left text-sm">
                  <thead className="border-b bg-muted/50 text-xs text-muted-foreground"><tr><th className="px-4 py-2 font-medium">Status</th><th className="px-4 py-2 font-medium">What it means</th><th className="px-4 py-2 font-medium">What to do</th></tr></thead>
                  <tbody className="divide-y">
                    {ERRORS.map(([code, meaning, todo]) => <tr key={code} className="align-top"><td className="px-4 py-2.5 font-mono font-medium">{code}</td><td className="px-4 py-2.5">{meaning}</td><td className="px-4 py-2.5 text-muted-foreground">{todo}</td></tr>)}
                  </tbody>
                </table>
              </div>
            </Part>
          </div>

          <div className="space-y-10">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight">All requests</h2>
              <p className="mt-2 max-w-[65ch] text-muted-foreground">
                Click one to see what to send and what comes back. For Postman and similar tools there is also an{" "}
                <a href="/api/v1/openapi.json" className="font-medium text-primary underline underline-offset-2">OpenAPI file</a> to import.
              </p>
            </div>
            {groups.map((g) => (
              <section key={g.id} id={g.id} aria-label={g.title}>
                <h3 className="mb-3 text-lg font-semibold">{g.title}</h3>
                <div className="divide-y overflow-hidden rounded-xl border bg-card">{g.endpoints.map((e) => <Request key={e.id} e={e} base={base} />)}</div>
              </section>
            ))}
          </div>
        </main>
      </div>
    </div>
  );
}

function Contents({ groups }: { groups: { id: string; title: string }[] }) {
  const parts: [string, string[][]][] = [["Connect your admin panel", GUIDE], ["The basics", BASICS], ["All requests", groups.map((g) => [g.id, g.title])]];
  return (
    <div className="space-y-6 text-sm">
      {parts.map(([title, links]) => (
        <div key={title}>
          <p className="mb-1.5 font-semibold">{title}</p>
          <ul className="border-l">
            {links.map(([id, name]) => <li key={id}><a href={`#${id}`} className="-ml-px block border-l border-transparent py-1 pl-3 text-muted-foreground hover:border-foreground hover:text-foreground">{name}</a></li>)}
          </ul>
        </div>
      ))}
    </div>
  );
}

const P = ({ children }: { children: React.ReactNode }) => <p className="max-w-[65ch]">{children}</p>;
const C = ({ children }: { children: React.ReactNode }) => <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.875em] break-words">{children}</code>;

function Part({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return <section id={id} aria-label={title} className="space-y-4"><h3 className="text-lg font-semibold">{title}</h3>{children}</section>;
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-4">
      <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">{n}</span>
      <div className="min-w-0 flex-1 space-y-3"><h4 className="font-semibold">{title}</h4>{children}</div>
    </li>
  );
}

function Fields({ rows }: { rows: Field[] }) {
  return (
    <dl className="divide-y rounded-xl border bg-card text-sm">
      {rows.map((f) => (
        <div key={f.name} className="grid gap-x-4 gap-y-1 px-4 py-3 sm:grid-cols-[13rem_minmax(0,1fr)]">
          <dt className="min-w-0">
            <span className="font-mono font-medium break-words">{f.name}</span>
            {f.required && <span data-tone="red" className="tone-soft ml-2 rounded-full px-2 py-0.5 text-xs font-medium">Required</span>}
            <span className="block text-xs text-muted-foreground">{f.type}</span>
          </dt>
          <dd className="min-w-0 break-words text-secondary-foreground">{f.text}</dd>
        </div>
      ))}
    </dl>
  );
}

function Request({ e, base }: { e: Endpoint; base: string }) {
  return (
    <details id={e.id} className="group scroll-mt-20">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
        <span data-tone={TONE[e.method]} className="tone-soft w-16 shrink-0 rounded-md py-0.5 text-center font-mono text-xs font-semibold">{e.method}</span>
        <span className="font-mono text-[13px] font-medium break-all">{e.path}</span>
        <span className="text-sm text-muted-foreground max-sm:basis-full sm:ml-auto sm:text-right">{e.summary}</span>
      </summary>
      <div className="space-y-5 border-t bg-background px-4 py-5">
        <Code label="Address" samples={[{ name: "Address", code: `${e.method} ${base}${e.path}` }]} />
        {e.params.length > 0 && <div className="space-y-2"><h4 className="text-sm font-semibold">In the address, after ?</h4><Fields rows={e.params} /></div>}
        {e.body.length > 0 && <div className="space-y-2"><h4 className="text-sm font-semibold">What to send, as JSON</h4><Fields rows={e.body} /></div>}
        <div className="space-y-2"><h4 className="text-sm font-semibold">What comes back</h4><Code label="Example answer" samples={[{ name: `${e.status}, with example values`, code: e.answer }]} /></div>
      </div>
    </details>
  );
}
