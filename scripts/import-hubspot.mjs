// Copies one brand's HubSpot leads into a CRM workspace, through the app's API.
// Customers stay behind: they come from the GetRepair admin panel.
//
//   node --env-file=.env.import scripts/import-hubspot.mjs getrepair
//   node --env-file=.env.import scripts/import-hubspot.mjs getrepair --run "Workspace name"
//   Add --only 10 to either for just ten companies, with their contacts, deals
//   and activities.
//
// Without --run it's a trial: it reads HubSpot, says what would come over, and
// saves nothing. Running it again only adds what's missing; records already
// brought over are left as they are. HubSpot itself is never changed.
//
// .env.import (ignored by git):
//   HUBSPOT_TOKEN=pat-…           read-only private app token
//   CRM_URL=http://localhost:3000
//   CRM_KEY=grtm_…                key of the workspace to fill, with write access

const [brand, ...rest] = process.argv.slice(2);
const flags = new Map();
for (let i = 0; i < rest.length; i += 2) flags.set(rest[i], rest[i + 1]);
const run = flags.has("--run");
const into = flags.get("--run");
const only = flags.has("--only") ? Number(flags.get("--only")) : null;
if (
  !["getrepair", "novex"].includes(brand) ||
  [...flags.keys()].some((f) => f !== "--run" && f !== "--only") ||
  (run && !into) ||
  (only !== null && !(Number.isInteger(only) && only > 0))
) {
  console.error('Usage: import-hubspot.mjs getrepair|novex [--only 10] [--run "Workspace name"]');
  process.exit(1);
}
const { HUBSPOT_TOKEN, CRM_URL, CRM_KEY, HUBSPOT_URL = "https://api.hubapi.com" } = process.env;
if (!HUBSPOT_TOKEN || (run && !(CRM_URL && CRM_KEY))) {
  console.error("Missing HUBSPOT_TOKEN, CRM_URL or CRM_KEY. See the top of this file.");
  process.exit(1);
}

const isNovex = (pipeline) => /novex/i.test(pipeline.label);
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function request(url, options, attempt = 1) {
  let response, problem;
  try {
    response = await fetch(url, { ...options, signal: AbortSignal.timeout(60_000) });
  } catch (e) {
    problem = e;
  }
  if ((problem || response.status === 429 || response.status >= 500) && attempt < 6) {
    await wait(500 * 2 ** attempt);
    return request(url, options, attempt + 1);
  }
  if (problem) throw problem;
  return { status: response.status, body: await response.json().catch(() => ({})) };
}

// ---- HubSpot, read only ----

async function hubspot(path) {
  const { status, body } = await request(HUBSPOT_URL + path, {
    headers: { authorization: `Bearer ${HUBSPOT_TOKEN}` },
  });
  if (status !== 200) throw new Error(`HubSpot answered ${status} for ${path.split("?")[0]}: ${body.message ?? ""}`);
  return body;
}

async function readAll(type, properties, associations = []) {
  const rows = [];
  let after;
  do {
    const q = new URLSearchParams({ limit: "100", properties: properties.join(",") });
    if (associations.length) q.set("associations", associations.join(","));
    if (after) q.set("after", after);
    const body = await hubspot(`/crm/v3/objects/${type}?${q}`);
    rows.push(...body.results);
    after = body.paging?.next?.after;
  } while (after);
  return rows;
}

/** The fields the team added in HubSpot, as opposed to HubSpot's own. */
const customFields = async (type) =>
  (await hubspot(`/crm/v3/properties/${type}`)).results
    .filter((p) => !p.hubspotDefined && !p.name.startsWith("hs_"))
    .map((p) => p.name);

/** Ids of the linked records, the main one first. */
function linked(record, type) {
  const found = record.associations?.[type]?.results ?? [];
  const main = (l) => (/primary/i.test(l.type ?? "") ? 0 : 1);
  return [...new Set([...found].sort((a, b) => main(a) - main(b)).map((l) => String(l.id)))];
}

