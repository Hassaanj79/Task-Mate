-- ============================================================
-- Phase 1 foundation: status categories, start dates, multiple assignees,
-- subtask archiving. Requires 0019. Apply BEFORE deploying the matching app
-- code; the previous app version keeps working against this schema.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Status categories. "Done" used to mean "whichever column is last".
-- ------------------------------------------------------------
alter table public.task_statuses
  add column category text not null default 'active'
  check (category in ('todo','active','done'));

-- Backfill: by name first; a project with no recognisable done column keeps
-- its last column as done, so nothing changes for it.
update public.task_statuses set category = 'done'
  where name ~* '\m(done|completed?|closed|resolved|shipped|finished|launched|published|released|deployed|delivered|cancell?ed)\M'
    and name !~* '\m(not|to be|ready|never)\M';

update public.task_statuses s set category = 'done'
  where not exists (select 1 from public.task_statuses d
                    where d.project_id = s.project_id and d.category = 'done')
    and s.id = (select l.id from public.task_statuses l
                where l.project_id = s.project_id
                order by l.position desc, l.id desc limit 1)
    and (select count(*) from public.task_statuses c where c.project_id = s.project_id) > 1;

update public.task_statuses s set category = 'todo'
  where s.category <> 'done'
    and (s.name ~* '^\s*(backlog|to[ -]?do|new|ideas?|open|planned|planning|not started)\s*$'
         or s.id = (select f.id from public.task_statuses f
                    where f.project_id = s.project_id
                    order by f.position, f.id limit 1));

-- ------------------------------------------------------------
-- 2. Start dates (a plain calendar day).
-- ------------------------------------------------------------
alter table public.tasks add column start_date date;

create index if not exists tasks_parent_idx on public.tasks(parent_id);

