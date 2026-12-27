// Emails about tasks. Plain values in, HTML out; lib/email/task-emails.ts
// decides who gets which one.
import { APP_NAME } from "../brand.ts";
import { COLOR, escapeHtml, layout } from "./templates.ts";

export type Email = { subject: string; html: string; text: string };
export type Change = { label: string; from?: string; to: string };
export type Reason = "assignee" | "creator" | "follower" | "mentioned";

type Common = {
  actor: string;
  workspace: string;
  reason: Reason;
  /** Where the reader chooses their emails. */
  settingsUrl: string;
};

const REASON: Record<Reason, string> = {
  assignee: "you're assigned to it",
  creator: "you created it",
  follower: "you follow it",
  mentioned: "you were mentioned",
};

// Titles and names are typed by users: no line breaks in a subject.
export const line = (s: string, max = 90) => {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};
export const clip = (s: string, max: number) =>
  s.length > max ? `${s.slice(0, max).trimEnd()}…` : s;

export const changeText = (c: Change) =>
  `${c.label}: ${c.from === undefined ? "" : `${line(c.from)} → `}${line(c.to)}`;
export const changeHtml = (c: Change) =>
  (c.from === undefined
    ? ""
    : `<span style="color:${COLOR.muted};text-decoration:line-through;">${escapeHtml(line(c.from))}</span> &rarr; `) +
  `<strong>${escapeHtml(line(c.to))}</strong>`;

export function table(rows: [string, string][]): string {
  return `
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;font-size:14px;line-height:1.5;color:${COLOR.ink};">
                ${rows
                  .map(
                    ([label, html]) => `<tr>
                  <td width="110" valign="top" style="padding:8px 12px 8px 0;border-top:1px solid ${COLOR.line};color:${COLOR.muted};">${escapeHtml(label)}</td>
                  <td valign="top" style="padding:8px 0;border-top:1px solid ${COLOR.line};word-break:break-word;">${html}</td>
                </tr>`,
                  )
                  .join("\n                ")}
              </table>`;
}

export const quote = (s: string) =>
  `
              <p style="margin:0 0 20px;padding:14px 16px;background-color:${COLOR.canvas};border-left:3px solid ${COLOR.accent};font-size:15px;line-height:1.6;color:${COLOR.ink};white-space:pre-line;">${escapeHtml(s)}</p>`;

export const footer = (settingsUrl: string) =>
  `This is an automated message. <a href="${escapeHtml(settingsUrl)}" style="color:${COLOR.muted};">Choose which emails you get, and when</a>`;
export const footerText = (settingsUrl: string) => `Choose which emails you get, and when: ${settingsUrl}`;

export type TaskDetails = {
  title: string;
  url: string;
  project: string;
  status: string;
  priority: string;
  assignees: string;
  start: string | null;
  due: string | null;
  labels: string;
  createdBy: string;
};

