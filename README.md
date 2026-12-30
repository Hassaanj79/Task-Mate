# GetRepair Task Manager

The GetRepair team's task manager (a simpler ClickUp / Jira / Notion). Sign-up is by
invitation only; other apps connect through a REST API and an MCP server. Organizations
are hard-isolated from each other by Postgres **Row Level Security**; each org has
projects, each project has tasks shown in **Board** (Kanban, drag-and-drop), **List**
(grouped, inline and bulk editing), **Calendar** and **Timeline** (Gantt) views that can be
filtered and saved, with members, roles, comments, labels, subtasks, attachments,
activity history, and **real-time** updates. Tasks can also have custom fields, checklists,
dependencies, time tracking, templates and repeat rules. **Sprints** group tasks from any
project into a stretch of time, **Workload** compares each person's planned work with their
working hours, **Goals** measure what the team wants to reach, and **Reports** show what got
done.

## Stack

- **Next.js (App Router, TypeScript)** — Server Components + Server Actions
- **Tailwind CSS v4 + shadcn/ui** — warm-light theme, GetRepair red accent, Inter
- **Supabase** — Auth, Postgres (+ RLS), Realtime, Storage — via `@supabase/ssr`
- **dnd-kit** (Kanban) · **Tiptap** (rich text) · **TanStack Query** (server state) ·
  **React Hook Form + Zod** · **lucide-react** · **sonner**

## Architecture

Shared Postgres database, an `org_id` column on every tenant table, plus RLS. Every
read/write goes through a Supabase client created with the logged-in user's JWT, so
Postgres evaluates RLS using `auth.uid()` and refuses rows the user's org membership
doesn't allow. All mutations are **Server Actions** using the RLS-aware server client —
the service-role key is **never** used in client-reachable code.

## Setup

### 1. Create a Supabase project

