import type { ChatNote, SupportNote } from "@/lib/links";
import type { EmailChoices } from "@/lib/email/hours";

type Named = { id: string; name: string };

/** Migration 0045: what the app's server takes out to send. */
export type PushItem = {
  id: number;
  user_id: string;
  slug: string;
  workspace: string;
  /** Of the notification, or "chat". */
  type: string;
  why: string;
  actor: string | null;
  body: string | null;
  about: {
    task?: { id: string; title: string; project_id: string };
    deal?: Named;
    contact?: Named;
    company?: Named;
    doc?: { id: string; title: string };
    form?: { id: string; title: string; project_id: string };
    chat?: Omit<ChatNote, "thread_id"> & { thread_id?: string };
    chat_message_id?: string;
    support?: SupportNote;
  };
  devices: { id: string; endpoint: string; p256dh: string; auth: string }[];
};

export type MissedMessage = Required<EmailChoices> & {
  id: number;
  user_id: string;
  org_id: string;
  slug: string;
  workspace: string;
  app_url: string | null;
  email: string | null;
  why: "mention" | "dm";
  author: string;
  body: string;
  channel_id: string;
  channel: string;
  kind: "channel" | "dm";
  thread_id: string | null;
  message_id: string;
  created_at: string;
};

export type PushFunctions = {
  save_push_subscription: {
    Args: { p_endpoint: string; p_p256dh: string; p_auth: string; p_agent: string };
    Returns: undefined;
  };
  remove_push_subscription: { Args: { p_endpoint: string }; Returns: undefined };
  take_push_outbox: { Args: { p_app_url: string | null }; Returns: PushItem[] };
  done_push_outbox: { Args: { p_ids: number[]; p_gone: string[] }; Returns: undefined };
  take_chat_emails: { Args: Record<string, never>; Returns: MissedMessage[] };
  done_chat_emails: { Args: { p_ids: number[] }; Returns: undefined };
  hold_chat_emails: { Args: { p_ids: number[]; p_until: string }; Returns: undefined };
};