// ---- Turning HubSpot's values into ours ----

const issues = new Map();
function note(issue, name) {
  issues.set(issue, [...(issues.get(issue) ?? []), name]);
}

const clip = (value, max) => value?.trim().slice(0, max) || undefined;
const moment = (value) => (value ? new Date(/^\d+$/.test(value) ? Number(value) : value).toISOString() : undefined);
const lifecycleOf = (stage) => (stage === "other" ? "other" : "lead");
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const plainText = (html) =>
  html
    ?.replace(/<(style|script)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&#(\d+);/g, (all, n) => (Number(n) <= 0x10ffff ? String.fromCodePoint(Number(n)) : all))
    .replace(/&(\w+);/g, (all, name) => ENTITIES[name] ?? all)
    .replace(/\n\s*\n\s*\n+/g, "\n\n");

function value(text) {
  if (text === "true") return true;
  if (text === "false") return false;
  // Numbers, but not phone numbers or ids that a number would spoil.
  if (/^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(text)) return Number(text);
  return text.slice(0, 10_000);
}
const extras = (record, names) =>
  Object.fromEntries(
    names.flatMap((n) => (record.properties[n] ? [[n, value(record.properties[n])]] : [])),
  );
const isGetRepair = (name) => name.startsWith("getrepair_") || name === "mrr";

// ---- 1. Read everything ----

console.log("Reading HubSpot…");
const [companyCustom, contactCustom, dealCustom] = await Promise.all(
  ["companies", "contacts", "deals"].map(customFields),
);
const LINKS = ["companies", "contacts", "deals"];
const ACTIVITIES = {
  notes: ["hs_note_body"],
  calls: ["hs_call_title", "hs_call_body"],
  emails: ["hs_email_subject", "hs_email_text", "hs_email_html", "hs_email_direction"],
  meetings: ["hs_meeting_title", "hs_meeting_body"],
  tasks: ["hs_task_subject", "hs_task_body", "hs_task_status", "hs_task_completion_date"],
};
const COMPANY = "name,domain,phone,address,city,state,zip,country,industry,description".split(",");
const CONTACT = "firstname,lastname,email,phone,mobilephone,jobtitle".split(",");
const DEAL = "dealname,amount,closedate,description,closed_lost_reason,pipeline,dealstage".split(",");
const COMMON = ["createdate", "hubspot_owner_id"];

const [pipelines, owners, companies, contacts, deals, ...activitySets] = await Promise.all([
  hubspot("/crm/v3/pipelines/deals").then((r) => r.results),
  hubspot("/crm/v3/owners?limit=500").then((r) => new Map(r.results.map((o) => [String(o.id), o.email]))),
  readAll("companies", [...COMPANY, ...COMMON, "lifecyclestage", ...companyCustom]),
  readAll("contacts", [...CONTACT, ...COMMON, "lifecyclestage", ...contactCustom], ["companies"]),
  readAll("deals", [...DEAL, ...COMMON, ...dealCustom], ["companies", "contacts"]),
  ...Object.entries(ACTIVITIES).map(([type, fields]) =>
    readAll(type, [...fields, "hs_timestamp", "hs_createdate", "hubspot_owner_id"], LINKS),
  ),
]);

// ---- 2. Pick this brand's records ----

const novexPipelines = new Set(pipelines.filter(isNovex).map((p) => p.id));
const known = new Set(pipelines.map((p) => p.id));
const novexDeals = deals.filter((d) => novexPipelines.has(d.properties.pipeline));
const otherDeals = deals.filter((d) => !novexPipelines.has(d.properties.pipeline));

// A customer, or a shop with a GetRepair account, also on trial.
const isCustomer = (r) =>
  r.properties.lifecyclestage === "customer" || !!(r.properties.getrepair_org_id || r.properties.getrepair_role);
const customers = new Set(companies.filter(isCustomer).map((c) => c.id));
// Their people and deals stay behind as well.
const customerContacts = new Set(
  contacts.filter((c) => isCustomer(c) || linked(c, "companies").some((id) => customers.has(id))).map((c) => c.id),
);
const customerDeals = new Set(
  deals
    .filter(
      (d) =>
        linked(d, "companies").some((id) => customers.has(id)) ||
        linked(d, "contacts").some((id) => customerContacts.has(id)),
    )
    .map((d) => d.id),
);
function lead(what, left) {
  return (r) => {
    if (!left.has(r.id)) return true;
    note(`Customers' ${what}, left out`, r.properties.name ?? r.properties.dealname ?? `${r.properties.firstname ?? ""} ${r.properties.lastname ?? ""}`.trim());
    return false;
  };
}
const dealLinks = (list, type) => new Set(list.flatMap((d) => linked(d, type)));

// A company or contact is Novex's when it has a Novex deal and no other deal.
// Contacts also follow their company.
const otherCompanies = dealLinks(otherDeals, "companies");
const otherContacts = dealLinks(otherDeals, "contacts");
const novexCompanies = new Set([...dealLinks(novexDeals, "companies")].filter((id) => !otherCompanies.has(id)));
const novexContacts = new Set(
  contacts
    .filter(
      (c) =>
        !otherContacts.has(c.id) &&
        (dealLinks(novexDeals, "contacts").has(c.id) || novexCompanies.has(linked(c, "companies")[0])),
    )
    .map((c) => c.id),
);
const novexDealIds = new Set(novexDeals.map((d) => d.id));
const wanted = (novexIds) => (r) => novexIds.has(r.id) === (brand === "novex");

const mine = {
  pipelines: pipelines.filter((p) => isNovex(p) === (brand === "novex")),
  companies: companies.filter(wanted(novexCompanies)).filter(lead("companies", customers)),
  contacts: contacts.filter(wanted(novexContacts)).filter(lead("contacts", customerContacts)),
  deals: deals.filter(wanted(novexDealIds)).filter(lead("deals", customerDeals)).filter((d) => {
    if (known.has(d.properties.pipeline)) return true;
    note("Deals without a pipeline, left out", d.properties.dealname ?? d.id);
    return false;
  }),
};
const ids = Object.fromEntries(LINKS.map((t) => [t, new Set(mine[t].map((r) => r.id))]));
// What happened with a customer is theirs, also when it names a lead.
const ofCustomer = (links) =>
  [customers, customerContacts, customerDeals].some((left, n) => links[n].some((id) => left.has(id)));
const activities = Object.keys(ACTIVITIES).flatMap((type, i) =>
  activitySets[i].flatMap((a) => {
    const links = LINKS.map((t) => linked(a, t));
    if (ofCustomer(links)) return [];
    if (links.some((l, n) => l.some((id) => ids[LINKS[n]].has(id)))) return [{ type, a }];
    if (links.every((l) => l.length === 0) && brand === "getrepair") note("Activities linked to nothing, left out", `${type} ${a.id}`);
    return [];
  }),
);

// ---- 3. Shape them. Links stay HubSpot ids until they're saved. ----

const oldest = (a, b) => (a.properties.createdate ?? "").localeCompare(b.properties.createdate ?? "");
const cleanDomain = (d) => d?.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "") || undefined;

