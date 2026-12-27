import type { JSONContent } from "@tiptap/core";

export type DocRole = "view" | "comment" | "edit";
export type DocAudience = "private" | "project" | "workspace";
/** What a person may do: 0 nothing, 1 read, 2 comment, 3 edit, 4 share and delete. */
export type DocAccess = 0 | 1 | 2 | 3 | 4;

export type Doc = {
  id: string;
  org_id: string;
  project_id: string | null;
  parent_id: string | null;
  /** The document a page belongs to; null on the document itself. */
  root_id: string | null;
  title: string;
  icon: string | null;
  content: JSONContent | null;
  excerpt: string;
  seq: number;
  audience: DocAudience;
  role: DocRole;
  public_token: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
};
export type DocMember = { doc_id: string; user_id: string; role: DocRole; created_at: string };
export type DocVersion = {
  id: string;
  doc_id: string;
  title: string;
  content: JSONContent;
  user_id: string | null;
  created_at: string;
};
export type DocComment = {
  id: string;
  doc_id: string;
  parent_id: string | null;
  author_id: string | null;
  body: JSONContent;
  quote: string | null;
  resolved_at: string | null;
  created_at: string;
};
export type DocEvent = {
  id: number;
  doc_id: string;
  actor_id: string | null;
  action: string;
  meta: Record<string, string> | null;
  created_at: string;
};
export type PublicPage = Pick<Doc, "id" | "parent_id" | "title" | "icon">;
export type PublicDoc = Pick<Doc, "id" | "title" | "icon" | "content"> & { pages: PublicPage[] };

export const docTitle = (d: { title: string }) => d.title || "Untitled";

type ReadOnly<T> = { Row: T; Insert: Record<string, never>; Update: Record<string, never> };
export type DocTables = {
  docs: ReadOnly<Doc>;
  doc_members: ReadOnly<DocMember>;
  doc_updates: ReadOnly<{ doc_id: string; seq: number; data: string; created_at: string }>;
  doc_versions: ReadOnly<DocVersion>;
  doc_comments: ReadOnly<DocComment>;
  doc_activity: ReadOnly<DocEvent>;
};
export type DocFunctions = {
  doc_role: { Args: { p_doc: string }; Returns: DocAccess };
  create_doc: {
    Args: { p_org: string; p_project?: string | null; p_parent?: string | null; p_title?: string };
    Returns: string;
  };
  rename_doc: { Args: { p_doc: string; p_title: string; p_icon: string | null }; Returns: undefined };
  push_doc: {
    Args: {
      p_doc: string;
      p_base: number;
      p_data: string | null;
      p_content: JSONContent;
      p_excerpt: string;
    };
    Returns: { seq: number; current: boolean }[];
  };
  compact_doc: { Args: { p_doc: string; p_seq: number; p_data: string }; Returns: boolean };
  mention_in_doc: { Args: { p_doc: string; p_user: string }; Returns: undefined };
  comment_on_doc: {
    Args: {
      p_doc: string;
      p_body: JSONContent;
      p_quote?: string | null;
      p_parent?: string | null;
      p_mentions?: string[];
      p_text?: string;
    };
    Returns: string;
  };
  resolve_doc_comment: { Args: { p_comment: string; p_resolved: boolean }; Returns: undefined };
  delete_doc_comment: { Args: { p_comment: string }; Returns: undefined };
  set_doc_access: { Args: { p_doc: string; p_audience: DocAudience; p_role: DocRole }; Returns: undefined };
  share_doc: { Args: { p_doc: string; p_user: string; p_role: DocRole | null }; Returns: undefined };
  set_doc_public: { Args: { p_doc: string; p_on: boolean }; Returns: string | null };
  archive_doc: { Args: { p_doc: string; p_archive: boolean }; Returns: undefined };
  delete_doc: { Args: { p_doc: string }; Returns: undefined };
  get_public_doc: { Args: { p_token: string; p_page?: string | null }; Returns: PublicDoc | null };
};
