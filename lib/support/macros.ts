import type { SupportContact } from "@/lib/support/api";
import { accountSets, factOf, isPlanFact, PLAN, STATUS } from "@/lib/support/account";
import type { MacroAction, Site, Visitor } from "@/lib/support/types";
import { zoneOf } from "@/lib/support/zone";
import { valueText } from "@/lib/crm/labels";

// What macros can fill in and do. The database checks and does the actions (migration 0055).

export type Detail = { key: string; label: string; sample: string };
export const DETAILS: { title: string; items: Detail[] }[] = [
  {
    title: "Customer",
    items: [
      { key: "name", label: "First name", sample: "Sam" },
      { key: "full_name", label: "Full name", sample: "Sam Carter" },
      { key: "email", label: "Email", sample: "sam@example.com" },
      { key: "phone", label: "Phone", sample: "555 0100" },
      { key: "job_title", label: "Job title", sample: "Owner" },
      { key: "city", label: "City", sample: "Austin" },
      { key: "country", label: "Country", sample: "United States" },
      { key: "their_time", label: "Their time", sample: "9:30 AM" },
      { key: "page", label: "Page they're on", sample: "https://example.com/pricing" },
    ],
  },
  {
    title: "Company and account",
    items: [
      { key: "company", label: "Company name", sample: "Carter Repairs" },
      { key: "company_website", label: "Company website", sample: "example.com" },
      { key: "company_phone", label: "Company phone", sample: "555 0101" },
      { key: "industry", label: "Industry", sample: "Phone repair" },
      { key: "plan", label: "Plan", sample: "Pro" },
      { key: "status", label: "Account status", sample: "active" },
      { key: "owner", label: "Their contact person", sample: "Alex" },
    ],
  },
  {
    title: "You and your team",
    items: [
      { key: "me", label: "Your first name", sample: "Jamie" },
      { key: "my_full_name", label: "Your full name", sample: "Jamie Lee" },
      { key: "website", label: "Name of the website", sample: "Acme" },
      { key: "greeting", label: "Good morning, afternoon or evening", sample: "Good morning" },
      { key: "today", label: "Today's date", sample: "January 5" },
    ],
  },
];
type Value = { text: string; /** From the CRM, or their account: not for just anyone. */ private?: boolean };
export type Values = Map<string, Value>;
export const SAMPLES: Values = new Map(DETAILS.flatMap((g) => g.items).map((d) => [d.key, { text: d.sample }]));

const first = (name: string) => name.trim().split(/\s+/)[0];

/** Everything known about the customer and whoever answers. */
export function valuesOf({ visitor: v, contact, site, me, nameOf, now = Date.now() }: {
  visitor: Visitor; contact: SupportContact | null; site: Site | undefined; me: string; nameOf: (id: string) => string; now?: number;
}): Values {
  const out: Values = new Map();
  const put = (key: string, text: string | null | undefined, secret = false) => {
    if (text?.trim() && !out.has(key)) out.set(key, { text: text.trim(), ...(secret && { private: true }) });
  };
  const company = contact?.company;
  // A contact without a name goes by their address or number.
  const known = contact && contact.name !== contact.email && contact.name !== contact.phone ? contact.name : null;
  put("full_name", v.name);
  put("full_name", known, true);
  const full = out.get("full_name");
  put("name", full && first(full.text), full?.private);
  put("email", v.email);
  put("phone", contact?.phone, true);
  put("job_title", contact?.job_title, true);
  put("city", v.about.city);
  try {
    put("country", v.about.country && new Intl.DisplayNames(["en"], { type: "region" }).of(v.about.country));
  } catch {
    put("country", v.about.country);
  }
  const zone = zoneOf(v.about.tz, now);
  put("their_time", zone?.clock);
  put("page", v.about.page);
  put("company", company?.name, true);
  put("company_website", company?.domain, true);
  put("company_phone", company?.phone, true);
  put("industry", company?.industry, true);
  const sets = accountSets(v, contact);
  put("plan", factOf(sets, PLAN), true);
  put("status", factOf(sets, STATUS)?.replaceAll("_", " "), true);
  const owner = contact?.owner_id ?? company?.owner_id;
  put("owner", owner && first(nameOf(owner)), true);
  put("me", first(nameOf(me)));
  put("my_full_name", nameOf(me));
  put("website", site?.name);
  // By their clock, when it's known.
  const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: zone ? v.about.tz : undefined }).format(now));
  put("greeting", hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening");
  put("today", new Date(now).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: zone ? v.about.tz : undefined }));
  // Your own fields, by their names.
  for (const set of sets)
    for (const [key, value] of Object.entries(set ?? {}))
      if (!isPlanFact(key) && value !== null && value !== undefined && value !== "") put(key.toLowerCase(), valueText(value), true);
  return out;
}

