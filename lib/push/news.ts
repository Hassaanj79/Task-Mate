import { notificationTarget, type ChatNote } from "@/lib/links";

// What a notification says outside the app: on a phone, on the desktop, in a
// message at the edge of the screen. Kinds are those people can turn off.

export type PushKind = "assigned" | "mentions" | "messages" | "reactions" | "updates";

export const kindOf = (type: string): PushKind =>
  type === "assigned" ? "assigned" : type === "mention" ? "mentions" : type === "support" ? "messages" : type === "reaction" ? "reactions" : "updates";

export type News = { title: string; body: string; url: string; tag: string };

/** A visitor's message: the first line is who, the rest what they wrote. */
export function visitorNote(body: string | null) {
  const [who, ...text] = (body ?? "").split("\n");
  return { who: who || "A visitor", text: text.join(" ") };
}

type About = Omit<Parameters<typeof notificationTarget>[1], "type">;

/** Something from the bell. `actor` is null for what a workflow did. */
export function newsOf(slug: string, n: { id: string; type: string; actor: string | null; body: string | null; about: About }): News {
  const { title: subject, href } = notificationTarget(slug, { ...n.about, type: n.type });
  const said = (n.body ?? "").trim();
  if (n.type === "support") {
    const { who, text } = visitorNote(n.body);
    return { title: who, body: text, url: href, tag: `support-${n.about.support?.id ?? n.id}` };
  }
  if (n.type === "mention")
    return { title: `${n.actor ?? "Someone"} mentioned you`, body: [subject, said].filter(Boolean).join(": "), url: href, tag: n.id };
  if (n.type === "reaction") return { title: `${n.actor ?? "Someone"} ${said} ${subject}`, body: "", url: href, tag: `reaction-${n.id}` };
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
