import { notificationTarget, type ChatNote } from "@/lib/links";

// What a notification says outside the app: on a phone, on the desktop, in a
// message at the edge of the screen. Kinds are those people can turn off.

export type PushKind = "assigned" | "mentions" | "messages" | "updates";

export const kindOf = (type: string): PushKind =>
  type === "assigned" ? "assigned" : type === "mention" ? "mentions" : "updates";

export type News = { title: string; body: string; url: string; tag: string };

type About = Omit<Parameters<typeof notificationTarget>[1], "type">;

/** Something from the bell. `actor` is null for what a workflow did. */
export function newsOf(slug: string, n: { id: string; type: string; actor: string | null; body: string | null; about: About }): News {
  const { title: subject, href } = notificationTarget(slug, { ...n.about, type: n.type });
  const said = (n.body ?? "").trim();
  if (n.type === "mention")
    return { title: `${n.actor ?? "Someone"} mentioned you`, body: [subject, said].filter(Boolean).join(": "), url: href, tag: n.id };
  const what = said.replace(/[\s:]+$/, "") || "Something changed";
  return { title: n.actor ? `${n.actor} ${what}` : what, body: subject, url: href, tag: n.id };
}

/** A chat message. */
export function chatNews(slug: string, m: { actor: string; why: string; body: string; chat: ChatNote }): News {
  const { id, thread_id, channel } = m.chat;
  const where = channel.kind === "dm" ? "" : ` in #${channel.name}`;
  return {
    title: m.why === "mention" && channel.kind !== "dm" ? `${m.actor} mentioned you${where}` : `${m.actor}${where}`,
    body: m.body,
    url: `/${slug}/chat/${channel.id}?${thread_id ? `thread=${thread_id}&` : ""}m=${id}`,
    tag: id,
  };
}
