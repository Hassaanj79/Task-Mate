import type { Who } from "@/lib/rbac";
import { createClient } from "@/lib/supabase/client";
import type { Profile } from "@/lib/database.types";
import type { ChatChannel, ChatFile, ChatFunctions, Message, MyChannel, MyThread, Scheduled } from "@/lib/chat/types";

// Chat is read and changed straight from the browser: the database's rules and
// functions (migration 0044) decide who may.

export const chatKeys = {
  mine: (orgId: string) => ["chat", "mine", orgId] as const,
  threads: (orgId: string) => ["chat", "threads", orgId] as const,
  people: (orgId: string) => ["chat", "people", orgId] as const,
  browse: (orgId: string) => ["chat", "browse", orgId] as const,
  channel: (id: string) => ["chat", "channel", id] as const,
  members: (id: string) => ["chat", "members", id] as const,
  scheduled: (orgId: string) => ["chat", "scheduled", orgId] as const,
  pins: (channelId: string) => ["chat", "pins", channelId] as const,
  messages: (channelId: string, threadId: string | null) => ["chat", "messages", channelId, threadId] as const,
};

/** What went wrong, in words. P0001 and 42501 come from our functions, written for people. */
export function words(error: { code?: string; message: string }): string {
  if (error.code === "P0001" || (error.code === "42501" && !/row-level|permission denied/.test(error.message)))
    return error.message;
  return "That didn't work. Check your connection and try again.";
}
/** Trying again can help; it can't when the database said no. */
export const isRefusal = (error: { code?: string }) => /^(P0001|42501|2[23]\w{3})$/.test(error.code ?? "");

/** Calls one of chat's functions. */
export async function callChat<K extends keyof ChatFunctions>(
  fn: K,
  args: ChatFunctions[K]["Args"],
): Promise<{ data: ChatFunctions[K]["Returns"]; error: null } | { data: null; error: string; refused: boolean }> {
  const { data, error } = await createClient().rpc(fn, args as never);
  if (error) return { data: null, error: words(error), refused: isRefusal(error) };
  return { data: data as ChatFunctions[K]["Returns"], error: null };
}

/** null before migration 0044. */
export async function fetchMyChat(orgId: string): Promise<MyChannel[] | null> {
  const { data, error } = await createClient().rpc("my_chat", { p_org: orgId });
  if (error?.code === "PGRST202" || error?.code === "42883") return null;
  if (error) throw error;
  return data as MyChannel[];
}

export async function fetchThreads(orgId: string): Promise<MyThread[]> {
  const { data, error } = await createClient().rpc("my_chat_threads", { p_org: orgId });
  if (error) throw error;
  return data as MyThread[];
}

export type Person = Profile & Who;
export async function fetchChatPeople(orgId: string): Promise<Person[]> {
  const { data, error } = await createClient()
    .from("organization_members")
    .select("*, profiles(*)")
    .eq("org_id", orgId);
  if (error) throw error;
  return (data as unknown as (Who & { profiles: Profile | null })[]).flatMap((r) =>
    r.profiles ? [{ ...r.profiles, role: r.role, access: r.access }] : [],
  );
}

/** The channels the person can find, archived ones too. */
export async function fetchChannels(orgId: string): Promise<ChatChannel[]> {
  const { data, error } = await createClient()
    .from("chat_channels")
    .select("*")
    .eq("org_id", orgId)
    .eq("kind", "channel")
    .order("name")
    .limit(1000);
  if (error) throw error;
  return data;
}

export async function fetchChannel(id: string): Promise<ChatChannel | null> {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return null;
  const { data, error } = await createClient().from("chat_channels").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return data;
}

export async function fetchChannelMembers(id: string): Promise<string[]> {
  const { data, error } = await createClient().from("chat_members").select("user_id").eq("channel_id", id);
  if (error) throw error;
  return data.map((m) => m.user_id);
}

const REACTIONS = "reactions:chat_reactions(user_id, emoji, created_at)";
const MESSAGE = `*, files:chat_files(path, name, size, mime, seconds, peaks, width, height), poll:chat_polls(options, multiple, closed_at, votes:chat_poll_votes(user_id, option)), ${REACTIONS}`;
const BEFORE_0045 = `*, files:chat_files(path, name, size, mime), ${REACTIONS}`;
let columns = MESSAGE;

