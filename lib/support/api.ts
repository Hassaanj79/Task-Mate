import { createClient } from "@/lib/supabase/client";
import { words } from "@/lib/chat/api";
import { sizeOf } from "@/lib/support/visitor";
import { INVOICE, INVOICES, type InvoiceList } from "@/lib/crm/invoice-list";
import type { Lifecycle, Properties, StageKind } from "@/lib/crm/types";
import type { Conversation, Counts, InboxRow, MentionKind, Priority, Macro, Site, SupportFile, SupportFunctions, SupportMention, SupportMessage, SupportTask, TaskView, View, Visitor } from "@/lib/support/types";

// Support, for the team: read and changed straight from the browser. The
// database's rules and functions (migration 0046) decide who may.

export const supportKeys = {
  all: (orgId: string) => ["support", orgId] as const,
  counts: (orgId: string) => ["support", orgId, "counts"] as const,
  inbox: (orgId: string, view: View, query: string, site: string | null, tag: string | null, priority: Priority | null) => ["support", orgId, "inbox", view, query, site, tag, priority] as const,
  conversation: (orgId: string, id: string) => ["support", orgId, "conversation", id] as const,
  /** For the CRM: of a contact or a company. */
  about: (orgId: string, who: string) => ["support", orgId, "about", who] as const,
  mentions: (orgId: string, what: MentionKind | "new") => ["support", orgId, "mentions", what] as const,
  invoices: (orgId: string, company: string) => ["support-invoices", orgId, company] as const,
  tasks: (orgId: string, what: string) => ["support", orgId, "tasks", what] as const,
  /** Set up once, and seldom changed: not read again with every message. */
  sites: (orgId: string) => ["support-setup", orgId, "sites"] as const,
  macros: (orgId: string) => ["support-setup", orgId, "macros"] as const,
  articles: (orgId: string) => ["support-setup", orgId, "articles"] as const,
  tags: (orgId: string) => ["support-setup", orgId, "tags"] as const,
  merge: (orgId: string) => ["support-setup", orgId, "merge"] as const,
  workflows: (orgId: string) => ["support-setup", orgId, "workflows"] as const,
  away: (orgId: string) => ["support-setup", orgId, "away"] as const,
  reassign: (orgId: string) => ["support-setup", orgId, "reassign"] as const,
};

/** Calls one of the functions; what went wrong comes back in words. */
export async function callSupport<K extends keyof SupportFunctions>(
  fn: K,
  args: SupportFunctions[K]["Args"],
): Promise<{ data: SupportFunctions[K]["Returns"]; error: null } | { data: null; error: string }> {
  const { data, error } = await createClient().rpc(fn, args as never);
  if (error) return { data: null, error: words(error) };
  return { data: data as SupportFunctions[K]["Returns"], error: null };
}

/** null before migration 0046. */
export async function fetchCounts(orgId: string): Promise<Counts | null> {
  const { data, error } = await createClient().rpc("support_counts", { p_org: orgId });
  if (error?.code === "PGRST202" || error?.code === "42883") return null;
  if (error) throw error;
  return data[0] ?? { mine: 0, unassigned: 0, open: 0, snoozed: 0, waiting: 0 };
}

export const PAGE = 50;
export async function fetchInbox(orgId: string, view: View, query: string, site: string | null, tag: string | null, priority: Priority | null, before: string | null): Promise<InboxRow[]> {
  const { data, error } = await createClient().rpc("support_inbox", {
    p_org: orgId,
    // Searching looks everywhere.
    p_view: query ? "all" : view,
    p_query: query || null,
    p_site: site,
    p_tag: tag,
    p_before: before,
    // Only from migration 0053 on.
    ...(priority && { p_priority: priority }),
  });
  if (error) throw error;
  return data;
}