-- ------------------------------------------------------------
-- 3. Multiple assignees.
-- task_assignees is the full set. tasks.assignee_id stays as the "primary"
-- (earliest) assignee so automations, the MCP server and older clients keep
-- working. Triggers keep the two in step:
--   * writing tasks.assignee_id replaces the whole set
--   * changing the set recomputes tasks.assignee_id
-- ------------------------------------------------------------
create table public.task_assignees (
  task_id     uuid not null references public.tasks(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  org_id      uuid not null references public.organizations(id) on delete cascade,
  assigned_at timestamptz not null default clock_timestamp(),
  primary key (task_id, user_id)
);
create index task_assignees_user_idx on public.task_assignees(user_id);

insert into public.task_assignees (task_id, user_id, org_id)
  select id, assignee_id, org_id from public.tasks where assignee_id is not null;

alter table public.task_assignees enable row level security;
create policy "assignees: access read" on public.task_assignees
  for select using (can_access_task(task_id));
create policy "assignees: access add" on public.task_assignees
  for insert with check (
    can_write_task(task_id)
    and exists (select 1 from public.tasks t
                where t.id = task_assignees.task_id and t.org_id = task_assignees.org_id)
    and exists (select 1 from public.organization_members m
                where m.org_id = task_assignees.org_id and m.user_id = task_assignees.user_id)
  );
create policy "assignees: access remove" on public.task_assignees
  for delete using (can_write_task(task_id));

create function public.sync_assignees_from_task()
returns trigger language plpgsql security definer
set search_path = public as $$
begin
  if coalesce(current_setting('taskmate.syncing_assignees', true), '') = 'on' then
    return null;
  end if;
  if tg_op = 'UPDATE' and new.assignee_id is not distinct from old.assignee_id then
    return null;
  end if;
  -- A deleted profile nulls assignee_id through the foreign key (nested
  -- trigger). That must not drop the other assignees.
  if tg_op = 'UPDATE' and new.assignee_id is null and pg_trigger_depth() > 1 then
    return null;
  end if;

  perform set_config('taskmate.syncing_assignees', 'on', true);
  delete from task_assignees
    where task_id = new.id and user_id is distinct from new.assignee_id;
  if new.assignee_id is not null then
    insert into task_assignees (task_id, user_id, org_id)
    values (new.id, new.assignee_id, new.org_id)
    on conflict do nothing;
  end if;
  perform set_config('taskmate.syncing_assignees', 'off', true);
  return null;
end; $$;

create function public.sync_task_from_assignees()
returns trigger language plpgsql security definer
set search_path = public as $$
declare
  v_task uuid := case when tg_op = 'DELETE' then old.task_id else new.task_id end;
begin
  if coalesce(current_setting('taskmate.syncing_assignees', true), '') = 'on' then
    return null;
  end if;
  perform set_config('taskmate.syncing_assignees', 'on', true);
  -- Always touches the task, so realtime listeners on tasks see the change.
  update tasks set assignee_id = (
      select a.user_id from task_assignees a
      where a.task_id = v_task order by a.assigned_at, a.user_id limit 1)
    where id = v_task;
  perform set_config('taskmate.syncing_assignees', 'off', true);
  return null;
end; $$;

create trigger trg_tasks_sync_assignees
  after insert or update of assignee_id on public.tasks
  for each row execute function public.sync_assignees_from_task();
create trigger trg_assignees_sync_task
  after insert or delete on public.task_assignees
  for each row execute function public.sync_task_from_assignees();

-- ------------------------------------------------------------
-- 4. Archiving a task archives its subtasks; restoring brings back exactly
-- the ones archived with it (same timestamp).
-- ------------------------------------------------------------
create function public.cascade_task_archive()
returns trigger language plpgsql security definer
set search_path = public as $$
begin
  if new.archived_at is not null and old.archived_at is null then
    update tasks set archived_at = new.archived_at
      where parent_id = new.id and archived_at is null;
  elsif new.archived_at is null and old.archived_at is not null then
    update tasks set archived_at = null
      where parent_id = new.id and archived_at = old.archived_at;
  end if;
  return null;
end; $$;
create trigger trg_tasks_cascade_archive
  after update of archived_at on public.tasks
  for each row when (old.archived_at is distinct from new.archived_at)
  execute function public.cascade_task_archive();

-- Subtasks whose parent was archived before this migration.
update public.tasks c set archived_at = p.archived_at
  from public.tasks p
  where c.parent_id = p.id and p.archived_at is not null and c.archived_at is null;

revoke execute on function public.sync_assignees_from_task()  from public, anon, authenticated;
revoke execute on function public.sync_task_from_assignees()  from public, anon, authenticated;
revoke execute on function public.cascade_task_archive()      from public, anon, authenticated;

-- ------------------------------------------------------------
-- 5. Automations: "notify assignee" reaches every assignee. Otherwise the
-- body is identical to 0016.
-- ------------------------------------------------------------
create or replace function public.apply_automation_action_impl(
  p_org    uuid,
  p_task   uuid,
  p_actor  uuid,
  p_action jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  a_type text := p_action->>'type';
  cfg    jsonb := coalesce(p_action->'config', '{}'::jsonb);
  v_task tasks%rowtype;
  rec_id uuid;
begin
  select * into v_task from tasks where id = p_task and org_id = p_org;
  if v_task.id is null then
    return; -- task gone (deleted/archived race) — no-op
  end if;

  -- actor must be able to write the task's project (covers org membership,
  -- role, and per-project private access). Skip silently otherwise.
  if not exists (
    select 1 from projects p
    join organization_members m on m.org_id = p.org_id and m.user_id = p_actor
    where p.id = v_task.project_id
      and m.role in ('owner','admin','member')
      and ( p.created_by = p_actor
            or p.visibility = 'workspace'
            or m.role in ('owner','admin')
            or exists (select 1 from project_members pm
                       where pm.project_id = p.id and pm.user_id = p_actor) )
  ) then
    return;
  end if;

  if a_type = 'set_status' then
    update tasks set status_id = nullif(cfg->>'status_id','')::uuid where id = p_task;

  elsif a_type = 'set_priority' then
    update tasks set priority = (cfg->>'priority')::task_priority where id = p_task;

  elsif a_type = 'set_assignee' then
    update tasks set assignee_id = nullif(cfg->>'assignee_id','')::uuid where id = p_task;

  elsif a_type = 'set_due' then
    if (cfg->>'mode') = 'clear' then
      update tasks set due_date = null where id = p_task;
    elsif (cfg->>'mode') = 'shift' then
      update tasks set due_date = coalesce(due_date, now()) + ((cfg->>'days')::int || ' days')::interval where id = p_task;
    elsif (cfg->>'mode') = 'set' then
      update tasks set due_date = (cfg->>'date')::timestamptz where id = p_task;
    end if;

  elsif a_type = 'add_label' then
    insert into task_labels (task_id, label_id, org_id)
    values (p_task, (cfg->>'label_id')::uuid, p_org)
    on conflict do nothing;

  elsif a_type = 'remove_label' then
    delete from task_labels where task_id = p_task and label_id = (cfg->>'label_id')::uuid;

  elsif a_type = 'add_comment' then
    insert into comments (org_id, task_id, author_id, body)
    values (p_org, p_task, p_actor,
            jsonb_build_object('type','doc','content',
              jsonb_build_array(jsonb_build_object('type','paragraph','content',
                jsonb_build_array(jsonb_build_object('type','text','text', coalesce(cfg->>'text','')))))));

  elsif a_type = 'notify' then
    if (cfg->>'recipient') = 'assignee' then
      insert into notifications (org_id, recipient_id, actor_id, type, task_id, body)
      select p_org, a.user_id, p_actor, 'automation', p_task, cfg->>'message'
      from task_assignees a where a.task_id = p_task;
    elsif (cfg->>'recipient') = 'creator' then
      insert into notifications (org_id, recipient_id, actor_id, type, task_id, body)
      values (p_org, v_task.created_by, p_actor, 'automation', p_task, cfg->>'message');
    elsif (cfg->>'recipient') = 'admins' then
      insert into notifications (org_id, recipient_id, actor_id, type, task_id, body)
      select p_org, m.user_id, p_actor, 'automation', p_task, cfg->>'message'
      from organization_members m
      where m.org_id = p_org and m.role in ('owner','admin');
    else
      rec_id := nullif(cfg->>'recipient','')::uuid;
      -- only notify a raw uuid if it belongs to this org (no cross-tenant inject)
      if rec_id is not null and exists (
           select 1 from organization_members m
           where m.org_id = p_org and m.user_id = rec_id) then
        insert into notifications (org_id, recipient_id, actor_id, type, task_id, body)
        values (p_org, rec_id, p_actor, 'automation', p_task, cfg->>'message');
      end if;
    end if;
  end if;

  insert into activity_log (org_id, task_id, actor_id, action, meta)
  values (p_org, p_task, p_actor, 'automation_' || a_type, cfg);
end;
$$;

-- ------------------------------------------------------------
-- 6. Scheduled automations skip finished tasks, and a task is overdue from
-- the day AFTER its due date (due dates are stored as midnight UTC).
-- ------------------------------------------------------------
create or replace function public.run_due_automations()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r   automations%rowtype;
  t   record;
  act jsonb;
  whenv text;
begin
  for r in select * from automations where enabled and trigger->>'type' = 'due_date' loop
    whenv := coalesce(r.trigger->'config'->>'when','today');
    for t in
      select * from tasks
      where org_id = r.org_id
        and archived_at is null
        and due_date is not null
        and not exists (select 1 from task_statuses s
                        where s.id = tasks.status_id and s.category = 'done')
        and (r.project_id is null or project_id = r.project_id)
        and (
          (whenv = 'today'   and (due_date at time zone 'UTC')::date = current_date) or
          (whenv = 'overdue' and (due_date at time zone 'UTC')::date < current_date)
        )
    loop
      for act in select * from jsonb_array_elements(r.actions) loop
        perform apply_automation_action(r.org_id, t.id, r.created_by, act);
      end loop;
    end loop;
    update automations set run_count = run_count + 1, last_run_at = now() where id = r.id;
  end loop;
end;
$$;