/** Reads messages, also from a database without migration 0045. */
async function read(
  query: (columns: string) => PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>,
): Promise<Message[]> {
  let { data, error } = await query(columns);
  if (columns === MESSAGE && (error?.code === "PGRST200" || error?.code === "42703")) {
    columns = BEFORE_0045;
    ({ data, error } = await query(columns));
  }
  if (error) throw error;
  return (data as (Message & { reactions: { created_at: string }[] })[]).map((m) => ({
    ...m,
    reactions: [...m.reactions].sort((a, b) => a.created_at.localeCompare(b.created_at)),
  }));
}

type Range = { before?: number; after?: number; limit: number };
/** Messages of a channel (without replies) or of a thread, oldest first. */
export async function fetchMessages(channelId: string, threadId: string | null, r: Range): Promise<Message[]> {
  const forward = r.after !== undefined && r.before === undefined;
  const rows = await read((columns) => {
    let q = createClient().from("chat_messages").select(columns).eq("channel_id", channelId);
    q = threadId ? q.or(`id.eq.${threadId},thread_id.eq.${threadId}`) : q.is("thread_id", null);
    if (r.before !== undefined) q = q.lt("seq", r.before);
    if (r.after !== undefined) q = q.gt("seq", r.after);
    return q.order("seq", { ascending: forward }).limit(r.limit);
  });
  return forward ? rows : rows.reverse();
}

export async function fetchMessagesById(ids: string[]): Promise<Message[]> {
  if (ids.length === 0) return [];
  return read((columns) => createClient().from("chat_messages").select(columns).in("id", ids));
}
/** Newest pin first. */
export const fetchPins = (channelId: string): Promise<Message[]> =>
  read((columns) =>
    createClient()
      .from("chat_messages")
      .select(columns)
      .eq("channel_id", channelId)
      .not("pinned_at", "is", null)
      .order("pinned_at", { ascending: false }),
  );
export const fetchMessage = async (id: string): Promise<Message | null> => (await fetchMessagesById([id]))[0] ?? null;

/** One's own messages for later, the next one first. null before migration 0045. */
export async function fetchScheduled(orgId: string): Promise<Scheduled[] | null> {
  const { data, error } = await createClient()
    .from("chat_scheduled")
    .select("*, channel:chat_channels(org_id)")
    .order("send_at");
  if (error?.code === "PGRST205" || error?.code === "42P01") return null;
  if (error) throw error;
  // A channel someone was taken out of can't be read; what was meant for it still shows.
  return (data as unknown as (Scheduled & { channel: { org_id: string } | null })[]).filter(
    (s) => !s.channel || s.channel.org_id === orgId,
  );
}

// -- Files --------------------------------------------------------------------

const BUCKET = "chat-files";
export const MAX_FILE = 25 * 1024 * 1024;
export const MAX_FILES = 10;

export const isPicture = (mime: string) => /^image\/(png|jpe?g|gif|webp|avif)$/.test(mime);

async function sizeOf(file: File) {
  if (!isPicture(file.type)) return null;
  const picture = await createImageBitmap(file).catch(() => null);
  if (!picture) return null;
  const { width, height } = picture;
  picture.close();
  return { width, height };
}

export async function uploadChatFile(
  orgId: string,
  channelId: string,
  userId: string,
  file: File,
  voice?: Pick<ChatFile, "seconds" | "peaks">,
): Promise<ChatFile> {
  // Storage takes only plain names; the real one is kept with the message.
  const plain = file.name.normalize("NFKD").replace(/[^\w.-]+/g, "_").slice(-80) || "file";
  const path = `${orgId}/${channelId}/${userId}/${crypto.randomUUID()}/${plain}`;
  const [size, { error }] = await Promise.all([
    sizeOf(file),
    createClient()
      .storage.from(BUCKET)
      .upload(path, file, { contentType: file.type || "application/octet-stream" }),
  ]);
  if (error) throw error;
  return { path, name: file.name.slice(0, 255) || "file", size: file.size, mime: file.type.slice(0, 150), ...size, ...voice };
}
export const removeChatFiles = (paths: string[]) =>
  paths.length ? createClient().storage.from(BUCKET).remove(paths) : null;

/** An address that works for an hour. `download` saves the file under its own name. */
export async function chatFileUrl(path: string, download?: string): Promise<string | null> {
  const { data } = await createClient()
    .storage.from(BUCKET)
    .createSignedUrl(path, 3600, download ? { download } : undefined);
  return data?.signedUrl ?? null;
}
