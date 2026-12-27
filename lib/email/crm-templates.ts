// Emails about CRM records. Plain values in, HTML out; lib/email/crm-emails.ts
// decides who gets which one.
import { APP_NAME } from "../brand.ts";
import {
  changeHtml, changeText, clip, footer, footerText, line, quote, table, type Change, type Email,
} from "./task-templates.ts";
import { COLOR, escapeHtml, layout } from "./templates.ts";

export type CrmNews = {
  /** What the actor did: "made you the owner of a deal". */
  what: string;
  /** The record's name. */
  title: string;
  url: string;
  note?: string | null;
  changes?: Change[];
  details?: [label: string, value: string][];
  /** Why the reader gets it: "you look after it". */
  why: string;
};

type Common = { actor: string; workspace: string; settingsUrl: string };

export function crmEmail({ news, ...input }: Common & { news: CrmNews }): Email {
  const actor = line(input.actor, 60);
  const heading = `${actor} ${line(news.what)}`;
  const note = clip(news.note ?? "", 1000);
  const changes = news.changes ?? [];
  const details: [string, string][] = [...(news.details ?? []), ["Workspace", input.workspace]];
  const why = `You're getting this because ${news.why}.`;
  return {
    subject: `${heading}: ${line(news.title)}`,
    html: layout({
      preview: escapeHtml(note ? line(note, 120) : changes.map(changeText).join(" · ") || line(news.title)),
      heading: escapeHtml(heading),
      body: [
        `<a href="${escapeHtml(news.url)}" style="font-size:18px;font-weight:600;color:${COLOR.ink};text-decoration:none;">${escapeHtml(news.title)}</a>`,
      ],
      details:
        (note ? quote(note) : "") +
        table([
          ...changes.map((c): [string, string] => [c.label, changeHtml(c)]),
          ...details.map(([label, value]): [string, string] => [label, escapeHtml(value)]),
        ]),
      button: { label: "Open in the CRM", url: escapeHtml(news.url) },
      note: why,
      footer: footer(input.settingsUrl),
    }),
    text: [
      heading,
      news.title,
      ...(note ? [note] : []),
      [...changes.map(changeText), ...details.map(([label, value]) => `${label}: ${value}`)].join("\n"),
      `Open it: ${news.url}`,
      `${why} ${footerText(input.settingsUrl)}`,
      APP_NAME,
    ].join("\n\n"),
  };
}

const ROWS = 25;

/** One email for a change made to many records at once. */
export function crmDigestEmail({
  news,
  homeUrl,
  ...input
}: Common & { news: CrmNews[]; homeUrl: string }): Email {
  const actor = line(input.actor, 60);
  const shown = news.slice(0, ROWS);
  const more = news.length - shown.length;
  const heading = `${actor} changed ${news.length} CRM records`;
  const why = "You're getting this because these records concern you.";
  return {
    subject: `${heading} in ${line(input.workspace, 60)}`,
    html: layout({
      preview: escapeHtml(shown.slice(0, 3).map((n) => line(n.title, 40)).join(", ")),
      heading: escapeHtml(heading),
      body: [],
      details:
        shown
          .map(
            (n) => `
              <p style="margin:0;padding:12px 0;border-top:1px solid ${COLOR.line};font-size:14px;line-height:1.6;color:${COLOR.ink};"><a href="${escapeHtml(n.url)}" style="font-size:15px;font-weight:600;color:${COLOR.ink};">${escapeHtml(line(n.title))}</a><br><span style="color:${COLOR.muted};">${escapeHtml(line(n.what))}</span>${(n.changes ?? [])
                .map((c) => `<br><span style="color:${COLOR.muted};">${escapeHtml(c.label)}:</span> ${changeHtml(c)}`)
                .join("")}</p>`,
          )
          .join("") +
        (more > 0
          ? `<p style="margin:0 0 16px;font-size:14px;color:${COLOR.muted};">and ${more} more</p>`
          : ""),
      button: { label: "Open the CRM", url: escapeHtml(homeUrl) },
      note: why,
      footer: footer(input.settingsUrl),
    }),
    text: [
      heading,
      ...shown.map((n) => [n.title, n.what, ...(n.changes ?? []).map(changeText), n.url].join("\n")),
      ...(more > 0 ? [`and ${more} more: ${homeUrl}`] : []),
      `${why} ${footerText(input.settingsUrl)}`,
      APP_NAME,
    ].join("\n\n"),
  };
}
