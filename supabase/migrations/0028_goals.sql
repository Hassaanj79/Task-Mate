-- ============================================================
-- Goals: what the team wants to reach, measured by targets. Requires 0027.
-- Safe to apply before or after deploying the matching app version; until then
-- the Goals page says it isn't set up.
--
-- Guests don't see goals, as with sprints, workload and reports in the app.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Goals. How far along one is follows from its targets.
-- ------------------------------------------------------------
create table public.goals (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 200),
  description text check (char_length(description) <= 5000),
  owner_id    uuid references public.profiles(id) on delete set null,
  start_date  date not null default current_date,
  due_date    date,
  archived_at timestamptz,
  created_by  uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  check (due_date >= start_date)
);
create index goals_org_idx on public.goals(org_id, due_date);

-- ------------------------------------------------------------
-- 2. Targets: a number to reach, something to get done, or the tasks of a
-- project or sprint.
-- ------------------------------------------------------------
create table public.goal_targets (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  goal_id       uuid not null references public.goals(id) on delete cascade,
  name          text not null check (char_length(btrim(name)) between 1 and 200),
  kind          text not null check (kind in ('number', 'check', 'tasks')),
  unit          text check (char_length(unit) <= 20),
  start_value   numeric not null default 0,
  target_value  numeric not null default 1,
  -- Changes through update_goal_target(), which keeps the history.
  current_value numeric not null default 0,
  -- For 'tasks', one of these. Empty again when it is deleted.
  project_id    uuid references public.projects(id) on delete set null,
  sprint_id     uuid references public.sprints(id) on delete set null,
  -- Not now(): targets added together keep their order.
  created_at    timestamptz not null default clock_timestamp(),
  check (target_value <> start_value),
  check (abs(start_value) < 1e15 and abs(target_value) < 1e15 and abs(current_value) < 1e15),
  check (kind = 'number' or (start_value = 0 and target_value = 1 and current_value in (0, 1))),
  check (num_nonnulls(project_id, sprint_id) <= case when kind = 'tasks' then 1 else 0 end)
);
create index goal_targets_goal_idx on public.goal_targets(goal_id);
create index goal_targets_project_idx on public.goal_targets(project_id) where project_id is not null;
create index goal_targets_sprint_idx on public.goal_targets(sprint_id) where sprint_id is not null;

-- ------------------------------------------------------------
-- 3. History: changed numbers, and notes about how it's going.
-- ------------------------------------------------------------
create table public.goal_updates (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  goal_id    uuid not null references public.goals(id) on delete cascade,
  target_id  uuid references public.goal_targets(id) on delete cascade,
  user_id    uuid default auth.uid() references public.profiles(id) on delete set null,
  old_value  numeric,
  new_value  numeric,
  note       text check (char_length(btrim(note)) between 1 and 2000),
  created_at timestamptz not null default now(),
  check (note is not null or new_value is not null)
);
create index goal_updates_goal_idx on public.goal_updates(goal_id, created_at desc);

-- ------------------------------------------------------------
-- 4. Everything stays inside one workspace.
-- ------------------------------------------------------------
create function public.check_goal()
returns trigger language plpgsql security definer
set search_path = public as $$
begin
  if new.owner_id is not null
     and (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id)
     and not exists (select 1 from organization_members m
                     where m.org_id = new.org_id and m.user_id = new.owner_id
                       and m.role::text <> 'guest') then
    raise exception 'The owner has to be a member of this workspace' using errcode = 'P0001';
  end if;
  return new;
end; $$;
create trigger trg_goals_check
  before insert or update of owner_id on public.goals
  for each row execute function public.check_goal();

create function public.check_goal_target()
returns trigger language plpgsql security definer
set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.kind = 'number' then new.current_value := new.start_value; end if;
    if new.kind = 'tasks' and num_nonnulls(new.project_id, new.sprint_id) = 0 then
      raise exception 'Choose a project or a sprint' using errcode = 'P0001';
    end if;
  end if;
  -- Only something the person can open themselves: everyone in the workspace
  -- sees how many of its tasks are done.
  if new.project_id is not null
     and (tg_op = 'INSERT' or new.project_id is distinct from old.project_id)
     and not exists (select 1 from projects p
                     where p.id = new.project_id and p.org_id = new.org_id
                       and (auth.uid() is null or can_access_project(p.id))) then
    raise exception 'That project no longer exists' using errcode = 'P0001';
  end if;
  if new.sprint_id is not null
     and (tg_op = 'INSERT' or new.sprint_id is distinct from old.sprint_id)
     and not exists (select 1 from sprints s
                     where s.id = new.sprint_id and s.org_id = new.org_id) then
    raise exception 'That sprint no longer exists' using errcode = 'P0001';
  end if;
  return new;
end; $$;
create trigger trg_goal_targets_check
  before insert or update of project_id, sprint_id on public.goal_targets
  for each row execute function public.check_goal_target();

revoke execute on function public.check_goal()        from public, anon, authenticated;
revoke execute on function public.check_goal_target() from public, anon, authenticated;

-- ------------------------------------------------------------
-- 5. Who may do what: every member, but not guests.
-- ------------------------------------------------------------
create function public.can_use_goal(p_goal uuid, p_org uuid)
returns boolean language sql security definer stable
set search_path = public as $$
  select exists (select 1 from goals g where g.id = p_goal and g.org_id = p_org)
    and has_org_role(p_org, array['owner','admin','member']);