const domains = new Set();
let companyRows = mine.companies.sort(oldest).map((c) => {
  const p = c.properties;
  const name = clip(p.name, 300) ?? clip(p.domain, 300) ?? `Company ${c.id}`;
  if (!p.name?.trim()) note("Companies without a name, called by their domain or id", name);
  const properties = extras(c, companyCustom.filter((n) => !isGetRepair(n)));
  let domain = cleanDomain(p.domain);
  if (domain && domains.has(domain)) {
    note("Companies sharing a domain: the later one keeps it as another field", `${name} (${domain})`);
    properties.shared_domain = domain;
    domain = undefined;
  }
  if (domain) domains.add(domain);
  const getrepair = extras(c, companyCustom.filter((n) => isGetRepair(n) && n !== "getrepair_org_id"));
  return {
    hubspot_id: c.id,
    name,
    domain,
    phone: clip(p.phone, 60),
    address: clip(p.address, 500),
    city: clip(p.city, 120),
    state: clip(p.state, 120),
    zip: clip(p.zip, 30),
    country: clip(p.country, 120),
    industry: clip(p.industry, 120),
    description: clip(p.description, 10_000),
    lifecycle: lifecycleOf(p.lifecyclestage),
    owner: p.hubspot_owner_id,
    created_at: moment(p.createdate),
    properties,
    ...(Object.keys(getrepair).length > 0 && { getrepair }),
    getrepair_org_id: clip(p.getrepair_org_id, 100),
  };
});

