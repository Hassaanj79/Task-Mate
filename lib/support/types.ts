import type { Joined } from "@/lib/conditions";
import type { StatusCategory, TaskPriority, TaskType } from "@/lib/database.types";
import type { Reaction } from "@/lib/chat/types";
import type { EmailChoices } from "@/lib/email/hours";

// Support: the chat on a website and the inbox behind it (migration 0046).

/** "09:00" to "17:00", by day of the week; 0 is Sunday. */
export type Hours = { tz: string; days: Record<string, [string, string]> };
export type ReplyTime = "" | "minutes" | "hours" | "day";

export type Site = {
  id: string;
  org_id: string;
  key: string;
  name: string;
  enabled: boolean;
  domains: string[];
  color: string;
  side: "right" | "left";
  greeting: string;
  intro: string;
  reply_time: ReplyTime;
  hours: Hours | null;
  away: string;
  ask_email: "before" | "after" | "never";
  ask_rating: boolean;
  show_team: boolean;
  signed_only: boolean;
  team: string[];
  assign: "nobody" | "turns";
  /** Whether a reply goes to the team inbox when whoever has the conversation is offline. */
  reassign: boolean;
  make_leads: boolean;
  created_by: string | null;
  created_at: string;
};
/** What a macro does once it's sent. Closing or snoozing: one of the two, at the end. */
export type MacroAction =
  | { type: "tag" | "untag"; value: string }
  | { type: "priority"; value: Priority }
  /** Whoever sends it, the contact's owner, the team inbox, or someone by id. */
  | { type: "assign"; to: "me" | "owner" | "nobody" | (string & {}) }
  | { type: "note"; text: string }
  | { type: "snooze"; hours: number }
  | { type: "close" };
/** `actions` isn't there before migration 0055. */
export type Macro = { id: string; org_id: string; title: string; body: string; actions?: MacroAction[]; created_by: string | null; created_at: string };
export type ArticleBody = { type: "doc"; content?: unknown[] };
export type Article = {
  id: string;
  org_id: string;
  site_id: string | null;
  title: string;
  summary: string;
  topic: string;
  body: ArticleBody | null;
  /** Where it is on the company's own website: the link customers get. */
  source_url: string | null;
  published: boolean;
  views: number;
  helped: number;
  not_helped: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};
export type Prompt = {
  id: string;
  org_id: string;
  site_id: string;
  body: string;
  sender_id: string | null;
  page: string;
  seconds: number;
  enabled: boolean;
  answers: number;
  created_at: string;
};
export type About = Partial<Record<"page" | "title" | "referrer" | "browser" | "country" | "city" | "tz" | "lang", string>>;
export type Visitor = {
  id: string;
  org_id: string;
  site_id: string;
  live: string;
  external_id: string | null;
  name: string | null;
  email: string | null;
  email_ok: boolean;
  data: Record<string, string | number | boolean>;
  about: About;
  contact_id: string | null;
  blocked_at: string | null;
  first_seen: string;
  last_seen: string;
};
export type Priority = "low" | "normal" | "high" | "urgent";
export type Status = "open" | "snoozed" | "closed";
export type Conversation = {
  id: string;
  org_id: string;
  site_id: string;
  visitor_id: string;
  status: Status;
  snoozed_until: string | null;
  assignee_id: string | null;
  /** Not there before migration 0053. */
  priority?: Priority;
  tags: string[];
  last_seq: number;
  last_message_at: string;
  last_text: string;
  last_from: "visitor" | "team" | "auto";
  waiting_since: string | null;
  first_reply_at: string | null;
  closed_at: string | null;
  visitor_read: number;
  rating: number | null;
  rating_text: string | null;
  emailed_seq: number;
  created_at: string;
};
export type SupportFile = { path: string; name: string; size: number; mime: string; width?: number; height?: number };
export type MentionKind = "all" | "mentions" | "reactions";
/** Someone of the team mentioned this person, or reacted to what they wrote. */
export type SupportMention = {
  kind: "mention" | "reaction";
  at: string;
  actor_id: string | null;
  emoji: string | null;
  source: "support" | "chat";
  /** The conversation, or the channel. */
  place_id: string;
  /** What it's called; null for a direct message. */
  place: string | null;
  thread_id: string | null;
  message_id: string;
  note: boolean;
  body: string;
};
export type SupportMessage = {
  /** Of the team, for the team. Not there before migration 0062. */
  reactions?: Reaction[];
  id: string;
  seq: number;
  conversation_id: string;
  kind: "visitor" | "team" | "auto" | "note" | "event";
  author_id: string | null;
  body: string;
  files: SupportFile[];
  /** Buttons to answer with. */
  choices?: string[] | null;
  created_at: string;
};
export type View = "open" | "mine" | "unassigned" | "snoozed" | "closed" | "all";
export type InboxRow = Pick<
  Conversation,
  | "id" | "site_id" | "visitor_id" | "status" | "snoozed_until" | "assignee_id" | "priority" | "tags" | "last_seq" | "last_message_at"
  | "last_text" | "last_from" | "waiting_since" | "rating" | "created_at"
