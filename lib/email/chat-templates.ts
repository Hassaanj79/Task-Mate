// The email about chat messages that stayed unread. Plain values in, HTML out;
// lib/push/deliver.ts decides who gets it.
import { APP_NAME } from "../brand.ts";
import { clip, footer, footerText, line, type Email } from "./task-templates.ts";
import { COLOR, escapeHtml, layout } from "./templates.ts";

export type Missed = {
  author: string;
  mention: boolean;
  /** null for a direct message. */
  channel: string | null;
  body: string;
  url: string;
};

const ROWS = 10;
const where = (m: Missed) =>
  m.channel === null ? (m.mention ? "mentioned you in a direct message" : "wrote to you") : `mentioned you in #${line(m.channel, 60)}`;

export function missedEmail({
  messages,
  workspace,
  chatUrl,
  settingsUrl,
}: {
  messages: Missed[];
  workspace: string;
  chatUrl: string;
  settingsUrl: string;
}): Email {
  const [first] = messages;
  const same = messages.every((m) => m.author === first.author && where(m) === where(first));
  const heading = same
    ? `${line(first.author, 60)} ${where(first)}`
    : `${messages.length} messages are waiting for you`;
  const shown = messages.slice(0, ROWS);
  const more = messages.length - shown.length;
  const url = messages.length === 1 || same ? first.url : chatUrl;
  const why = "You're getting this because you haven't read it in the app yet.";
  return {
    subject: same && messages.length > 1 ? `${heading} (${messages.length} messages)` : heading,
    html: layout({
      preview: escapeHtml(line(first.body, 120)),
      heading: escapeHtml(heading),
      body: [],
      details:
        shown
          .map(
            (m) => `
              <p style="margin:0;padding:14px 0;border-top:1px solid ${COLOR.line};font-size:15px;line-height:1.6;color:${COLOR.ink};word-break:break-word;">${
                same ? "" : `<a href="${escapeHtml(m.url)}" style="font-size:14px;font-weight:600;color:${COLOR.ink};text-decoration:none;">${escapeHtml(line(m.author, 60))}</a> <span style="font-size:14px;color:${COLOR.muted};">${escapeHtml(where(m))}</span><br>`
              }${escapeHtml(clip(m.body, 600)).replace(/\n/g, "<br>")}</p>`,
          )
          .join("") + (more > 0 ? `<p style="margin:0 0 16px;font-size:14px;color:${COLOR.muted};">and ${more} more</p>` : ""),
      button: { label: messages.length === 1 ? "Reply" : "Open the chat", url: escapeHtml(url) },
      note: `${why} It was written in ${escapeHtml(line(workspace, 60))}.`,
      footer: footer(settingsUrl),
    }),
    text: [
      heading,
      ...shown.map((m) => [...(same ? [] : [`${line(m.author, 60)} ${where(m)}:`]), clip(m.body, 600), m.url].join("\n")),
      ...(more > 0 ? [`and ${more} more: ${chatUrl}`] : []),
      `${why} ${footerText(settingsUrl)}`,
      APP_NAME,
    ].join("\n\n"),
  };
}
