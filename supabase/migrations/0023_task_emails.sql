-- ============================================================
-- Task emails: followers, a per-person on/off switch, and the lookup of who
-- should be emailed about a task. Safe to apply before or after deploying the
-- matching app version; until it is applied, no task emails are sent.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Followers. Anyone who can see a task can follow it, only for themselves.
-- ------------------------------------------------------------
create table public.task_followers (
  task_id    uuid not null references public.tasks(id) on delete cascade,
  user_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  org_id     uuid not null references public.organizations(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (task_id, user_id)
);
create index task_followers_user_idx on public.task_followers(user_id);

alter table public.task_followers enable row level security;
create policy "followers: access read" on public.task_followers
  for select to authenticated using (can_access_task(task_id));
create policy "followers: follow" on public.task_followers
  for insert to authenticated with check (
    user_id = auth.uid()
    and can_access_task(task_id)
    and exists (select 1 from public.tasks t
                where t.id = task_followers.task_id and t.org_id = task_followers.org_id));
create policy "followers: unfollow" on public.task_followers
  for delete to authenticated using (user_id = auth.uid());

-- ------------------------------------------------------------
-- 2. Email on/off, per person.
-- ------------------------------------------------------------
alter table public.profiles
  add column email_notifications boolean not null default true;

-- ------------------------------------------------------------
-- 3. Who to email about these tasks: assignees, the creator and followers,
-- plus p_also (people mentioned). Never the caller, and never someone who
-- left the workspace, can't open the project, turned emails off, or hasn't
-- confirmed their address. Returns nothing for tasks the caller can't see.
-- ------------------------------------------------------------
create function public.task_email_recipients(p_tasks uuid[], p_also uuid[] default '{}')
returns table (task_id uuid, user_id uuid, email text, reason text)
language sql security definer stable
set search_path = public as $$
  with visible as (
    select t.id, t.project_id, t.created_by from tasks t
    where t.id = any(p_tasks) and can_access_task(t.id)
  ),
  people as (
    select v.id as tid, a.user_id as uid, 1 as rank, 'assignee' as why
      from visible v join task_assignees a on a.task_id = v.id
    union all
    select v.id, v.created_by, 2, 'creator' from visible v
    union all
    select v.id, f.user_id, 3, 'follower'
      from visible v join task_followers f on f.task_id = v.id
    union all
    select v.id, x, 4, 'mentioned' from visible v cross join unnest(p_also) x
  )
  select distinct on (pe.tid, pe.uid) pe.tid, pe.uid, u.email::text, pe.why
  from people pe
  join visible v on v.id = pe.tid
  join projects p on p.id = v.project_id
  join organization_members m on m.org_id = p.org_id and m.user_id = pe.uid
  join profiles pr on pr.id = pe.uid and pr.email_notifications
  join auth.users u on u.id = pe.uid and u.email_confirmed_at is not null
  where pe.uid <> auth.uid()
    and ( p.created_by = pe.uid
          or p.visibility = 'workspace'
          or m.role in ('owner','admin')
          or exists (select 1 from project_members pm
                     where pm.project_id = p.id and pm.user_id = pe.uid) )
  order by pe.tid, pe.uid, pe.rank;
$$;
revoke execute on function public.task_email_recipients(uuid[], uuid[]) from public, anon;
grant  execute on function public.task_email_recipients(uuid[], uuid[]) to authenticated;