type SupportDeal = { id: string; name: string; amount: number | null; stage: { name: string; kind: StageKind } | null };
/** What the CRM knows about a visitor. */
export type SupportContact = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  job_title: string | null;
  lifecycle: Lifecycle;
  owner_id: string | null;
  properties: Properties;
  company: {
    id: string; name: string; domain: string | null; phone: string | null; address: string | null; city: string | null; state: string | null; zip: string | null;
    country: string | null; industry: string | null; description: string | null; deals: SupportDeal[]; lifecycle: Lifecycle; owner_id: string | null; properties: Properties; getrepair: Properties | null;
  } | null;
  deals: SupportDeal[];
};
const CONTACT = `id, name, email, phone, job_title, lifecycle, owner_id, properties,
  company:crm_companies(id, name, domain, phone, address, city, state, zip, country, industry, description, lifecycle, owner_id, properties, getrepair,
    deals:crm_deals(id, name, amount, stage:crm_stages(name, kind)))`;

type Chat = Pick<Conversation, "id" | "visitor_id" | "site_id" | "status" | "assignee_id" | "rating" | "last_text" | "last_from" | "last_message_at">;
export const CHATS = 50;
/**
 * Every conversation with someone, also from their other browsers and devices:
 * those with the same contact in the CRM or, without one, the same address.
 */
async function fetchChats(v: Visitor): Promise<Chat[]> {
  const db = createClient();
  const ids = new Set([v.id]);
  if (v.contact_id || v.email) {
    const same = db.from("support_visitors").select("id, email").eq("org_id", v.org_id).order("last_seen", { ascending: false }).limit(100);
    const { data, error } = await (v.contact_id ? same.eq("contact_id", v.contact_id) : same.is("contact_id", null).ilike("email", v.email!.replace(/[\\%_]/g, "\\$&")));
    if (error) throw error;
    // In a pattern * stands for anything as well.
    for (const o of data) if (v.contact_id || o.email?.toLowerCase() === v.email!.toLowerCase()) ids.add(o.id);
  }
  const { data, error } = await db.from("support_conversations").select("id, visitor_id, site_id, status, assignee_id, rating, last_text, last_from, last_message_at")
    .eq("org_id", v.org_id).in("visitor_id", [...ids]).order("last_message_at", { ascending: false }).limit(CHATS);
  if (error) throw error;
  return data as Chat[];
}

export type OpenConversation = {
  conversation: Conversation;
  visitor: Visitor;
  contact: SupportContact | null;
  messages: SupportMessage[];
  /** All of theirs, this one too. */
  chats: Chat[];
};
const VISITOR = "id, org_id, site_id, live, external_id, name, email, email_ok, data, about, contact_id, blocked_at, first_seen, last_seen";
export async function fetchConversation(id: string): Promise<OpenConversation | null> {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return null;
  const db = createClient();
  const read = (columns: string) =>
    db.from("support_messages").select(columns).eq("conversation_id", id).order("seq", { ascending: false }).limit(500);
  const [c, m] = await Promise.all([
    db.from("support_conversations").select("*").eq("id", id).maybeSingle(),
    // Until migration 0062 is applied there are no reactions.
    read("*, reactions:support_reactions(user_id, emoji)").order("created_at", { referencedTable: "support_reactions" })
      .then((r) => (r.error?.code === "PGRST200" ? read("*") : r)),
  ]);
  if (c.error || m.error) throw c.error ?? m.error;
  if (!c.data) {
    // Merged into another one; before migration 0057 that's an error, and it's just gone.
    const { data: to } = await db.from("support_merged").select("into_id").eq("id", id).maybeSingle();
    return to ? fetchConversation(to.into_id) : null;
  }
  const v = await db.from("support_visitors").select(VISITOR).eq("id", c.data.visitor_id).single();
  if (v.error) throw v.error;
  const visitor = v.data as unknown as Visitor;
  const chats = fetchChats(visitor);
  // Its error, if any, is thrown at the end.
  chats.catch(() => {});
  let contact: OpenConversation["contact"] = null;
  if (visitor.contact_id) {
    const [found, deals] = await Promise.all([
      db.from("crm_contacts").select(CONTACT).eq("id", visitor.contact_id)
        .order("created_at", { referencedTable: "company.deals", ascending: false }).limit(5, { referencedTable: "company.deals" }).maybeSingle(),
      db.from("crm_deals").select("id, name, amount, stage:crm_stages(name, kind)").eq("contact_id", visitor.contact_id).order("created_at", { ascending: false }).limit(5),
    ]);
    if (found.data) contact = { ...(found.data as unknown as SupportContact), deals: (deals.data ?? []) as unknown as SupportContact["deals"] };
  }
  return { conversation: c.data, visitor, contact, messages: (m.data as unknown as SupportMessage[]).reverse(), chats: await chats };
}