> & { name: string | null; email: string | null; last_seen: string; country: string | null; unread: boolean };
export type Counts = { mine: number; unassigned: number; open: number; snoozed: number; waiting: number };
/** How many, and how long in seconds: the average and the middle one. */
export type Took = { n: number; avg: number | null; mid: number | null };
/** What someone did in a period; with no id, everyone together. */
export type Performance = {
  id: string | null;
  sent: number;
  conversations: number;
  took: number;
  first: Took;
  reply: Took;
  /** Answers within the target. */
  in_time: number;
  handling: Took;
  close: Took;
  rating: number | null;
  rated: number;
};
export type SupportReport = {
  started: number;
  answered: number;
  closed: number;
  /** In seconds; the middle one. */
  first_reply: number | null;
  rating: number | null;
  rated: number;
  days: { day: string; started: number }[];
  people: { id: string; replies: number; conversations: number; first_reply: number | null; rating: number | null }[];
  comments: { id: string; rating: number; text: string }[];
};

export type Trigger = "opened" | "started" | "message" | "waiting" | "closed" | "rated";
export type RuleOp = "is" | "is_not" | "contains" | "contains_not" | "known" | "unknown";
export type Rule = { field: string; op: RuleOp; value: string };
export type Step =
  | { type: "reply" | "note"; text: string }
  | { type: "priority"; value: Priority }
  | { type: "tag" | "untag"; value: string }
  /** online, owner, nobody, people (whoever of them is online), or someone's id. */
  | { type: "assign"; to: string; people?: string[] }
  /** Always the last: what comes next is up to the button. */
  | { type: "ask"; text: string; choices: Choice[] }
  /** Goes on unless the team answered, or the customer wrote, by then. */
  | { type: "wait"; minutes: number; until: "team" | "customer" }
  /** assignee, team, admins, or someone's id. */
  | { type: "tell"; who: string; text: string }
  | { type: "close" };
export type Choice = { label: string; steps: Step[] };
export type WorkflowDraft = {
  name: string;
  site_id: string | null;
  trigger: Trigger;
  minutes: number | null;
  conditions: Joined<Rule>;
  steps: Step[];
  once: boolean;
  enabled: boolean;
};
export type Workflow = WorkflowDraft & { id: string; org_id: string; enabled_at: string | null; created_by: string | null; created_at: string };
export type WorkflowRun = { id: number; org_id: string; workflow_id: string; conversation_id: string; ok: boolean; text: string; created_at: string };

// -- What a visitor gets ----------------------------------------------------------

export type Face = { name: string; avatar: string | null; online?: boolean };
export type ArticleLink = Pick<Article, "id" | "title" | "summary" | "topic"> & { source_url?: string | null };
export type OpenArticle = ArticleLink & Pick<Article, "body" | "updated_at" | "source_url">;
export type SiteConfig = { state: "on" } & Pick<
  Site,
  "name" | "domains" | "color" | "side" | "greeting" | "intro" | "reply_time" | "hours" | "away" | "ask_email" | "ask_rating"
> & {
    team: Face[];
    prompts: { id: string; body: string; page: string; seconds: number; sender: Face | null }[];
    articles: ArticleLink[];
  };
/** What the website says about who is signed in there. */
export type Who = { id?: string; email?: string; name?: string; data?: Record<string, unknown>; hash?: string };
export type MyConversation = {
  id: string;
  status: "open" | "closed";
  last_message_at: string;
  last_text: string;
  last_from: Conversation["last_from"];
  rating: number | null;
  author: Face | null;
  unread: number;
};
export type Mine = {
  visitor: { name: string | null; email: string | null; live: string; known: boolean } | null;
  conversations: MyConversation[];
};
export type MyMessage = Pick<SupportMessage, "id" | "seq" | "body" | "files" | "choices" | "created_at"> & {
  kind: "visitor" | "team" | "auto";
  author: Face | null;
};
export type MyMessages = { /** Another one than asked for when it was merged; not there before migration 0057. */ id?: string; status: "open" | "closed"; rating: number | null; seen: number; messages: MyMessage[] };

