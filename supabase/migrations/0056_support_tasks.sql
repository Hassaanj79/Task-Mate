-- Tasks in support: made from a conversation or linked to one, followed there,
-- and the team hears it when one is done, to let the customer know.
begin;

create table public.support_tasks (
  conversation_id uuid not null references public.support_conversations(id) on delete cascade,
  task_id         uuid not null references public.tasks(id) on delete cascade,
  org_id          uuid not null references public.organizations(id) on delete cascade,
  created_by      uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  primary key (conversation_id, task_id)
);
create index support_tasks_task_idx on public.support_tasks(task_id);
create index support_tasks_org_idx on public.support_tasks(org_id);
alter table public.support_tasks enable row level security;
-- Tasks of private projects stay private.
create policy "support: read" on public.support_tasks for select to authenticated
  using (can_support(org_id) and can_access_task(task_id));
revoke all on public.support_tasks from anon, authenticated;
grant select on public.support_tasks to authenticated;

-- Every conversation with the same person, also from their other browsers.
create function public.support_same_person(c public.support_conversations)
returns setof uuid language sql stable
set search_path = public as $$
  select x.id from support_visitors v
    join support_visitors o on o.org_id = v.org_id and (o.id = v.id
      or (v.contact_id is not null and o.contact_id = v.contact_id)
      or (v.contact_id is null and o.contact_id is null and lower(o.email) = lower(v.email)))
    join support_conversations x on x.org_id = o.org_id and x.visitor_id = o.id
    where v.id = c.visitor_id;
$$;

-- What everyone in support may read in a conversation.
create function public.support_task_title(p_task uuid)
returns text language sql stable
set search_path = public as $$
  select case when p.visibility = 'workspace' then left(regexp_replace(t.title, '\s+', ' ', 'g'), 200) else 'a task in a private project' end
    from tasks t join projects p on p.id = t.project_id where t.id = p_task;
$$;

-- Also puts it with their contact and company in the CRM, when they have one.
create function public.link_support_task(p_conversation uuid, p_task uuid)
returns void language plpgsql security definer
set search_path = public as $$
declare c support_conversations%rowtype; v_contact uuid; v_company uuid;
begin
  c := need_support(p_conversation);
  if not exists (select 1 from tasks where id = p_task and org_id = c.org_id) or can_write_task(p_task) is not true then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
  insert into support_tasks (conversation_id, task_id, org_id) values (c.id, p_task, c.org_id) on conflict do nothing;
  if not found then return; end if;
  select ct.id, ct.company_id into v_contact, v_company from support_visitors v join crm_contacts ct on ct.id = v.contact_id where v.id = c.visitor_id;
  if v_contact is not null then insert into crm_links (org_id, contact_id, task_id) values (c.org_id, v_contact, p_task) on conflict do nothing; end if;
  if v_company is not null then insert into crm_links (org_id, company_id, task_id) values (c.org_id, v_company, p_task) on conflict do nothing; end if;
  perform support_event(c.id, E'task\n' || support_task_title(p_task));
  perform support_tell(c, false);
end; $$;

-- It isn't about this customer after all. The task itself stays.
create function public.unlink_support_task(p_conversation uuid, p_task uuid)
returns void language plpgsql security definer
set search_path = public as $$
declare c support_conversations%rowtype;
begin
  c := need_support(p_conversation);
  if not exists (select 1 from tasks where id = p_task and org_id = c.org_id) or can_write_task(p_task) is not true then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
  delete from support_tasks where task_id = p_task and conversation_id in (select support_same_person(c));
  delete from crm_links l using support_visitors v join crm_contacts ct on ct.id = v.contact_id
    where v.id = c.visitor_id and l.org_id = c.org_id and l.task_id = p_task and (l.contact_id = ct.id or l.company_id = ct.company_id);
  perform support_tell(c, false);
end; $$;