export function taskEmail(
  input: Common & {
    task: TaskDetails;
    event:
      | { kind: "created"; description: string; repeat?: boolean }
      | { kind: "updated"; changes: Change[] }
      | { kind: "mention" | "comment"; comment: string };
    /** The reader was just assigned. */
    assignedYou: boolean;
  },
): Email {
  const { task, event, assignedYou } = input;
  const actor = line(input.actor, 60);
  const title = line(task.title);
  const status =
    event.kind === "updated" ? event.changes.find((c) => c.label === "Status") : undefined;

  let heading: string;
  let subject: string;
  if (event.kind === "mention") {
    heading = `${actor} mentioned you`;
    subject = `${actor} mentioned you: ${title}`;
  } else if (event.kind === "comment") {
    heading = `${actor} commented on a task`;
    subject = `${actor} commented: ${title}`;
  } else if (event.kind === "created" && event.repeat) {
    heading = "A repeating task is up again";
    subject = `Up again: ${title}`;
  } else if (assignedYou) {
    heading = `${actor} assigned you a task`;
    subject = `${actor} assigned you: ${title}`;
  } else if (event.kind === "created") {
    heading = `${actor} created a task`;
    subject = `New task: ${title}`;
  } else if (status) {
    heading = `${actor} moved a task to ${line(status.to, 40)}`;
    subject = `${line(status.to, 40)}: ${title}`;
  } else {
    heading = `${actor} updated a task`;
    subject = `Updated: ${title}`;
  }

  const details: [string, string][] = [
    ["Project", `${task.project} · ${input.workspace}`],
    ["Status", task.status],
    ["Priority", task.priority],
    ["Assignees", task.assignees || "Unassigned"],
    ...(task.start ? [["Start date", task.start] as [string, string]] : []),
    ["Due date", task.due ?? "Not set"],
    ...(task.labels ? [["Type", task.labels] as [string, string]] : []),
    ["Created by", task.createdBy],
  ];
  // What changed is shown on its own, so it isn't repeated in the details.
  const changes = event.kind === "updated" ? event.changes : [];
  const rest = details.filter(([label]) => !changes.some((c) => c.label === label));
  const note =
    event.kind === "created" ? clip(event.description, 600)
    : "comment" in event ? clip(event.comment, 1000)
    : "";
  const why = `You're getting this because ${REASON[input.reason]}.`;

  return {
    subject,
    html: layout({
      preview: escapeHtml(
        note ? line(note, 120) : changes.length ? changes.map(changeText).join(" · ") : title,
      ),
      heading: escapeHtml(heading),
      body: [
        `<a href="${escapeHtml(task.url)}" style="font-size:18px;font-weight:600;color:${COLOR.ink};text-decoration:none;">${escapeHtml(task.title)}</a>`,
      ],
      details:
        (note ? quote(note) : "") +
        (changes.length ? table(changes.map((c) => [c.label, changeHtml(c)])) : "") +
        table(rest.map(([label, value]) => [label, escapeHtml(value)])),
      button: {
        label: "comment" in event ? "View comment" : "Open task",
        url: escapeHtml(task.url),
      },
      note: why,
      footer: footer(input.settingsUrl),
    }),
    text: [
      heading,
      task.title,
      ...(note ? [note] : []),
      ...(changes.length ? [changes.map(changeText).join("\n")] : []),
      rest.map(([label, value]) => `${label}: ${value}`).join("\n"),
      `Open the task: ${task.url}`,
      `${why} ${footerText(input.settingsUrl)}`,
      APP_NAME,
    ].join("\n\n"),
  };
}

const DIGEST_ROWS = 25;

/** One email for a change made to many tasks at once. */
export function taskDigestEmail(
  input: Omit<Common, "reason"> & {
    items: { title: string; url: string; changes: Change[] }[];
    homeUrl: string;
  },
): Email {
  const actor = line(input.actor, 60);
  const count = input.items.length;
  const shown = input.items.slice(0, DIGEST_ROWS);
  const more = count - shown.length;
  const heading = `${actor} updated ${count} tasks`;
  const why = "You're getting this because you created, follow or are assigned to these tasks.";
  return {
    subject: `${heading} in ${line(input.workspace, 60)}`,
    html: layout({
      preview: escapeHtml(shown.slice(0, 3).map((i) => line(i.title, 40)).join(", ")),
      heading: escapeHtml(heading),
      body: [],
      details:
        shown
          .map(
            (i) => `
              <p style="margin:0;padding:12px 0;border-top:1px solid ${COLOR.line};font-size:14px;line-height:1.6;color:${COLOR.ink};"><a href="${escapeHtml(i.url)}" style="font-size:15px;font-weight:600;color:${COLOR.ink};">${escapeHtml(line(i.title))}</a><br>${i.changes
                .map((c) => `<span style="color:${COLOR.muted};">${escapeHtml(c.label)}:</span> ${changeHtml(c)}`)
                .join("<br>")}</p>`,
          )
          .join("") +
        (more > 0
          ? `<p style="margin:0 0 16px;font-size:14px;color:${COLOR.muted};">and ${more} more</p>`
          : ""),
      button: { label: "Open workspace", url: escapeHtml(input.homeUrl) },
      note: why,
      footer: footer(input.settingsUrl),
    }),
    text: [
      heading,
      ...shown.map((i) => [i.title, ...i.changes.map(changeText), i.url].join("\n")),
      ...(more > 0 ? [`and ${more} more: ${input.homeUrl}`] : []),
      `${why} ${footerText(input.settingsUrl)}`,
      APP_NAME,
    ].join("\n\n"),
  };
}