/** What a workflow says before they write anything. */
export type First = { id: string; messages: { body: string; choices: string[] | null }[] };

/** A task that is about a customer. */
export type SupportTask = {
  id: string;
  title: string;
  type: TaskType;
  priority: TaskPriority;
  due_date: string | null;
  created_at: string;
  completed_at: string | null;
  project_id: string;
  project: string;
  status_id: string | null;
  status: string | null;
  category: StatusCategory;
  can_write: boolean;
  /** Not about them, but about the company they're with. */
  of_company: boolean;
  assignees: string[];
  /** The last conversation it came up in, and with whom. */
  conversation: string | null;
  customer: string | null;
};
export type TaskView = "open" | "mine" | "done" | "all";

// -- What the app's server gets -----------------------------------------------------

export type SupportMail =
  | {
      for: "visitor";
      id: string;
      upto: number;
      to: string;
      site: string;
      site_key: string;
      key: string;
      messages: { author: string | null; body: string }[];
    }
  | {
      for: "team";
      id: string;
      site: string;
      slug: string;
      workspace: string;
      who: string;
      text: string;
      app_url: string | null;
      people: ({ email: string } & EmailChoices)[];
    };

type Table<Row, Insert = Record<string, never>, Update = Record<string, never>> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};
type SiteChanges = Partial<Omit<Site, "id" | "org_id" | "key" | "created_by" | "created_at">>;
type ArticleChanges = Partial<Pick<Article, "site_id" | "title" | "summary" | "topic" | "body" | "source_url" | "published">>;
type PromptChanges = Partial<Pick<Prompt, "body" | "sender_id" | "page" | "seconds" | "enabled">>;
export type SupportTables = {
  support_sites: Table<Site, { org_id: string; name: string; color?: string; domains?: string[] }, SiteChanges>;
  support_secrets: Table<{ site_id: string; secret: string }>;
  support_away: Table<{ org_id: string; user_id: string; since: string }, { org_id: string; user_id: string }>;
  support_choices: Table<{ org_id: string; user_id: string; reassign: boolean }, { org_id: string; user_id: string; reassign: boolean }, { reassign?: boolean }>;
  support_replies: Table<Macro, { org_id: string; title: string; body: string; actions?: MacroAction[] }, { title?: string; body?: string; actions?: MacroAction[] }>;
  support_articles: Table<Article, { id?: string; org_id: string } & ArticleChanges, ArticleChanges>;
  support_prompts: Table<Prompt, { org_id: string; site_id: string; body: string } & PromptChanges, PromptChanges>;
  support_workflows: Table<Workflow, { org_id: string } & WorkflowDraft, Partial<WorkflowDraft>>;
  support_workflow_runs: Table<WorkflowRun>;
  support_visitors: Table<Visitor>;
  support_conversations: Table<Conversation>;
  support_merged: Table<{ id: string; into_id: string; org_id: string; merged_by: string | null; merged_at: string }>;
  support_tasks: Table<{ conversation_id: string; task_id: string; org_id: string; created_by: string | null; created_at: string }>;
  support_reactions: Table<Reaction & { message_id: string; org_id: string; created_at: string }>;
  support_messages: Table<SupportMessage & { org_id: string; mentions: string[] }>;
};

