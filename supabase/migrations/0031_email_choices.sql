-- ============================================================
-- Which emails each person gets and when, emails about the CRM, and
-- notifications that point at CRM records. Requires 0029. Safe to apply before
-- or after deploying the matching app version; until it is applied, emails
-- about tasks go out as before and the CRM sends none.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Each person's choices. email_notifications (0023) turns everything off.
-- ------------------------------------------------------------
alter table public.profiles
  -- The kinds this person doesn't want.
  add column email_off  text[] not null default '{}'
    check (email_off <@ array['assigned','mentions','comments','updates']),
  -- any time, in working hours, or outside them. The rest waits.
  add column email_when text not null default 'any' check (email_when in ('any','work','off')),
  -- 0 is Sunday. Hours are in the person's own timezone; an end before the
  -- start is a shift past midnight, counted to the day it starts on.
  add column work_days  smallint[] not null default '{1,2,3,4,5}'
    check (cardinality(work_days) between 1 and 7 and work_days <@ '{0,1,2,3,4,5,6}'::smallint[]),
  add column work_start time not null default '09:00',
  add column work_end   time not null default '17:00',
  add constraint profiles_work_hours check (work_start <> work_end);

-- ------------------------------------------------------------
-- 2. Who to email about tasks: as in 0023, now with each person's choices.
-- ------------------------------------------------------------
drop function public.task_email_recipients(uuid[], uuid[]);
create function public.task_email_recipients(p_tasks uuid[], p_also uuid[] default '{}')
returns table (task_id uuid, user_id uuid, email text, reason text, email_off text[],
               email_when text, work_days smallint[], work_start time, work_end time, timezone text)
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
  select distinct on (pe.tid, pe.uid) pe.tid, pe.uid, u.email::text, pe.why,
         pr.email_off, pr.email_when, pr.work_days, pr.work_start, pr.work_end, pr.timezone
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

-- ------------------------------------------------------------
-- 3. The same for the CRM: which of these people can be emailed. Never the
-- caller, a guest, someone who left or turned emails off, or an unconfirmed
-- address. Returns nothing to callers without the CRM.
-- ------------------------------------------------------------
create function public.crm_email_recipients(p_org uuid, p_users uuid[])
returns table (user_id uuid, email text, email_off text[], email_when text,
               work_days smallint[], work_start time, work_end time, timezone text)
language sql security definer stable
set search_path = public as $$
  select m.user_id, u.email::text, pr.email_off, pr.email_when,
         pr.work_days, pr.work_start, pr.work_end, pr.timezone
  from organization_members m
  join profiles pr on pr.id = m.user_id and pr.email_notifications
  join auth.users u on u.id = m.user_id and u.email_confirmed_at is not null
  where m.org_id = p_org and m.user_id = any(p_users)
    and m.role in ('owner','admin','member')
    and m.user_id <> auth.uid()
    and can_use_crm(p_org);
$$;
revoke execute on function public.crm_email_recipients(uuid, uuid[]) from public, anon;
grant  execute on function public.crm_email_recipients(uuid, uuid[]) to authenticated;

-- ------------------------------------------------------------
-- 4. Notifications about CRM records, gone when the record is.
-- ------------------------------------------------------------
alter table public.notifications
  add column company_id uuid,
  add column contact_id uuid,
  add column deal_id    uuid,
  add constraint notifications_company_fkey foreign key (org_id, company_id)
    references public.crm_companies(org_id, id) on delete cascade,
  add constraint notifications_contact_fkey foreign key (org_id, contact_id)
    references public.crm_contacts(org_id, id) on delete cascade,
  add constraint notifications_deal_fkey foreign key (org_id, deal_id)
    references public.crm_deals(org_id, id) on delete cascade;
create index notifications_company_idx on public.notifications(org_id, company_id) where company_id is not null;
create index notifications_contact_idx on public.notifications(org_id, contact_id) where contact_id is not null;
create index notifications_deal_idx on public.notifications(org_id, deal_id) where deal_id is not null;
