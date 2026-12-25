-- ============================================================
-- Sprints and workload planning. Requires 0026. Safe to apply before or after
-- deploying the matching app version; until then both are hidden.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Sprints belong to the workspace, so one can hold tasks of any project.
-- Upcoming, current or past follows from the dates; completed_at is set by
-- complete_sprint().
-- ------------------------------------------------------------
create table public.sprints (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations(id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 1 and 80),
  goal         text check (char_length(goal) <= 1000),
  start_date   date not null,
  end_date     date not null,
  completed_at timestamptz,
  -- What it came to, before unfinished tasks moved on:
  -- {"tasks", "done", "minutes", "done_minutes"}
  result       jsonb,
  created_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  check (end_date between start_date and start_date + 91)
);
create index sprints_org_idx on public.sprints(org_id, start_date);
create unique index sprints_name_idx on public.sprints(org_id, lower(btrim(name)));

alter table public.sprints enable row level security;
create policy "sprints: read" on public.sprints
  for select to authenticated using (is_org_member(org_id));
create policy "sprints: add" on public.sprints
  for insert to authenticated with check (
    created_by = auth.uid() and has_org_role(org_id, array['owner','admin','member']));
create policy "sprints: change" on public.sprints
  for update to authenticated using (has_org_role(org_id, array['owner','admin','member']));
create policy "sprints: remove" on public.sprints
  for delete to authenticated using (has_org_role(org_id, array['owner','admin','member']));
revoke all on public.sprints from anon, authenticated;
grant select, delete on public.sprints to authenticated;
grant insert (org_id, name, goal, start_date, end_date) on public.sprints to authenticated;
grant update (name, goal, start_date, end_date) on public.sprints to authenticated;

-- ------------------------------------------------------------
-- 2. A task is in one sprint at most, and its subtasks go along.
-- ------------------------------------------------------------
alter table public.tasks
  add column sprint_id uuid references public.sprints(id) on delete set null;
create index tasks_sprint_idx on public.tasks(sprint_id) where sprint_id is not null;

create function public.check_task_sprint()
returns trigger language plpgsql security definer
set search_path = public as $$
begin
  if new.parent_id is not null then
    -- Joined to sprints: while one is being deleted, the parent may still
    -- point at it.
    new.sprint_id := (select s.id from tasks p join sprints s on s.id = p.sprint_id
                      where p.id = new.parent_id);
  elsif new.sprint_id is not null
        and (tg_op = 'INSERT' or new.sprint_id is distinct from old.sprint_id)
        and not exists (select 1 from sprints s
                        where s.id = new.sprint_id and s.org_id = new.org_id
                          and s.completed_at is null) then
    raise exception 'That sprint is finished or no longer exists' using errcode = 'P0001';
  end if;
  return new;
end; $$;
create trigger trg_tasks_check_sprint
  before insert or update of sprint_id, parent_id on public.tasks
  for each row execute function public.check_task_sprint();

create function public.pass_on_task_sprint()
returns trigger language plpgsql security definer
set search_path = public as $$
begin
  update tasks set sprint_id = new.sprint_id
    where parent_id = new.id and sprint_id is distinct from new.sprint_id;
  return null;
end; $$;
create trigger trg_tasks_pass_on_sprint
  after update on public.tasks
  for each row when (old.sprint_id is distinct from new.sprint_id)
  execute function public.pass_on_task_sprint();

revoke execute on function public.check_task_sprint()   from public, anon, authenticated;
revoke execute on function public.pass_on_task_sprint() from public, anon, authenticated;

-- ------------------------------------------------------------
-- 3. Finishing a sprint: keeps its result, then moves what isn't done to
-- another sprint, or out of any. Returns how many tasks moved. It covers tasks
-- the caller can't open too, or they would be stuck in a finished sprint.
-- ------------------------------------------------------------
create function public.complete_sprint(p_sprint uuid, p_next uuid default null)
returns integer language plpgsql security definer
set search_path = public as $$
declare
  s       sprints%rowtype;
  v_moved integer;
begin
  select * into s from sprints where id = p_sprint for update;
  if s.id is null or not has_org_role(s.org_id, array['owner','admin','member']) then
    raise exception 'Sprint not found';
  end if;
  if s.completed_at is not null then raise exception 'This sprint is already finished'; end if;
  if p_next is not null and not exists
     (select 1 from sprints n where n.id = p_next and n.id <> p_sprint
        and n.org_id = s.org_id and n.completed_at is null) then
    raise exception 'Choose another sprint that isn''t finished';
  end if;

  update sprints set completed_at = now(), result = (
    select jsonb_build_object(
      'tasks', count(*) filter (where parent_id is null),
      'done', count(*) filter (where parent_id is null and completed_at is not null),
      'minutes', coalesce(sum(estimate_minutes), 0),
      'done_minutes', coalesce(sum(estimate_minutes) filter (where completed_at is not null), 0))
    from tasks where sprint_id = p_sprint and (archived_at is null or completed_at is not null))
  where id = p_sprint;

  update tasks set sprint_id = p_next
    where sprint_id = p_sprint and parent_id is null and completed_at is null;
  get diagnostics v_moved = row_count;
  return v_moved;
