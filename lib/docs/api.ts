import { deliverNews } from "@/lib/push/ping";
import { createClient } from "@/lib/supabase/client";
import type { Profile } from "@/lib/database.types";
import type { Doc, DocAccess, DocComment, DocEvent, DocMember, DocVersion } from "@/lib/docs/types";

// Documents are read and changed straight from the browser: the database's
// rules and functions (migration 0041) decide who may.

/** A document without its text, which can be large. */
export type DocRow = Omit<Doc, "content" | "seq">;
const COLUMNS =
  "id, org_id, project_id, parent_id, root_id, title, icon, excerpt, audience, role, public_token, created_by, updated_by, created_at, updated_at, archived_at";

export const docKeys = {
  list: (orgId: string) => ["docs", orgId] as const,
  one: (id: string) => ["doc", id] as const,
  pages: (rootId: string) => ["doc", rootId, "pages"] as const,
  members: (rootId: string) => ["doc", rootId, "members"] as const,
  comments: (id: string) => ["doc", id, "comments"] as const,
  activity: (id: string) => ["doc", id, "activity"] as const,
  versions: (id: string) => ["doc", id, "versions"] as const,
};

const notSetUp = (code: string | undefined) => code === "PGRST205" || code === "42P01";

/** What went wrong, in words. P0001 and 42501 come from our functions, written for people. */
function words(error: { code?: string; message: string } | null): string | null {
  if (!error) return null;
  if (error.code === "P0001" || (error.code === "42501" && !/row-level|permission denied/.test(error.message)))
    return error.message;
  return "That didn't work. Check your connection and try again.";
}

/** Every document and page the person can open; null before migration 0041. */
export async function fetchDocs(orgId: string): Promise<DocRow[] | null> {
  const { data, error } = await createClient()
    .from("docs")
    .select(COLUMNS)
    .eq("org_id", orgId)
    .order("updated_at", { ascending: false })
    .limit(1000);
  if (notSetUp(error?.code)) return null;
  if (error) throw error;
  return data as unknown as DocRow[];
}

export async function fetchDoc(id: string): Promise<{ doc: DocRow; access: DocAccess } | null> {
  const supabase = createClient();
  const [row, role] = await Promise.all([
    supabase.from("docs").select(COLUMNS).eq("id", id).maybeSingle(),
    supabase.rpc("doc_role", { p_doc: id }),
  ]);
  if (row.error?.code === "22P02" || notSetUp(row.error?.code)) return null;
  if (row.error) throw row.error;
  if (role.error) throw role.error;
  return row.data ? { doc: row.data as unknown as DocRow, access: role.data as DocAccess } : null;
}

/** A document and every page in it, oldest first. */
export async function fetchPages(rootId: string): Promise<DocRow[]> {
  const { data, error } = await createClient()
    .from("docs")
    .select(COLUMNS)
    .or(`id.eq.${rootId},root_id.eq.${rootId}`)
    .order("created_at");
  if (error) throw error;
  return data as unknown as DocRow[];
}

export async function fetchDocMembers(rootId: string): Promise<DocMember[]> {
  const { data, error } = await createClient().from("doc_members").select("*").eq("doc_id", rootId).order("created_at");
  if (error) throw error;
  return data;
}

export async function fetchDocComments(id: string): Promise<DocComment[]> {
  const { data, error } = await createClient().from("doc_comments").select("*").eq("doc_id", id).order("created_at");
  if (error) throw error;
  return data;
}

export async function fetchDocActivity(id: string): Promise<DocEvent[]> {
  const { data, error } = await createClient()
    .from("doc_activity")
    .select("*")
    .eq("doc_id", id)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw error;
  return data;
}

export async function fetchDocVersions(id: string): Promise<Omit<DocVersion, "content">[]> {
  const { data, error } = await createClient()
    .from("doc_versions")
    .select("id, doc_id, title, user_id, created_at")
    .eq("doc_id", id)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data;
}

export async function fetchDocVersion(id: string): Promise<DocVersion> {
  const { data, error } = await createClient().from("doc_versions").select("*").eq("id", id).single();
  if (error) throw error;
  return data;
}

/** Everyone in the workspace. */
export async function fetchPeople(orgId: string): Promise<Profile[]> {
  const { data, error } = await createClient()
    .from("organization_members")
    .select("profiles(*)")
    .eq("org_id", orgId);
  if (error) throw error;
  return data.map((r) => (r as unknown as { profiles: Profile }).profiles).filter(Boolean);
}

export async function createDoc(p: {
  orgId: string;
  projectId?: string | null;
  parentId?: string | null;
}): Promise<{ id: string } | { error: string }> {
  const { data, error } = await createClient().rpc("create_doc", {
    p_org: p.orgId,
    p_project: p.projectId ?? null,
    p_parent: p.parentId ?? null,
  });
  return error ? { error: words(error)! } : { id: data };
}

type Args = {
  rename_doc: { p_doc: string; p_title: string; p_icon: string | null };
  comment_on_doc: {
    p_doc: string;
    p_body: DocComment["body"];
    p_quote?: string | null;
    p_parent?: string | null;
    p_mentions?: string[];
    p_text?: string;
  };
  mention_in_doc: { p_doc: string; p_user: string };
  resolve_doc_comment: { p_comment: string; p_resolved: boolean };
  delete_doc_comment: { p_comment: string };
  set_doc_access: { p_doc: string; p_audience: Doc["audience"]; p_role: Doc["role"] };
  share_doc: { p_doc: string; p_user: string; p_role: Doc["role"] | null };
  set_doc_public: { p_doc: string; p_on: boolean };
  archive_doc: { p_doc: string; p_archive: boolean };
  delete_doc: { p_doc: string };
};

/** Changes something about a document. An error in words, or null. */
/** Changes that put something in people's bells. */
const TELLS = new Set<keyof Args>(["comment_on_doc", "mention_in_doc", "share_doc"]);

export async function changeDoc<K extends keyof Args>(change: K, args: Args[K]): Promise<string | null> {
  const { error } = await createClient().rpc(change, args as never);
  if (!error && TELLS.has(change)) deliverNews();
  return words(error);
}