export type RecordChat = Pick<Conversation, "id" | "status" | "assignee_id" | "rating" | "last_text" | "last_from" | "last_message_at" | "created_at"> & {
  visitor: Pick<Visitor, "id" | "name" | "email">;
};
/** The conversations with a contact, or with everyone of a company; null when support isn't set up. */
export async function fetchRecordChats(orgId: string, who: { contact: string } | { company: string }): Promise<{ chats: RecordChat[]; total: number } | null> {
  const contact = "contact" in who;
  const { data, error, count } = await createClient().from("support_conversations")
    .select(`id, status, assignee_id, rating, last_text, last_from, last_message_at, created_at,
      visitor:support_visitors!inner(id, name, email, contact_id${contact ? "" : ", contact:crm_contacts!inner(company_id)"})`, { count: "exact" })
    .eq("org_id", orgId).eq(contact ? "visitor.contact_id" : "visitor.contact.company_id", contact ? who.contact : who.company)
    .order("last_message_at", { ascending: false }).limit(CHATS);
  if (error?.code === "PGRST205" || error?.code === "42P01") return null;
  if (error) throw error;
  return { chats: data as unknown as RecordChat[], total: count ?? data.length };
}

/** A company's newest invoices; null before migration 0058. */
export async function fetchInvoices(orgId: string, company: string): Promise<InvoiceList | null> {
  const { data, error, count } = await createClient().from("crm_invoices").select(INVOICE, { count: "exact" })
    .eq("org_id", orgId).eq("company_id", company).order("issued_on", { ascending: false }).order("id").limit(INVOICES);
  if (error?.code === "PGRST205") return null;
  if (error) throw error;
  return { list: data, total: count ?? data.length };
}

/** About one customer, or all that came from conversations; null before migration 0056. */
export async function fetchTasks(orgId: string, view: TaskView, conversation: string | null): Promise<SupportTask[] | null> {
  const { data, error } = await createClient().rpc("support_task_list", { p_org: orgId, p_conversation: conversation, p_view: view });
  if (error?.code === "PGRST202" || error?.code === "42883") return null;
  if (error) throw error;
  return data;
}
/** The conversations a task came up in, the newest first. Nothing before migration 0056. */
export async function fetchTaskChats(taskId: string): Promise<{ id: string; name: string }[]> {
  const { data, error } = await createClient().from("support_tasks")
    .select("conversation:support_conversations(id, visitor:support_visitors(name, email))").eq("task_id", taskId).order("created_at", { ascending: false }).limit(5);
  if (error) return [];
  const rows = data as unknown as { conversation: { id: string; visitor: Pick<Visitor, "name" | "email"> } | null }[];
  return rows.flatMap(({ conversation: c }) => (c ? [{ id: c.id, name: c.visitor.name?.trim() || c.visitor.email || "A visitor" }] : []));
}

const missing = (code: string | undefined) => code === "PGRST202" || code === "42883";
/** null before migration 0062. */
export async function fetchMentions(orgId: string, what: MentionKind, before: string | null): Promise<SupportMention[] | null> {
  const { data, error } = await createClient().rpc("support_mentions", { p_org: orgId, p_what: what, p_before: before });
  if (missing(error?.code)) return null;
  if (error) throw error;
  return data;
}
export async function fetchNewMentions(orgId: string): Promise<number | null> {
  const { data, error } = await createClient().rpc("support_mentions_new", { p_org: orgId });
  if (missing(error?.code)) return null;
  if (error) throw error;
  return data;
}