let contactRows = mine.contacts.sort(oldest).flatMap((c) => {
  const p = c.properties;
  const row = {
    hubspot_id: c.id,
    first_name: clip(p.firstname, 120),
    last_name: clip(p.lastname, 120),
    email: clip(p.email, 320),
    phone: clip(p.phone ?? p.mobilephone, 60),
    job_title: clip(p.jobtitle, 200),
    lifecycle: lifecycleOf(p.lifecyclestage),
    owner: p.hubspot_owner_id,
    created_at: moment(p.createdate),
    properties: extras(c, contactCustom),
    company_id: linked(c, "companies").find((id) => ids.companies.has(id)),
  };
  if (row.first_name || row.last_name || row.email || row.phone) return [row];
  note("Contacts without a name, email or phone, left out", c.id);
  return [];
});

const stages = new Map(mine.pipelines.flatMap((p) => p.stages.map((s) => [s.id, { ...s, pipeline: p }])));
const kindOf = (s) => ({ 1: "won", 0: "lost" })[Number(s.metadata.probability)] ?? "open";
let dealRows = mine.deals.sort(oldest).flatMap((d) => {
  const p = d.properties;
  const name = clip(p.dealname, 300) ?? `Deal ${d.id}`;
  const stage = stages.get(p.dealstage);
  if (!stage) {
    note("Deals in a stage that no longer exists, left out", name);
    return [];
  }
  const closed = kindOf(stage) !== "open";
  return [
    {
      hubspot_id: d.id,
      name,
      pipeline: stage.pipeline.label.trim(),
      stage: stage.label.trim(),
      amount: p.amount ? Math.max(0, Number(p.amount)) : undefined,
      close_date: moment(p.closedate)?.slice(0, 10),
      closed_at: closed ? moment(p.closedate) : undefined,
      description: clip(p.description, 10_000),
      lost_reason: kindOf(stage) === "lost" ? clip(p.closed_lost_reason, 1000) : undefined,
      owner: p.hubspot_owner_id,
      created_at: moment(p.createdate),
      properties: extras(d, dealCustom),
      company_id: linked(d, "companies").find((id) => ids.companies.has(id)),
      contact_id: linked(d, "contacts").find((id) => ids.contacts.has(id)),
    },
  ];
});