At [supabase.com](https://supabase.com), create a project. From **Settings → API** copy:

- **Project URL** (e.g. `https://xxxx.supabase.co`)
- **anon / public** key
- **service_role** key (server-only)

### 2. Environment variables

Create `.env.local` (and set the same variables on your host):

```bash
NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co     # the API URL, NOT the dashboard URL
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
NEXT_PUBLIC_SITE_URL=http://localhost:3000             # the public address when deployed

# Server only. Never prefix these with NEXT_PUBLIC_.
SUPABASE_JWT_SECRET=...      # for the API and MCP: Project Settings → JWT Keys → Legacy JWT secret
RESEND_API_KEY=...           # optional: sends invitations and task emails
EMAIL_FROM="GetRepair Task Manager <tasks@your-domain>"   # a sender verified in Resend
```

Without `SUPABASE_JWT_SECRET` the API answers 503. Without the last two, admins copy the
invitation link and share it themselves.

> The URL must be the API URL `https://<ref>.supabase.co` — not the
> `https://supabase.com/dashboard/project/<ref>` dashboard link.

### 3. Run the database migrations

Open **Supabase Studio → SQL Editor** and run, in order:

1. `supabase/migrations/0001_init.sql` — schema, helper functions, signup trigger,
   **RLS policies on every table**, and the `accept_invitation` RPC.
2. `supabase/migrations/0002_storage.sql` — creates the private `attachments` bucket
   and its storage policies.
3. `supabase/migrations/0003_create_org_rpc.sql` — `create_organization` RPC +
   creator-read policy (lets a signed-in user create a workspace from the app;
   avoids the RLS bootstrap where a brand-new org has no membership yet).

4. Every remaining file in `supabase/migrations/`, in filename order.

> Upgrading an existing database: apply `0019_security_fixes.sql` and
> `0020_phase1_foundation.sql` **before** deploying the matching app version. Keep
> **Confirm email** enabled under Authentication → Email. `0021_saved_views.sql` can be
> applied before or after deploying; until then, saving views is hidden.
> `0022_api_keys_and_invite_only.sql` can be applied before or after too; from then on
> only invited people can sign up. Existing accounts keep working.
> `0023_task_emails.sql` can be applied before or after too; until then no task emails are
> sent and the Follow button is hidden.
> `0024_power_features.sql` can be applied before or after too; until then checklists,
> dependencies, time tracking, custom fields, templates and repeating are hidden.
> `0025_workspace_delete_and_repeats.sql` can be applied before or after too; until then
> deleting a workspace fails, and the next copy of a repeating task sends no emails.
> `0026_reports.sql` can be applied before or after too; until then the Reports page says
> it isn't set up.
> `0027_sprints_and_workload.sql` can be applied before or after too; until then the Sprints
> and Workload pages say they aren't set up, and tasks show no sprint.
> `0028_goals.sql` can be applied before or after too; until then the Goals page says it
> isn't set up.
> `0029_crm.sql` can be applied before or after too (after `0027`); until then the CRM says
> it isn't set up.

(Or, with the Supabase CLI linked to your project: `supabase db push`.)

### 4. Enable Realtime

`0001_init.sql` already adds `tasks`, `comments`, `task_statuses`, and `activity_log`
to the `supabase_realtime` publication. If your project needs it enabled in the
dashboard too: **Database → Replication → `supabase_realtime`** and confirm those
tables are included.

### 5. Emails

1. **Authentication → URL Configuration**: set **Site URL** to the app's address, and add
   `https://<your domain>/**` to **Redirect URLs**.
2. **Authentication → Emails → SMTP Settings**: use your own mail service (Resend works).
   Supabase's built-in sender is only meant for testing.
3. After the app is deployed, paste in the templates listed in
   [supabase/templates/README.md](supabase/templates/README.md). Their links open
   `/auth/confirm`, which older versions of the app don't have.
4. **Authentication → Sign In / Providers → Email**: keep **Confirm email** on. Without it,
   anyone who knows an invited address could sign up with it.

To change an email, edit `lib/email/templates.ts` and run `npm run emails`.

The app itself sends invitations and task emails (created, changed, mentioned) through
Resend, using `RESEND_API_KEY` and `EMAIL_FROM`. Task emails go to a task's assignees,
creator and followers, never to the person who made the change, and each person can turn
them off in **Settings → Profile**. CSV imports and scheduled due-date automations send
none. The layout is in `lib/email/task-templates.ts`.

### 6. Google sign-in (optional)

**Authentication → Providers → Google**: enable it and add your OAuth credentials.
Add `http://localhost:3000/auth/callback` (and your production URL) to the provider's
redirect allow-list and to **Authentication → URL Configuration → Redirect URLs**.

### 7. Run

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The first account of a new
installation gets a workspace and owns it. Everyone after that has to be invited from
**Settings → Members**.

To let anyone sign up, run `update public.app_config set invite_only = false;` in the SQL
editor.

## API and MCP

Admins create keys in **Settings → Integrations**, which also shows ready-to-copy
examples. A key acts as the person who made it, in one workspace, and can be read-only. It
stops working when it's deleted or its creator is no longer an owner or admin.

- **REST**: `https://<your domain>/api/v1`, described by `/api/v1/openapi.json`. Send
  `Authorization: Bearer grtm_…`. Errors look like `{"error": {"code", "message"}}`.
- **MCP** (Streamable HTTP): `https://<your domain>/api/mcp`, with the same header, or by
  signing in (OAuth), as Claude does. One sign-in can cover several of a person's workspaces, each
  read-only or not; every tool then takes `workspace`, and `list_workspaces` names them. Documents are
  read and written as Markdown; a change only touches the blocks it changes and merges with what others write.

| Method | Path | |
|---|---|---|
| GET | `/me`, `/members`, `/labels`, `/projects`, `/projects/{id}` | A project includes its columns and custom fields |
| GET, POST | `/tasks` | Filter by project, status, assignee, label, dates, text… |
| GET, PATCH, DELETE | `/tasks/{id}` | DELETE archives |
| GET, POST | `/tasks/{id}/comments`, `/tasks/{id}/time` | |
| GET | `/report` | Tasks and tracked time over a period |
| GET, POST | `/goals` | With their targets and progress |
| GET | `/goals/{id}` | |
| PATCH | `/goal-targets/{id}` | Record a target's new value |
| GET, POST | `/sprints` | |
| GET | `/templates` | |
| POST | `/templates/{id}/tasks` | Create a task from a template |
| GET, POST | `/crm/companies`, `/crm/contacts`, `/crm/deals`, `/crm/activities`, `/crm/pipelines` | Filter by owner, text, stage, `hubspot_id`, `updated_since`… |
| GET, PATCH, DELETE | `/crm/companies/{id}` and the same for contacts, deals and activities | DELETE is for good |
| GET | `/crm/overview` | Deals and amounts per stage |
| GET | `/crm/changes` | The CRM's change log |

Both are thin layers over `lib/api/service.ts` and `lib/crm/service.ts`, so a change there reaches both. There are no
webhooks or rate limits; poll with `updated_since`. `checklist`, `waiting_on`,
`custom_fields`, `repeat`, `sprint` and `estimate_minutes` are ordinary fields of a task in POST and
PATCH; the first two replace the whole list.

## Roles (RBAC)

Three roles can be given: **Admin**, **Member** and **Viewer** (stored as `guest`). The owner is an admin who can
also delete the workspace. Members and viewers get access per module.

| Action | owner | admin | member | viewer |
|---|:--:|:--:|:--:|:--:|
| See a module: tasks, CRM, chat, support, design | ✓ | ✓ | where given | where given |
| Change things in a module | ✓ | ✓ | where given | — |
| Add API keys and connect apps, read only | ✓ | ✓ | if given | if given |
| Add API keys and connect apps that write | ✓ | ✓ | if given | — |
| Delete CRM records, change pipelines | ✓ | ✓ | — | — |
| Invite / remove members, change roles | ✓ | ✓ | — | — |
| Rename / configure org | ✓ | ✓ | — | — |
| Delete org | ✓ | — | — | — |

The levels are in `organization_members.access`, as `none`, `view` or `edit` per module and for `api`. What's left out
is `edit` for a module (`view` for a viewer) and `none` for the API. Goals, sprints, docs and forms are part of tasks.
A **team** (migration 0076) is a set of levels for a group. A member or viewer can be in one: the database keeps their
`access` equal to the team's, with their own exceptions (`own_access`) on top.

A key or connected app can never do more than the person who added it, and their API access is checked each time it's used.

RBAC is enforced in the database by RLS (`module_level()`, migration 0075); the UI mirrors it (`lib/rbac.ts`) only to
hide controls users can't use.

## Project layout

```
app/
  (auth)/login | signup | forgot-password | reset-password
  auth/callback/route.ts           # OAuth + email-confirm code exchange
  auth/confirm/                    # where links in emails lead
  invite/[token]/                  # accept an invitation
  api/v1/[...path]/ | api/mcp/     # REST API, MCP server
  (app)/                           # protected; requires a session
    [orgSlug]/                     # active org in the URL
      page.tsx                     # dashboard (greeting, stats, project grid)
      settings/members | general
      goals/ | sprints/ | workload/ | reports/
      crm/                         # leads, contacts, companies, deals, change log
      projects/[projectId]/board   # Kanban
      projects/[projectId]/list    # grouped list, bulk actions
      projects/[projectId]/calendar | timeline
lib/
  supabase/{server,client,middleware}.ts
  auth.ts  rbac.ts  queries.ts  constants.ts  format.ts
  api/                             # what the REST API and MCP share
  crm/                             # the CRM: service, API routes, MCP tools
  design/                          # the brand and design library, MCP tools
  email/                           # templates and sending
  actions/{auth,orgs,projects,members,tasks,comments,attachments}.ts
components/{app,org,project,board,list,calendar,timeline,views,task,ui}/
supabase/migrations/0001_init.sql  0002_storage.sql
middleware.ts                       # session refresh + route guard
```

## Notes

- Board ordering uses a fractional numeric `position` — dropping a card between two
  others sets `position = (prev + next) / 2`, so a drag never reindexes the column.
- Each board column has a category (To do / Active / Done). "Complete" always means
  "in a Done column", never "in the last column".
- `task_assignees` holds everyone on a task; `tasks.assignee_id` is the first of them,
  kept in step by triggers. Writing `assignee_id` directly replaces the whole set.
- Start and due dates are calendar days. Use `lib/dates.ts`, not `new Date(value)`.
- `?task=<id>` on a board or list URL opens that task (`lib/links.ts`).
- Filters, grouping and sorting live in the URL (`lib/view-config.ts`). A saved view stores
  those same parameters plus the layout.
- Finishing a repeating task creates the next one inside the database
  (`repeat_finished_task` in `0024`), so it works however the task was finished. The app
  then runs "task is created" automations and emails its people (`claim_repeats` in
  `0025`), except when a scheduled automation finished it.
- A sprint belongs to the workspace and is current, upcoming or finished by its dates and
  `completed_at`. Subtasks always follow their parent's sprint (triggers in `0027`).
- A goal's progress is the average of its targets (`lib/goals.ts`). A target that follows a
  project or sprint counts all of its tasks, private ones too, so everyone sees the same
  number; only the counts are shared.
- Workload (`lib/workload.ts`) spreads each task's estimate, less the time tracked, evenly
  over its assignees' working days from today or its start to its due date, or its sprint's
  last day. It covers the projects the viewer can open.
- CRM pages, server actions, the REST API and MCP all go through `lib/crm/service.ts`. A
  lead is a contact whose `lifecycle` is `lead`.
- Every change to a CRM record is logged by triggers in `0029` with the old and new value,
  the person, and whether it came from the app, the API or MCP. Nobody can edit the log
  through the app or the API. Only the API and MCP can set a company's `getrepair` fields.
- Designs are HTML written by people and AI tools, so they only ever run in a sandboxed
  frame without the app's origin (`components/design/preview.tsx`). They show a logo with
  `src="logo:Name"`, filled in from the brand. Only a person can approve a design, in the
  app; `get_brand` gives MCP clients the approved ones as examples.
- **Hand off** on a design (and `get_handoff` in MCP) gives a coding agent a signed link to a zip with
  the page, its files and `HANDOFF.md` (`lib/design/handoff.ts`). The link needs no sign-in, lasts a
  day and reads as whoever made it, so it ends when they lose access.
- Out of scope for v1 (clean seams left, not built): billing/Stripe.
