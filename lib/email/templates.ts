// Every email the product sends, in one place. The Supabase ones are written
// to supabase/templates/ by `npm run emails`, to paste into the dashboard.
// Imports use .ts extensions so that script can run this file directly.
import { APP_NAME, BRAND } from "../brand.ts";

export const COLOR = {
  canvas: "#FAFAF8",
  card: "#FFFFFF",
  ink: "#141414",
  muted: "#6B6B6B",
  line: "#E8E6E1",
  accent: "#DE4E34",
};
const FONT =
  "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
// Email apps can't show local files, so this must stay publicly reachable.
const LOGO_URL = "https://getrepair.co/logo.png";

export function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
}

type Content = {
  /** Shown next to the subject in the inbox. */
  preview: string;
  heading: string;
  /** Paragraphs, already HTML-safe. */
  body: string[];
  button?: { label: string; url: string };
  /** One-time code, shown large. */
  code?: string;
  /** Small print under the button, already HTML-safe. */
  note: string;
  /** Ready-made HTML between the text and the button. */
  details?: string;
  /** Last line of the email, already HTML-safe. */
  footer?: string;
};

// Tables and inline styles: what Outlook and Gmail reliably render.
export function layout({
  preview,
  heading,
  body,
  button,
  code,
  note,
  details = "",
  footer = "This is an automated message about your account.",
}: Content): string {
  const p = (html: string) =>
    `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:${COLOR.ink};">${html}</p>`;
  const codeBlock = code
    ? `
              <p style="margin:8px 0 24px;padding:18px 0;background-color:${COLOR.canvas};border:1px solid ${COLOR.line};border-radius:12px;text-align:center;font-family:'SF Mono',Menlo,Consolas,monospace;font-size:32px;font-weight:700;letter-spacing:8px;color:${COLOR.ink};">${code}</p>`
    : "";
  const buttonBlock = button
    ? `
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;">
                <tr>
                  <td align="center" bgcolor="${COLOR.accent}" style="border-radius:10px;">
                    <a href="${button.url}" target="_blank" style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:16px;font-weight:600;line-height:1;color:#FFFFFF;text-decoration:none;border-radius:10px;">${button.label}</a>
                  </td>
                </tr>
              </table>`
    : "";
  const linkBlock = button
    ? `
              <p style="margin:16px 0 0;font-size:13px;line-height:1.6;color:${COLOR.muted};">Button not working? Copy this link into your browser:<br><a href="${button.url}" style="color:${COLOR.accent};word-break:break-all;">${button.url}</a></p>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="color-scheme" content="light">
    <meta name="supported-color-schemes" content="light">
    <title>${heading}</title>
  </head>
  <body style="margin:0;padding:0;background-color:${COLOR.canvas};">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${preview}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLOR.canvas}">
      <tr>
        <td align="center" style="padding:40px 16px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;font-family:${FONT};">
            <tr>
              <td style="padding:0 4px 24px;">
                <img src="${LOGO_URL}" width="153" height="32" alt="${BRAND}" style="display:block;border:0;font-size:22px;font-weight:700;color:${COLOR.ink};">
              </td>
            </tr>
            <tr>
              <td bgcolor="${COLOR.card}" style="padding:36px 32px;border:1px solid ${COLOR.line};border-radius:16px;">
              <h1 style="margin:0 0 16px;font-size:24px;line-height:1.3;font-weight:700;letter-spacing:-0.3px;color:${COLOR.ink};">${heading}</h1>
              ${body.map(p).join("\n              ")}${codeBlock}${details}${buttonBlock}
              <p style="margin:0;padding-top:20px;border-top:1px solid ${COLOR.line};font-size:13px;line-height:1.6;color:${COLOR.muted};">${note}</p>${linkBlock}
              </td>
            </tr>
            <tr>
              <td style="padding:24px 4px 0;font-size:12px;line-height:1.6;color:${COLOR.muted};">
                ${APP_NAME} · For the ${BRAND} team<br>
                ${footer}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>
`;
}

// ---- Supabase Auth emails. {{ … }} is filled in by Supabase. ----

// Our own confirm page rather than Supabase's link: it works when the email
// is opened on another device, and link scanners can't use it up.
const confirmUrl = (type: string) =>
  `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=${type}&next={{ .RedirectTo }}`;