type Seen = { p_who?: Who | null; p_about?: About | null };
export type SupportFunctions = {
  support_site: { Args: { p_site: string }; Returns: SiteConfig | { state: "off" } };
  support_hello: { Args: { p_site: string; p_key: string } & Seen; Returns: Mine };
  support_send: {
    Args: {
      p_site: string;
      p_key: string;
      p_conversation: string;
      p_id: string;
      p_body: string;
      p_files?: SupportFile[];
      p_prompt?: string | null;
    } & Seen;
    Returns: Mine;
  };
  support_first: { Args: { p_site: string; p_key?: string | null } & Seen; Returns: First | null };
  support_read_mine: { Args: { p_key: string; p_conversation: string; p_after?: number }; Returns: MyMessages | null };
  support_seen: { Args: { p_key: string; p_conversation: string; p_seq: number }; Returns: undefined };
  support_i_am: { Args: { p_site: string; p_key: string; p_name?: string | null; p_email?: string | null }; Returns: Mine };
  support_rate: { Args: { p_key: string; p_conversation: string; p_rating: number; p_text?: string | null }; Returns: undefined };
  support_upload: { Args: { p_site: string; p_key: string; p_name: string } & Seen; Returns: string };
  support_file_ok: { Args: { p_key: string; p_path: string }; Returns: boolean };
  support_article: { Args: { p_site: string; p_id: string }; Returns: OpenArticle | null };
  /** Who is online, for the top of the chat. */
  support_faces: { Args: { p_site: string }; Returns: Face[] };
  support_find: { Args: { p_site: string; p_query: string }; Returns: ArticleLink[] };
  support_article_helped: { Args: { p_site: string; p_id: string; p_helped: boolean }; Returns: undefined };

  renew_support_secret: { Args: { p_site: string }; Returns: string };
  reply_support: {
    Args: {
      p_conversation: string;
      p_id: string;
      p_body: string;
      p_note?: boolean;
      p_mentions?: string[];
      p_files?: SupportFile[];
      p_then?: "close" | null;
    };
    Returns: number;
  };
  send_support_macro: {
    Args: { p_conversation: string; p_id: string; p_body: string; p_actions: MacroAction[]; p_note?: boolean; p_mentions?: string[]; p_files?: SupportFile[] };
    Returns: undefined;
  };
  set_support_status: { Args: { p_conversation: string; p_status: Status; p_until?: string | null }; Returns: undefined };
  assign_support: { Args: { p_conversation: string; p_user: string | null }; Returns: undefined };
  prioritize_support: { Args: { p_conversation: string; p_priority: Priority }; Returns: undefined };
  support_tags: { Args: { p_org: string }; Returns: string[] };
  tag_support: { Args: { p_conversation: string; p_tags: string[] }; Returns: undefined };
  read_support: { Args: { p_conversation: string; p_seq: number; p_back?: boolean }; Returns: undefined };
  block_support_visitor: { Args: { p_visitor: string; p_block: boolean }; Returns: undefined };
  link_support_visitor: { Args: { p_visitor: string; p_contact?: string | null; p_unlink?: boolean }; Returns: string | null };
  name_support_visitor: { Args: { p_visitor: string; p_name: string; p_email: string }; Returns: undefined };
  delete_support: { Args: { p_conversation: string; p_whole_visitor?: boolean }; Returns: string[] };
  support_inbox: {
    Args: { p_org: string; p_view: View; p_query?: string | null; p_site?: string | null; p_tag?: string | null; p_before?: string | null; p_priority?: Priority | null };
    Returns: InboxRow[];
  };
  support_counts: { Args: { p_org: string }; Returns: Counts[] };
  support_here: { Args: { p_org: string; p_working?: boolean; p_conversation?: string | null }; Returns: undefined };
  take_support: { Args: { p_conversation: string }; Returns: undefined };
  support_performance: {
    Args: { p_org: string; p_from: string; p_to: string; p_zone?: string; p_site?: string | null; p_hours?: boolean; p_target?: number };
    Returns: Performance[];
  };
  support_report: { Args: { p_org: string; p_from: string; p_to: string; p_zone?: string; p_site?: string | null }; Returns: SupportReport };
  take_support_emails: { Args: Record<string, never>; Returns: SupportMail[] };
  done_support_emails: { Args: { p_sent: { id: string; upto: number }[]; p_failed?: string[] }; Returns: undefined };
  /** Puts other chats of the same visitor into this one. */
  merge_support: { Args: { p_conversation: string; p_others: string[] }; Returns: string };
  link_support_task: { Args: { p_conversation: string; p_task: string }; Returns: undefined };
  unlink_support_task: { Args: { p_conversation: string; p_task: string }; Returns: undefined };
  react_to_support: { Args: { p_message: string; p_emoji: string; p_on: boolean }; Returns: undefined };
  support_mentions: { Args: { p_org: string; p_what?: MentionKind; p_before?: string | null }; Returns: SupportMention[] };
  support_mentions_new: { Args: { p_org: string }; Returns: number };
  /** Returns when they looked before. */
  look_at_support_mentions: { Args: { p_org: string }; Returns: string };
  support_task_list: { Args: { p_org: string; p_conversation?: string | null; p_view?: TaskView }; Returns: SupportTask[] };
  support_of_pushes: { Args: { p_ids: number[] }; Returns: { id: number; conversation_id: string; name: string }[] };
};