$$;
revoke execute on function public.can_use_goal(uuid, uuid) from public, anon;
grant  execute on function public.can_use_goal(uuid, uuid) to authenticated;

alter table public.goals        enable row level security;
alter table public.goal_targets enable row level security;
alter table public.goal_updates enable row level security;

create policy "goals: read" on public.goals
  for select to authenticated using (has_org_role(org_id, array['owner','admin','member']));
create policy "goals: add" on public.goals
  for insert to authenticated with check (
    created_by = auth.uid() and has_org_role(org_id, array['owner','admin','member']));
create policy "goals: change" on public.goals
  for update to authenticated using (has_org_role(org_id, array['owner','admin','member']));
create policy "goals: remove" on public.goals
  for delete to authenticated using (has_org_role(org_id, array['owner','admin','member']));

create policy "goal targets: read" on public.goal_targets
  for select to authenticated using (has_org_role(org_id, array['owner','admin','member']));
create policy "goal targets: add" on public.goal_targets
  for insert to authenticated with check (can_use_goal(goal_id, org_id));
create policy "goal targets: change" on public.goal_targets
  for update to authenticated using (has_org_role(org_id, array['owner','admin','member']));
create policy "goal targets: remove" on public.goal_targets
  for delete to authenticated using (has_org_role(org_id, array['owner','admin','member']));

create policy "goal updates: read" on public.goal_updates
  for select to authenticated using (has_org_role(org_id, array['owner','admin','member']));
create policy "goal updates: add a note" on public.goal_updates
  for insert to authenticated with check (user_id = auth.uid() and can_use_goal(goal_id, org_id));
create policy "goal updates: remove own note" on public.goal_updates
  for delete to authenticated using (
    user_id = auth.uid() and new_value is null
    and has_org_role(org_id, array['owner','admin','member']));

revoke all on public.goals, public.goal_targets, public.goal_updates from anon, authenticated;
grant select, delete on public.goals, public.goal_targets, public.goal_updates to authenticated;
grant insert (org_id, name, description, owner_id, start_date, due_date) on public.goals to authenticated;
grant update (name, description, owner_id, start_date, due_date, archived_at) on public.goals to authenticated;
grant insert (org_id, goal_id, name, kind, unit, start_value, target_value, project_id, sprint_id)
  on public.goal_targets to authenticated;
grant update (name, unit, start_value, target_value) on public.goal_targets to authenticated;
grant insert (org_id, goal_id, note) on public.goal_updates to authenticated;

-- ------------------------------------------------------------
-- 6. Recording progress: the new number and its history together.
-- ------------------------------------------------------------
create function public.update_goal_target(p_target uuid, p_value numeric, p_note text default null)
returns void language plpgsql security definer
set search_path = public as $$
declare
  t      goal_targets%rowtype;
  v_note text := nullif(btrim(p_note), '');
begin
  select * into t from goal_targets where id = p_target for update;
  if t.id is null or not has_org_role(t.org_id, array['owner','admin','member']) then
    raise exception 'Target not found';
  end if;
  if t.kind = 'tasks' then raise exception 'This target follows its tasks'; end if;
  if p_value is null or p_value in ('NaN', 'Infinity', '-Infinity') then
    raise exception 'Enter a number';
  end if;
  if t.kind = 'check' and p_value not in (0, 1) then
    raise exception 'This target is either done (1) or not (0)';
  end if;
  if p_value = t.current_value and v_note is null then return; end if;
  update goal_targets set current_value = p_value where id = t.id;
  insert into goal_updates (org_id, goal_id, target_id, user_id, old_value, new_value, note)
    values (t.org_id, t.goal_id, t.id, auth.uid(), t.current_value, p_value, v_note);
end; $$;
revoke execute on function public.update_goal_target(uuid, numeric, text) from public, anon;
grant  execute on function public.update_goal_target(uuid, numeric, text) to authenticated;

-- ------------------------------------------------------------
-- 7. Tasks done and in all, for each target that follows tasks. Counts every
-- task, also of private projects, so that everyone sees the same progress. Only
-- the two numbers come out. A finished sprint has its result, because its
-- unfinished tasks moved on. Subtasks aren't counted.
-- ------------------------------------------------------------
create function public.goal_task_counts(p_org uuid)
returns table (target_id uuid, done bigint, total bigint)
language sql stable security definer
set search_path = public as $$
  select g.id,
    case when s.completed_at is not null then (s.result->>'done')::bigint
         else count(t.id) filter (where t.completed_at is not null) end,
    case when s.completed_at is not null then (s.result->>'tasks')::bigint
         else count(t.id) end
  from goal_targets g
  left join sprints s on s.id = g.sprint_id
  left join tasks t on (t.project_id = g.project_id or t.sprint_id = g.sprint_id)
    and t.parent_id is null
    and (t.archived_at is null or t.completed_at is not null)
  where g.org_id = p_org and g.kind = 'tasks'
    and has_org_role(p_org, array['owner','admin','member'])
  group by g.id, s.id;
$$;
revoke execute on function public.goal_task_counts(uuid) from public, anon;
grant  execute on function public.goal_task_counts(uuid) to authenticated;