-- With a conversation: all about that customer, from any of their conversations,
-- their contact and their company. Without: all that came from conversations.
create function public.support_task_list(p_org uuid, p_conversation uuid default null, p_view text default 'open')
returns jsonb language plpgsql stable security definer
set search_path = public as $$
declare c support_conversations%rowtype; v_contact uuid; v_company uuid;
begin
  if can_support(p_org) is not true then raise exception 'You don''t have access to do that.' using errcode = '42501'; end if;
  if p_conversation is not null then
    select * into c from support_conversations where id = p_conversation and org_id = p_org;
    if c.id is null then return '[]'; end if;
    select ct.id, ct.company_id into v_contact, v_company from support_visitors v join crm_contacts ct on ct.id = v.contact_id where v.id = c.visitor_id;
  end if;
  return (
    with found as (
      select st.task_id, 1 as how from support_tasks st where st.org_id = p_org
        and (p_conversation is null or st.conversation_id in (select support_same_person(c)))
      union all select l.task_id, 2 from crm_links l where l.org_id = p_org and l.contact_id = v_contact
      union all select l.task_id, 3 from crm_links l where l.org_id = p_org and l.company_id = v_company
    ), one as (select task_id, min(how) as how from found group by task_id),
    list as (
      select t.id, t.title, t.type, t.priority, t.due_date, t.created_at, t.completed_at, t.project_id, p.name as project, t.status_id, s.name as status,
          coalesce(s.category, 'todo') as category, can_write_task(t.id) as can_write, o.how = 3 as of_company,
          array(select a.user_id from task_assignees a where a.task_id = t.id order by a.assigned_at, a.user_id) as assignees,
          chat.id as conversation, chat.who as customer
        from one o join tasks t on t.id = o.task_id join projects p on p.id = t.project_id left join task_statuses s on s.id = t.status_id
          left join lateral (select x.id, support_called(v) as who from support_tasks st join support_conversations x on x.id = st.conversation_id
              join support_visitors v on v.id = x.visitor_id where st.task_id = t.id order by st.created_at desc, x.id limit 1) chat on true
        where t.org_id = p_org and t.archived_at is null and p.archived_at is null and can_access_task(t.id)
          and case p_view when 'done' then s.category = 'done' when 'all' then true else s.category is distinct from 'done' end
          and (p_view <> 'mine' or exists (select 1 from task_assignees a where a.task_id = t.id and a.user_id = auth.uid()))
        order by coalesce(s.category, '') = 'done', case when s.category = 'done' then t.completed_at end desc nulls last, t.due_date nulls last, t.created_at desc
        limit 200
    ) select coalesce(jsonb_agg(to_jsonb(list)), '[]') from list);
end; $$;

-- A task moved: whoever looks sees it, and when it's done the one who takes
-- care of the customer hears of it. Nothing here may stop the task itself.
create function public.support_task_moved()
returns trigger language plpgsql security definer
set search_path = public as $$
declare v_was boolean; v_is boolean; c support_conversations%rowtype; st support_tasks%rowtype; v_to uuid; v_told uuid[] := '{}'; v_title text;
begin
  if not exists (select 1 from support_tasks where task_id = new.id) then return null; end if;
  v_was := exists (select 1 from task_statuses where id = old.status_id and category = 'done');
  v_is := exists (select 1 from task_statuses where id = new.status_id and category = 'done');
  v_title := support_task_title(new.id);
  for st in select * from support_tasks where task_id = new.id order by created_at desc, conversation_id loop
    select * into c from support_conversations where id = st.conversation_id for update;
    continue when c.id is null;
    if v_is <> v_was then
      perform support_event(c.id, case when v_is then E'task done\n' else E'task again\n' end || v_title);
      v_to := coalesce(c.assignee_id, st.created_by);
      if v_is and v_to is not null and v_to is distinct from auth.uid() and not v_to = any(v_told) then
        v_told := v_told || v_to;
        perform support_notify(c, array[v_to], 'workflow', null, 'Task done: “' || v_title || '” for');
      end if;
    end if;
    perform support_tell(c, false);
  end loop;
  return null;
exception when others then
  raise warning 'support_task_moved: %', sqlerrm;
  return null;
end; $$;
create trigger trg_support_moved after update of status_id on public.tasks
  for each row when (old.status_id is distinct from new.status_id) execute function public.support_task_moved();

revoke execute on function public.support_same_person(public.support_conversations), public.support_task_title(uuid), public.support_task_moved() from public, anon, authenticated;
revoke execute on function public.link_support_task(uuid, uuid), public.unlink_support_task(uuid, uuid), public.support_task_list(uuid, uuid, text) from public, anon;
grant  execute on function public.link_support_task(uuid, uuid), public.unlink_support_task(uuid, uuid), public.support_task_list(uuid, uuid, text) to authenticated;

commit;