export const SUPABASE_EMAILS: {
  file: string;
  /** Name of the template in the Supabase dashboard. */
  dashboard: string;
  subject: string;
  html: string;
}[] = [
  {
    file: "confirm-signup",
    dashboard: "Confirm sign up",
    subject: `Confirm your email for ${APP_NAME}`,
    html: layout({
      preview: "One click and your account is ready.",
      heading: "Confirm your email",
      body: [
        `Welcome to ${APP_NAME}. Confirm that <strong>{{ .Email }}</strong> is your email address to finish setting up your account.`,
      ],
      button: { label: "Confirm email", url: confirmUrl("email") },
      note: "If you didn't create this account, you can ignore this email.",
    }),
  },
  {
    file: "invite-user",
    dashboard: "Invite user",
    subject: `You're invited to ${APP_NAME}`,
    html: layout({
      preview: "Your team uses it to plan and track work.",
      heading: `Join ${APP_NAME}`,
      body: [
        `You've been invited to ${APP_NAME}, where the ${BRAND} team plans and tracks its work. Accept to choose a password and get started.`,
      ],
      button: {
        label: "Accept invitation",
        url: "{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite&next=/reset-password",
      },
      note: "If you weren't expecting this, you can ignore this email.",
    }),
  },
  {
    file: "magic-link",
    dashboard: "Magic link",
    subject: `Your ${APP_NAME} sign-in link`,
    html: layout({
      preview: "Use this link to sign in.",
      heading: "Sign in",
      body: [`Use the button below to sign in to ${APP_NAME} as <strong>{{ .Email }}</strong>.`],
      button: { label: "Sign in", url: confirmUrl("email") },
      note: "This link works once. If you didn't ask for it, you can ignore this email.",
    }),
  },
  {
    file: "change-email",
    dashboard: "Change email address",
    subject: "Confirm your new email address",
    html: layout({
      preview: "Confirm the change to your account.",
      heading: "Confirm your new email",
      body: [
        `You asked to change your ${APP_NAME} email from <strong>{{ .Email }}</strong> to <strong>{{ .NewEmail }}</strong>.`,
      ],
      button: { label: "Confirm change", url: confirmUrl("email_change") },
      note: "If you didn't ask for this, don't click the button, and change your password.",
    }),
  },
  {
    file: "reset-password",
    dashboard: "Reset password",
    subject: `Reset your ${APP_NAME} password`,
    html: layout({
      preview: "Choose a new password.",
      heading: "Reset your password",
      body: [
        `We received a request to reset the password for <strong>{{ .Email }}</strong>. Use the button below to choose a new one.`,
      ],
      button: {
        label: "Choose a new password",
        url: "{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/reset-password",
      },
      note: "This link works once. If you didn't ask for it, you can ignore this email: your password stays the same.",
    }),
  },
  {
    file: "reauthentication",
    dashboard: "Reauthentication",
    subject: `Your ${APP_NAME} verification code`,
    html: layout({
      preview: "Enter this code to continue.",
      heading: "Confirm it's you",
      body: [`Enter this code in ${APP_NAME} to continue:`],
      code: "{{ .Token }}",
      note: "Never share this code. If you didn't ask for it, change your password.",
    }),
  },
];

// ---- Sent by the app itself ----

export function workspaceInviteEmail(input: {
  inviter: string;
  workspace: string;
  role: string;
  url: string;
  days: number;
}): { subject: string; html: string; text: string } {
  // Names are typed by users: no line breaks in the subject.
  const line = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 80);
  const inviter = line(input.inviter);
  const workspace = line(input.workspace);
  const role = input.role.toLowerCase();
  const article = /^[aeiou]/.test(role) ? "an" : "a";
  return {
    subject: `${inviter} invited you to ${workspace}`,
    html: layout({
      preview: `Join ${escapeHtml(workspace)} on ${APP_NAME}.`,
      heading: `Join ${escapeHtml(workspace)}`,
      body: [
        `<strong>${escapeHtml(inviter)}</strong> invited you to join <strong>${escapeHtml(workspace)}</strong> on ${APP_NAME} as ${article} ${escapeHtml(role)}.`,
        "Sign up with this email address to accept.",
      ],
      button: { label: "Accept invitation", url: escapeHtml(input.url) },
      note: `This invitation expires in ${input.days} days. If you weren't expecting it, you can ignore this email.`,
    }),
    text: `${inviter} invited you to join ${workspace} on ${APP_NAME} as ${article} ${role}.

Accept the invitation (sign up with this email address):
${input.url}

This invitation expires in ${input.days} days. If you weren't expecting it, you can ignore this email.
`,
  };
}
