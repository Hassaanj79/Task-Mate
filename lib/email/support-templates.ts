// Emails of the chat on a website. Plain values in, HTML out;
// lib/support/deliver.ts decides who gets them.
import { APP_NAME } from "../brand.ts";
import { clip, footer, footerText, line, quote, type Email } from "./task-templates.ts";
import { COLOR, escapeHtml, layout } from "./templates.ts";

/** To a visitor who left before the answer came. */
export function answerEmail({ site, url, messages }: { site: string; url: string; messages: { author: string | null; body: string }[] }): Email {
  const name = line(messages.at(-1)?.author ?? site, 60);
  const from = name === site ? site : `${name} from ${line(site, 60)}`;
  const note = "Answer in the chat. The button opens it for you, so don't pass this email on.";
  return {
    subject: `${from} answered you`,
    html: layout({
      preview: escapeHtml(line(messages[0]?.body ?? "", 120)),
      heading: escapeHtml(`${from} answered you`),
      body: [],
      details: messages
        .map(
          (m) => `
              <p style="margin:0;padding:14px 0;border-top:1px solid ${COLOR.line};font-size:15px;line-height:1.6;color:${COLOR.ink};word-break:break-word;">${escapeHtml(clip(m.body, 4000)).replace(/\n/g, "<br>")}</p>`,
        )
        .join(""),
      button: { label: "Answer", url: escapeHtml(url) },
      note,
      footer: `You wrote to ${escapeHtml(line(site, 60))} and left this address.`,
    }),
    text: [`${from} answered you`, ...messages.map((m) => clip(m.body, 4000)), `${note}\n${url}`, `You wrote to ${line(site, 60)} and left this address.`].join("\n\n"),
  };
}

/** To the team: someone has waited a while. */
export function waitingEmail({ who, text, site, workspace, url, settingsUrl }: { who: string; text: string; site: string; workspace: string; url: string; settingsUrl: string }): Email {
  const heading = `${line(who, 60)} is waiting for an answer`;
  const note = `They wrote on ${line(site, 60)}, and nobody in ${line(workspace, 60)} has answered yet.`;
  return {
    subject: `${heading} on ${line(site, 60)}`,
    html: layout({
      preview: escapeHtml(line(text, 120)),
      heading: escapeHtml(heading),
      body: [],
      details: quote(clip(text, 600)),
      button: { label: "Answer", url: escapeHtml(url) },
      note: escapeHtml(note),
      footer: footer(settingsUrl),
    }),
    text: [heading, clip(text, 600), url, `${note} ${footerText(settingsUrl)}`, APP_NAME].join("\n\n"),
  };
}
