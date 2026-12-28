export type Notify = "all" | "mentions" | "none";

export type ChatChannel = {
  id: string;
  org_id: string;
  kind: "channel" | "dm";
  name: string;
  topic: string;
  is_private: boolean;
  project_id: string | null;
  dm_key: string | null;
  created_by: string | null;
  created_at: string;
  archived_at: string | null;
  last_seq: number;
  last_message_at: string | null;
};

/** A channel or direct message the person is in, with what's new in it. */
export type MyChannel = Pick<
  ChatChannel,
  | "id"
  | "kind"
  | "name"
  | "topic"
  | "is_private"
  | "project_id"
  | "created_by"
  | "archived_at"
  | "last_message_at"
  | "last_seq"
> & {
  last_read: number;
  notify: Notify;
  starred: boolean;
  hidden: boolean;
  /** Everyone in a direct message, oneself included. */
  people: string[] | null;
  /** Up to 100. */
  unread: number;
  mentions: number;
};

export type ChatFile = {
  path: string;
  name: string;
  size: number;
  mime: string;
  /** Of a voice message: how long, and how loud from 0 to 100 along the way. */
  seconds?: number | null;
  peaks?: number[] | null;
  /** Of a picture. */
  width?: number | null;
  height?: number | null;
};
export type NewPoll = { options: string[]; multiple: boolean };
export type Poll = NewPoll & { closed_at: string | null; votes: { user_id: string; option: number }[] };
export type Reaction = { user_id: string; emoji: string };

type MessageRow = {
  id: string;
  seq: number;
  channel_id: string;
  thread_id: string | null;
  author_id: string | null;
  kind: "text" | "system";
  body: string;
  mentions: string[];
  mentions_all: boolean;
  reply_count: number;
  last_reply_at: string | null;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
  /** From here on: missing before migration 0045. */
  pinned_at?: string | null;
  pinned_by?: string | null;
  /** The form that sent it, when no person did (migration 0067). */
  sender?: string | null;
};
export type Message = MessageRow & { files: ChatFile[]; reactions: Reaction[]; poll?: Poll | null };

/** One's own message that goes out later. */
export type Scheduled = {
  id: string;
  channel_id: string;
  thread_id: string | null;
  author_id: string;
  body: string;
  mentions: string[];
  mentions_all: boolean;
  files: ChatFile[];
  poll: NewPoll | null;
  send_at: string;
  created_at: string;
  problem: string | null;
};
export type MyThread = { thread_id: string; channel_id: string; last_reply_at: string; unread: number };

type ReadOnly<T> = { Row: T; Insert: Record<string, never>; Update: Record<string, never> };
export type ChatTables = {
  chat_channels: ReadOnly<ChatChannel>;
  chat_members: ReadOnly<{ channel_id: string; user_id: string; joined_at: string }>;
  chat_messages: ReadOnly<MessageRow>;
  chat_reactions: ReadOnly<Reaction & { message_id: string; created_at: string }>;
  chat_files: ReadOnly<ChatFile & { id: string; message_id: string; channel_id: string }>;
  chat_scheduled: ReadOnly<Scheduled>;
};
export type ChatFunctions = {
  my_chat: { Args: { p_org: string }; Returns: MyChannel[] };
  my_chat_threads: { Args: { p_org: string }; Returns: MyThread[] };
  search_chat: { Args: { p_org: string; p_query: string; p_channel?: string | null }; Returns: MessageRow[] };
  chat_role: { Args: { p_channel: string }; Returns: 0 | 1 | 2 };
  chat_manages: { Args: { p_channel: string }; Returns: boolean };
  create_chat_channel: {
    Args: {
      p_org: string;
      p_name: string;
      p_topic?: string;
      p_private?: boolean;
      p_project?: string | null;
      p_members?: string[];
    };
    Returns: string;
  };
  open_chat_dm: { Args: { p_org: string; p_users: string[] }; Returns: string };
  join_chat_channel: { Args: { p_channel: string }; Returns: undefined };
  add_chat_members: { Args: { p_channel: string; p_users: string[] }; Returns: undefined };
  remove_chat_member: { Args: { p_channel: string; p_user: string }; Returns: undefined };
  update_chat_channel: {
    Args: { p_channel: string; p_name: string; p_topic: string; p_private: boolean };
    Returns: undefined;
  };
  archive_chat_channel: { Args: { p_channel: string; p_archive: boolean }; Returns: undefined };
  set_chat_prefs: {
    Args: { p_channel: string; p_notify?: Notify; p_starred?: boolean; p_hidden?: boolean };
    Returns: undefined;
  };
  send_chat_message: {
    Args: {
      p_channel: string;
      p_id: string;
      p_body: string;
      p_thread?: string | null;
      p_mentions?: string[];
      p_all?: boolean;
      p_files?: ChatFile[];
      p_poll?: NewPoll;
    };
    Returns: number;
  };
  /** Migration 0066, for MCP only. */
  mcp_chat_channels: {
    Args: { p_org: string };
    Returns: { id: string; name: string; topic: string; is_private: boolean; joined: boolean }[];
  };
  mcp_send_chat: {
    Args: { p_org: string; p_id: string; p_body: string; p_channel?: string; p_people?: string[]; p_mentions?: string[]; p_all?: boolean };
    Returns: string;
  };
  pin_chat_message: { Args: { p_message: string; p_on: boolean }; Returns: undefined };
  vote_chat_poll: { Args: { p_message: string; p_options: number[] }; Returns: undefined };
  close_chat_poll: { Args: { p_message: string }; Returns: undefined };
  schedule_chat_message: {
    Args: {
      p_channel: string;
      p_id: string;
      p_body: string;
      p_at: string;
      p_thread?: string | null;
      p_mentions?: string[];
      p_all?: boolean;
      p_files?: ChatFile[];
    };
    Returns: undefined;
  };
  change_scheduled_chat: {
    Args: { p_id: string; p_at?: string; p_body?: string; p_mentions?: string[]; p_all?: boolean };
    Returns: undefined;
  };
  cancel_scheduled_chat: { Args: { p_id: string }; Returns: string[] };
  send_scheduled_chat_now: { Args: { p_id: string }; Returns: undefined };
  edit_chat_message: { Args: { p_message: string; p_body: string }; Returns: undefined };
  delete_chat_message: { Args: { p_message: string }; Returns: string[] };
  react_to_chat_message: { Args: { p_message: string; p_emoji: string; p_on: boolean }; Returns: undefined };
  read_chat: {
    Args: { p_channel: string; p_seq: number; p_thread?: string | null; p_back?: boolean };
    Returns: undefined;
  };
};