end; $$;
revoke execute on function public.complete_sprint(uuid, uuid) from public, anon;
grant  execute on function public.complete_sprint(uuid, uuid) to authenticated;

-- ------------------------------------------------------------
-- 4. How much each person can work. No row = 8 hours, Monday to Friday.
-- Everyone sets their own; admins set anyone's.
-- ------------------------------------------------------------
create table public.work_capacity (
  org_id         uuid not null references public.organizations(id) on delete cascade,
  user_id        uuid not null references public.profiles(id) on delete cascade,
  minutes_per_day integer not null check (minutes_per_day between 0 and 1440),
  -- ISO days, 1 = Monday.
  weekdays       integer[] not null check (weekdays <@ array[1,2,3,4,5,6,7]),
  primary key (org_id, user_id)
);
alter table public.work_capacity enable row level security;
create policy "capacity: read" on public.work_capacity
  for select to authenticated using (is_org_member(org_id));
create policy "capacity: add" on public.work_capacity
  for insert to authenticated with check (
    (user_id = auth.uid() and has_org_role(org_id, array['owner','admin','member'])
     or has_org_role(org_id, array['owner','admin']))
    and exists (select 1 from public.organization_members m
                where m.org_id = work_capacity.org_id and m.user_id = work_capacity.user_id));
create policy "capacity: change" on public.work_capacity
  for update to authenticated using (
    user_id = auth.uid() and has_org_role(org_id, array['owner','admin','member'])
    or has_org_role(org_id, array['owner','admin']));
revoke all on public.work_capacity from anon, authenticated;
grant select on public.work_capacity to authenticated;
grant insert (org_id, user_id, minutes_per_day, weekdays) on public.work_capacity to authenticated;
grant update (minutes_per_day, weekdays) on public.work_capacity to authenticated;

-- ------------------------------------------------------------
-- 5. What planning needs to know about tasks, in one read: every open task of
-- the workspace, or with p_sprint, everything in that sprint. Runs as the
-- caller. One JSON value, so the API's 1,000-row limit doesn't cut it off.
-- ------------------------------------------------------------
create function public.planning_tasks(p_org uuid, p_sprint uuid default null)
returns jsonb language sql stable
set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'title', t.title, 'project_id', t.project_id, 'parent_id', t.parent_id,
    'status', s.name, 'status_color', s.color, 'category', coalesce(s.category, 'todo'),
    'priority', t.priority, 'start_date', t.start_date,
    'due_date', (t.due_date at time zone 'UTC')::date,
    'sprint_id', t.sprint_id, 'created_at', t.created_at, 'completed_at', t.completed_at,
    'estimate_minutes', t.estimate_minutes,
    'tracked_seconds', coalesce((select sum(extract(epoch from e.ended_at - e.started_at))::bigint
                                 from time_entries e
                                 where e.task_id = t.id and e.ended_at is not null), 0),
    'assignees', coalesce((select jsonb_agg(a.user_id order by a.assigned_at, a.user_id)
                           from task_assignees a where a.task_id = t.id), '[]'::jsonb)
  ) order by t.due_date nulls last, t.position, t.id), '[]'::jsonb)
  from tasks t
  join projects p on p.id = t.project_id
  left join task_statuses s on s.id = t.status_id
  where t.org_id = p_org
    and case when p_sprint is null
        then t.completed_at is null and t.archived_at is null and not p.archived
        else t.sprint_id = p_sprint and (t.archived_at is null or t.completed_at is not null) end;
$$;

-- Tasks and estimated minutes of each unfinished sprint, as the caller sees
-- them. Subtasks add their estimate but aren't counted. Finished sprints have
-- their result.
create function public.sprint_totals(p_org uuid)
returns table (sprint_id uuid, tasks bigint, done bigint, minutes bigint, done_minutes bigint)
language sql stable
set search_path = public as $$
  select t.sprint_id,
    count(*) filter (where t.parent_id is null),
    count(*) filter (where t.parent_id is null and t.completed_at is not null),
    coalesce(sum(t.estimate_minutes), 0),
    coalesce(sum(t.estimate_minutes) filter (where t.completed_at is not null), 0)
  from tasks t join sprints s on s.id = t.sprint_id
  where s.org_id = p_org and s.completed_at is null
    and (t.archived_at is null or t.completed_at is not null)
  group by t.sprint_id;
$$;
revoke execute on function public.planning_tasks(uuid, uuid) from public, anon;
revoke execute on function public.sprint_totals(uuid)        from public, anon;
grant  execute on function public.planning_tasks(uuid, uuid) to authenticated;
grant  execute on function public.sprint_totals(uuid)        to authenticated;
