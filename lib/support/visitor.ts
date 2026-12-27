import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import type { About, SupportFile, SupportFunctions } from "@/lib/support/types";

// What the chat on a website calls. Visitors have no account; their key says
// who they are, and the functions of migration 0046 check it.

let made: SupabaseClient<Database> | null = null;
/** Never with the session of someone from the team who has the app open too. */
export const visitorClient = () =>
  (made ??= createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "site-chat" },
  }));

export class Refused extends Error {
  /** Someone else is signed in on the website than this key belongs to. */
  constructor(message: string, readonly other = false) {
    super(message);
  }
}

export async function call<K extends keyof SupportFunctions>(fn: K, args: SupportFunctions[K]["Args"]): Promise<SupportFunctions[K]["Returns"]> {
  const { data, error } = await visitorClient().rpc(fn, args as never);
  if (error?.code === "P0001") throw new Refused(error.message, error.hint === "other");
  if (error) throw new Error("That didn't work. Check your connection and try again.");
  return data as SupportFunctions[K]["Returns"];
}

export function newKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function browserName(agent: string) {
  const name = /Edg\//.test(agent) ? "Edge"
    : /OPR\//.test(agent) ? "Opera"
    : /SamsungBrowser/.test(agent) ? "Samsung Internet"
    : /Firefox|FxiOS/.test(agent) ? "Firefox"
    : /Chrome|CriOS/.test(agent) ? "Chrome"
    : /Safari/.test(agent) ? "Safari"
    : "Browser";
  const system = /iPhone/.test(agent) ? "iPhone"
    : /iPad/.test(agent) ? "iPad"
    : /Android/.test(agent) ? "Android"
    : /Windows/.test(agent) ? "Windows"
    : /Mac OS X/.test(agent) ? "Mac"
    : /Linux/.test(agent) ? "Linux"
    : null;
  return system ? `${name} on ${system}` : name;
}

export const MAX_FILE = 10 * 1024 * 1024;
export const ACCEPT =
  "image/png,image/jpeg,image/gif,image/webp,image/heic,application/pdf,text/plain,text/csv,application/zip,video/mp4,video/quicktime,video/webm,audio/mpeg,audio/mp4,.doc,.docx,.xls,.xlsx";

export async function sizeOf(file: File) {
  if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) return null;
  const picture = await createImageBitmap(file).catch(() => null);
  if (!picture) return null;
  const { width, height } = picture;
  picture.close();
  return { width, height };
}

export async function uploadAsVisitor(site: string, key: string, file: File, about: About): Promise<SupportFile> {
  if (file.size > MAX_FILE) throw new Refused(`${file.name} is larger than 10 MB.`);
  if (file.type && !ACCEPT.includes(file.type) && !/\.(docx?|xlsx?)$/i.test(file.name)) throw new Refused("That kind of file can't be sent here.");
  const [path, size] = await Promise.all([call("support_upload", { p_site: site, p_key: key, p_name: file.name, p_about: about }), sizeOf(file)]);
  const { error } = await visitorClient().storage.from("support-files").upload(path, file, { contentType: file.type || "application/octet-stream" });
  if (error) throw new Refused(/mime/i.test(error.message) ? "That kind of file can't be sent here." : `${file.name} couldn't be uploaded.`);
  return { path, name: file.name.slice(0, 255), size: file.size, mime: file.type, ...size };
}

/** An address for one's own file, good for an hour. */
export async function visitorFileUrl(key: string, path: string, name?: string): Promise<string | null> {
  const res = await fetch("/api/messenger/file", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, path, name }) });
  return res.ok ? ((await res.json()) as { url: string }).url : null;
}