// {name}, {name|there}, and with two brackets as in workflows.
const TOKEN = /\{\{\s*([a-z][a-z0-9_]*)\s*(?:\|([^{}\n]*))?\}\}|\{\s*([a-z][a-z0-9_]*)\s*(?:\|([^{}\n]*))?\}/gi;

/** `gaps`: what isn't known, still in the text the way it was written. */
export function fillIn(text: string, values: Values): { text: string; gaps: string[]; secret: boolean } {
  const gaps: string[] = [];
  let secret = false;
  const filled = text.replace(TOKEN, (whole, k2, or2, k1, or1) => {
    const key = String(k2 ?? k1).toLowerCase();
    const found = values.get(key);
    if (found) {
      secret ||= !!found.private;
      return found.text;
    }
    const otherwise = (or2 ?? or1)?.trim() ?? (key === "name" ? "there" : undefined);
    if (otherwise !== undefined) return otherwise;
    gaps.push(whole);
    return whole;
  });
  return { text: filled, gaps: [...new Set(gaps)], secret };
}

/** An answer someone wrote, for use with anyone: the name in the greeting makes way for {name}. */
export function forAnyone(text: string, name: string | null | undefined): string {
  const who = name?.trim() && first(name);
  if (!who) return text;
  const at = /^(\s*(?:hi|hello|hey|dear|good (?:morning|afternoon|evening))\s+)(\S+?)(?=[\s,.!]|$)/i.exec(text);
  return at && at[2].toLowerCase() === who.toLowerCase() ? `${at[1]}{name}${text.slice(at[0].length)}` : text;
}

export const ACTIONS: Record<MacroAction["type"], string> = {
  close: "Close the conversation",
  snooze: "Snooze",
  tag: "Add a tag",
  untag: "Remove a tag",
  priority: "Set the priority",
  assign: "Give it to",
  note: "Leave a note for the team",
};
export function newAction(type: MacroAction["type"]): MacroAction {
  if (type === "tag" || type === "untag") return { type, value: "" };
  if (type === "priority") return { type, value: "high" };
  if (type === "assign") return { type, to: "me" };
  if (type === "note") return { type, text: "" };
  if (type === "snooze") return { type, hours: 24 };
  return { type: "close" };
}
export const ends = (a: MacroAction) => a.type === "close" || a.type === "snooze";
export const SNOOZES: [hours: number, label: string][] = [[1, "1 hour"], [3, "3 hours"], [24, "1 day"], [48, "2 days"], [72, "3 days"], [168, "1 week"], [336, "2 weeks"], [720, "30 days"]];
const span = (hours: number) => SNOOZES.find(([h]) => h === hours)?.[1] ?? `${hours} hours`;

export function actionText(a: MacroAction, nameOf: (id: string) => string): string {
  switch (a.type) {
    case "tag": return `Add tag ${a.value}`;
    case "untag": return `Remove tag ${a.value}`;
    case "priority": return `Priority: ${a.value}`;
    case "assign": return a.to === "me" ? "Give it to me" : a.to === "nobody" ? "Move to the team inbox" : a.to === "owner" ? "Give it to the contact's owner" : `Give it to ${nameOf(a.to)}`;
    case "note": return "Leave a note";
    case "snooze": return `Snooze for ${span(a.hours)}`;
    case "close": return "Close the conversation";
  }
}
/** Two macros after each other: what can only be one thing is what the last one says. */
export function addActions(now: MacroAction[], more: MacroAction[]): MacroAction[] {
  let all = now;
  for (const a of more) {
    const same = (b: MacroAction) =>
      ends(a) ? ends(b)
      : a.type === "tag" || a.type === "untag" ? (b.type === "tag" || b.type === "untag") && b.value.trim().toLowerCase() === a.value.trim().toLowerCase()
      : a.type === "note" ? b.type === "note" && b.text === a.text
      : b.type === a.type;
    all = [...all.filter((b) => !same(b)), a];
  }
  return all;
}

/** What still has to be filled in, or null. */
export function missingInMacro(title: string, body: string, actions: MacroAction[]): string | null {
  if (!title.trim()) return "Give the macro a name.";
  if (!body.trim() && actions.length === 0) return "Write a text or add an action.";
  if (actions.some((a) => ("value" in a && !a.value.trim()) || ("text" in a && !a.text.trim()))) return "Fill in every action, or remove it.";
  if (actions.filter(ends).length > 1) return "A macro can close or snooze, not both.";
  return null;
}