let activityRows = activities.map(({ type, a }) => {
  const p = a.properties;
  const subject = clip(p.hs_call_title ?? p.hs_email_subject ?? p.hs_meeting_title ?? p.hs_task_subject, 500);
  const words = p.hs_note_body ?? p.hs_call_body ?? p.hs_email_text ?? p.hs_email_html ?? p.hs_meeting_body ?? p.hs_task_body;
  // Plain text emails can hold "<name@example.com>", which isn't a tag.
  const body = clip(p.hs_email_text ? words : plainText(words), 100_000);
  const task = type === "tasks";
  return {
    hubspot_id: `${type}:${a.id}`,
    type: { notes: "note", calls: "call", emails: "email", meetings: "meeting", tasks: "task" }[type],
    subject: (p.hs_email_direction === "INCOMING_EMAIL" ? clip(`Received: ${subject ?? "(no subject)"}`, 500) : subject) ?? (body ? undefined : "(empty)"),
    body,
    happened_at: moment(p.hs_timestamp ?? p.hs_createdate),
    created_at: moment(p.hs_createdate),
    ...(task && { due_date: moment(p.hs_timestamp)?.slice(0, 10), done: p.hs_task_status === "COMPLETED" }),
    owner: p.hubspot_owner_id,
    company_id: linked(a, "companies").find((id) => ids.companies.has(id)),
    contact_id: linked(a, "contacts").find((id) => ids.contacts.has(id)),
    deal_id: linked(a, "deals").find((id) => ids.deals.has(id)),
  };
});

if (only) {
  // The companies with the most to look at first (a contact, a deal, something
  // that happened), then the newest.
  const has = [contactRows, dealRows, activityRows].map((rows) => new Set(rows.map((r) => r.company_id)));
  const full = (c) => has.filter((h) => h.has(c.hubspot_id)).length;
  companyRows = companyRows
    .toSorted((a, b) => full(b) - full(a) || (b.created_at ?? "").localeCompare(a.created_at ?? ""))
    .slice(0, only);
  // Only what has all its links here: a later full run skips what's already
  // there, so a link missing now would stay missing.
  const picked = (rows) => new Set(rows.map((r) => r.hubspot_id));
  const inside = (id, set) => !id || set.has(id);
  const theirs = picked(companyRows);
  contactRows = contactRows.filter((c) => theirs.has(c.company_id));
  const people = picked(contactRows);
  dealRows = dealRows.filter((d) => theirs.has(d.company_id) && inside(d.contact_id, people));
  const sales = picked(dealRows);
  activityRows = activityRows.filter(
    (a) =>
      (a.company_id || a.contact_id || a.deal_id) &&
      inside(a.company_id, theirs) &&
      inside(a.contact_id, people) &&
      inside(a.deal_id, sales),
  );
}

console.log(`\nFor ${brand}${only ? `, only ${only} companies` : ""}:`);
console.log(`  pipelines   ${mine.pipelines.map((p) => p.label.trim()).join(", ")}`);
for (const [name, rows] of Object.entries({ companies: companyRows, contacts: contactRows, deals: dealRows }))
  console.log(`  ${name.padEnd(11)} ${rows.length}`);
for (const type of new Set(activityRows.map((a) => a.type)))
  console.log(`  ${`${type}s`.padEnd(11)} ${activityRows.filter((a) => a.type === type).length}`);
console.log(`  (in HubSpot in all: ${companies.length} companies, ${contacts.length} contacts, ${deals.length} deals)`);
if (only) for (const c of companyRows) console.log(`    ${c.name}`);
for (const [issue, names] of only ? [] : issues)
  console.log(`\n${issue}: ${names.length}\n  ${names.slice(0, 10).join("\n  ")}${names.length > 10 ? "\n  …" : ""}`);

// ---- 4. Save them ----

async function app(method, path, body) {
  const result = await request(`${CRM_URL}/api/v1/${path}`, {
    method,
    headers: { authorization: `Bearer ${CRM_KEY}`, "content-type": "application/json" },
    body: body && JSON.stringify(body),
  });
  return { ...result, error: result.status < 300 ? null : (result.body.error?.message ?? `error ${result.status}`) };
}
async function must(method, path, body) {
  const { error, body: data } = await app(method, path, body);
  if (error) throw new Error(`${path}: ${error}`);
  return data;
}

if (!CRM_URL || !CRM_KEY) {
  console.log("\nTrial only: nothing was saved.");
  process.exit(0);
}