export async function fetchSites(orgId: string): Promise<Site[]> {
  const { data, error } = await createClient().from("support_sites").select("*").eq("org_id", orgId).order("created_at");
  if (error) throw error;
  return data;
}
export async function fetchMacros(orgId: string): Promise<Macro[]> {
  const { data, error } = await createClient().from("support_replies").select("*").eq("org_id", orgId).order("title").limit(1000);
  if (error) throw error;
  return data;
}
export const ARTICLE_ROW = "id, org_id, site_id, title, summary, topic, source_url, published, views, helped, not_helped, updated_at";
export type ArticleRow = Pick<import("@/lib/support/types").Article, "id" | "org_id" | "site_id" | "title" | "summary" | "topic" | "source_url" | "published" | "views" | "helped" | "not_helped" | "updated_at">;
export async function fetchArticles(orgId: string): Promise<ArticleRow[]> {
  const { data, error } = await createClient().from("support_articles").select(ARTICLE_ROW).eq("org_id", orgId).order("topic").order("title").limit(1000);
  if (error) throw error;
  return data as unknown as ArticleRow[];
}
/** Empty before migration 0053. */
export async function fetchTags(orgId: string): Promise<string[]> {
  const { data } = await createClient().rpc("support_tags", { p_org: orgId });
  return data ?? [];
}
export async function canMerge(): Promise<boolean> {
  const { error } = await createClient().from("support_merged").select("id").limit(1);
  return !error;
}
export async function fetchAway(orgId: string): Promise<string[]> {
  const { data, error } = await createClient().from("support_away").select("user_id").eq("org_id", orgId);
  if (error) throw error;
  return data.map((a) => a.user_id);
}
/** Their own choice; null when they haven't made one and the website's setting counts. */
export async function fetchReassign(orgId: string, me: string): Promise<boolean | null> {
  const { data, error } = await createClient().from("support_choices").select("reassign").eq("org_id", orgId).eq("user_id", me).maybeSingle();
  if (error) throw error;
  return data?.reassign ?? null;
}

// -- Files ------------------------------------------------------------------------

const BUCKET = "support-files";
const plain = (name: string) => name.normalize("NFKD").replace(/[^\w.-]+/g, "_").slice(-80) || "file";

export async function uploadAsTeam(orgId: string, userId: string, file: File): Promise<SupportFile> {
  const path = `${orgId}/team/${userId}/${crypto.randomUUID()}/${plain(file.name)}`;
  const [size, { error }] = await Promise.all([
    sizeOf(file),
    createClient().storage.from(BUCKET).upload(path, file, { contentType: file.type || "application/octet-stream" }),
  ]);
  if (error) throw new Error(/mime/i.test(error.message) ? `${file.name} is a kind of file that can't be sent here.` : `${file.name} couldn't be uploaded.`);
  return { path, name: file.name.slice(0, 255), size: file.size, mime: file.type, ...size };
}
export async function supportFileUrl(path: string, download?: string): Promise<string | null> {
  const { data } = await createClient().storage.from(BUCKET).createSignedUrl(path, 3600, download ? { download } : undefined);
  return data?.signedUrl ?? null;
}
export const removeSupportFiles = (paths: string[]) => (paths.length ? createClient().storage.from(BUCKET).remove(paths) : null);

/** A picture in an article, for everyone to see. */
export async function uploadArticlePicture(orgId: string, file: File): Promise<string> {
  const path = `${orgId}/${crypto.randomUUID()}/${plain(file.name)}`;
  const storage = createClient().storage.from("support-public");
  const { error } = await storage.upload(path, file, { contentType: file.type });
  if (error) throw new Error(/mime|size/i.test(error.message) ? "Pictures can be PNG, JPEG, GIF or WebP, up to 10 MB." : "The picture couldn't be uploaded.");
  return storage.getPublicUrl(path).data.publicUrl;
}