const me = await must("GET", "me");
const workspace = me.workspace.name;
const members = new Set((await must("GET", "members")).data.map((m) => m.email.toLowerCase()));
const everyRow = [...companyRows, ...contactRows, ...dealRows, ...activityRows];
const strangers = new Map();
for (const row of everyRow) {
  const email = owners.get(String(row.owner))?.toLowerCase();
  if (row.owner && !members.has(email)) strangers.set(email ?? row.owner, (strangers.get(email ?? row.owner) ?? 0) + 1);
  row.owner = members.has(email) ? email : null;
}
console.log(`\nWorkspace: ${workspace}`);
for (const [who, n] of strangers) console.log(`  ${who} isn't a member, so ${n} records get no owner`);

if (!run) {
  console.log(`\nTrial only: nothing was saved. To save, add: --run "${workspace}"`);
  process.exit(0);
}
if (into !== workspace) {
  console.error(`\nStopped: this key belongs to "${workspace}", not "${into}". Nothing was saved.`);
  process.exit(1);
}

const existing = (await must("GET", "crm/pipelines")).data;
// A pipeline that's already there must have the stages its deals are in.
const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
const absent = new Set(
  dealRows.flatMap((d) => {
    const there = existing.find((e) => same(e.name, d.pipeline));
    return there && !there.stages.some((s) => same(s.name, d.stage)) ? [`${d.pipeline}: ${d.stage}`] : [];
  }),
);
if (absent.size) {
  console.error(`\nStopped: add these stages to the pipelines first. Nothing was saved.\n  ${[...absent].join("\n  ")}`);
  process.exit(1);
}
for (const p of mine.pipelines) {
  if (existing.some((e) => same(e.name, p.label))) continue;
  await must("POST", "crm/pipelines", {
    name: p.label.trim(),
    stages: [...p.stages]
      .sort((a, b) => a.displayOrder - b.displayOrder)
      .map((s) => ({ name: s.label.trim(), kind: kindOf(s), probability: Math.round(Number(s.metadata.probability) * 100) })),
  });
}

/** HubSpot id → our id, of what's already there. */
async function present(path) {
  const found = new Map();
  let offset = 0;
  while (offset !== null) {
    const page = await must("GET", `crm/${path}?limit=200&sort=newest&offset=${offset}`);
    for (const r of page.data) if (r.hubspot_id) found.set(r.hubspot_id, r.id);
    offset = page.next_offset;
  }
  return found;
}

let failed = 0;
async function save(path, rows, resolve = (r) => r) {
  const saved = await present(path);
  const missing = rows.filter((r) => !saved.has(r.hubspot_id));
  let added = 0;
  const queue = missing.values();
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (const row of queue) {
        const { error, body } = await app("POST", `crm/${path}`, resolve(row));
        if (error) {
          failed++;
          console.log(`  not saved: ${path} ${row.hubspot_id}: ${error}`);
          continue;
        }
        saved.set(row.hubspot_id, body.id);
        if (++added % 250 === 0) console.log(`  ${path}: ${added} of ${missing.length}`);
      }
    }),
  );
  console.log(`${path}: ${added} added, ${rows.length - missing.length} were already there`);
  return saved;
}

console.log("\nSaving…");
const link = (map, id) => (id ? map.get(id) : undefined);
const savedCompanies = await save("companies", companyRows);
const savedContacts = await save("contacts", contactRows, (r) => ({
  ...r,
  company_id: link(savedCompanies, r.company_id),
}));
const links = (r) => ({
  company_id: link(savedCompanies, r.company_id),
  contact_id: link(savedContacts, r.contact_id),
});
const savedDeals = await save("deals", dealRows, (r) => ({ ...r, ...links(r) }));
await save("activities", activityRows, (r) => ({ ...r, ...links(r), deal_id: link(savedDeals, r.deal_id) }));
console.log(failed ? `\nDone, but ${failed} records were not saved. Run it again to retry them.` : "\nDone. Everything was saved.");
process.exit(failed ? 1 : 0);
