-- ============================================================
-- Phase 3: checklists, dependencies, time tracking, custom fields, task
-- templates and recurring tasks. Requires 0023. Safe to apply before or after
-- deploying the matching app version; until then these features are hidden.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Checklists: light to-dos inside a task.
-- ------------------------------------------------------------
create table public.checklist_items (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  task_id    uuid not null references public.tasks(id) on delete cascade,
  title      text not null check (char_length(btrim(title)) between 1 and 500),
  done       boolean not null default false,
  position   numeric not null default 0,
  created_at timestamptz not null default clock_timestamp()
);
create index checklist_items_task_idx on public.checklist_items(task_id, position);

-- True when the task belongs to that workspace. Runs as the caller.
create function public.task_in_org(p_task uuid, p_org uuid)
returns boolean language sql stable
set search_path = public as $$
  select exists (select 1 from tasks t where t.id = p_task and t.org_id = p_org);
$$;
revoke execute on function public.task_in_org(uuid, uuid) from public, anon;
grant  execute on function public.task_in_org(uuid, uuid) to authenticated;

alter table public.checklist_items enable row level security;
create policy "checklist: read" on public.checklist_items
  for select to authenticated using (can_access_task(task_id));
create policy "checklist: add" on public.checklist_items
  for insert to authenticated with check (can_write_task(task_id) and task_in_org(task_id, org_id));
create policy "checklist: change" on public.checklist_items
  for update to authenticated using (can_write_task(task_id)) with check (can_write_task(task_id));
create policy "checklist: remove" on public.checklist_items
  for delete to authenticated using (can_write_task(task_id));
revoke all on public.checklist_items from anon, authenticated;
grant select, insert, delete on public.checklist_items to authenticated;
grant update (title, done, position) on public.checklist_items to authenticated;

-- ------------------------------------------------------------
-- 2. Dependencies: task_id waits for depends_on_id. Both ends must be
-- visible to see the link. Loops are refused.
-- ------------------------------------------------------------
create table public.task_dependencies (
  task_id       uuid not null references public.tasks(id) on delete cascade,
  depends_on_id uuid not null references public.tasks(id) on delete cascade,
  org_id        uuid not null references public.organizations(id) on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (task_id, depends_on_id),
  check (task_id <> depends_on_id)
);
create index task_dependencies_blocker_idx on public.task_dependencies(depends_on_id);

alter table public.task_dependencies enable row level security;
create policy "dependencies: read" on public.task_dependencies
  for select to authenticated using (can_access_task(task_id) and can_access_task(depends_on_id));
create policy "dependencies: add" on public.task_dependencies
  for insert to authenticated with check (
    can_write_task(task_id) and can_access_task(depends_on_id)
    and task_in_org(task_id, org_id) and task_in_org(depends_on_id, org_id));
create policy "dependencies: remove" on public.task_dependencies
  for delete to authenticated using (can_write_task(task_id));
revoke all on public.task_dependencies from anon, authenticated;
grant select, insert, delete on public.task_dependencies to authenticated;

create function public.refuse_dependency_loop()
returns trigger language plpgsql security definer
set search_path = public as $$
begin
  -- One at a time per workspace, so two people can't close a loop together.
  perform pg_advisory_xact_lock(hashtextextended('deps:' || new.org_id, 0));
  if exists (
    with recursive up(id) as (
      select new.depends_on_id
      union
      select d.depends_on_id from task_dependencies d join up on d.task_id = up.id
    )
    select 1 from up where id = new.task_id
  ) then
    raise exception 'These tasks would be waiting for each other' using errcode = 'P0001';
  end if;
  return new;
end; $$;
create trigger trg_dependencies_no_loop
  before insert on public.task_dependencies
  for each row execute function public.refuse_dependency_loop();

-- ------------------------------------------------------------
-- 3. Time tracking. ended_at null = running; one running timer per person.
-- ------------------------------------------------------------
alter table public.tasks
  add column estimate_minutes integer check (estimate_minutes between 1 and 600000);

create table public.time_entries (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  task_id    uuid not null references public.tasks(id) on delete cascade,
  user_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  started_at timestamptz not null default now(),
  ended_at   timestamptz check (ended_at >= started_at),
  note       text check (char_length(note) <= 500),
  created_at timestamptz not null default now()
);
create index time_entries_task_idx on public.time_entries(task_id);
create unique index time_entries_one_running on public.time_entries(user_id) where ended_at is null;

alter table public.time_entries enable row level security;
create policy "time: read" on public.time_entries
  for select to authenticated using (user_id = auth.uid() or can_access_task(task_id));
create policy "time: add own" on public.time_entries
  for insert to authenticated with check (
    user_id = auth.uid() and can_write_task(task_id) and task_in_org(task_id, org_id));
create policy "time: change own, admins any" on public.time_entries
  for update to authenticated using (
    user_id = auth.uid() or (has_org_role(org_id, array['owner','admin']) and can_access_task(task_id)));
create policy "time: remove own, admins any" on public.time_entries
  for delete to authenticated using (
    user_id = auth.uid() or (has_org_role(org_id, array['owner','admin']) and can_access_task(task_id)));
revoke all on public.time_entries from anon, authenticated;
grant select, insert, delete on public.time_entries to authenticated;
grant update (started_at, ended_at, note) on public.time_entries to authenticated;

-- Stops the caller's running timer, if any, and starts one on this task.
create function public.start_timer(p_task uuid)
returns uuid language plpgsql
set search_path = public as $$
declare v_id uuid;
begin
  update time_entries set ended_at = greatest(now(), started_at)
    where user_id = auth.uid() and ended_at is null;
  insert into time_entries (org_id, task_id)
    select org_id, id from tasks where id = p_task
    returning id into v_id;
  if v_id is null then raise exception 'Task not found'; end if;
  return v_id;
end; $$;
revoke execute on function public.start_timer(uuid) from public, anon;
grant  execute on function public.start_timer(uuid) to authenticated;

-- ------------------------------------------------------------
-- 4. Custom fields. project_id null = every project (managed by admins).
-- Options are [{"id","name","color"}]; values store option ids.
-- ------------------------------------------------------------
create table public.custom_fields (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 60),
  type       text not null check (type in
               ('text','number','date','checkbox','url','select','multi_select')),
  options    jsonb not null default '[]'::jsonb
             check (jsonb_typeof(options) = 'array' and octet_length(options::text) <= 32768),
  position   numeric not null default 0,
  created_at timestamptz not null default now()
);
create unique index custom_fields_name_idx on public.custom_fields
  (org_id, coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(name)));

alter table public.custom_fields enable row level security;
create policy "fields: read" on public.custom_fields
  for select to authenticated using (
    case when project_id is null then is_org_member(org_id) else can_access_project(project_id) end);
create policy "fields: add" on public.custom_fields
  for insert to authenticated with check (
    case when project_id is null then has_org_role(org_id, array['owner','admin'])
         else can_write_project(project_id)
              and exists (select 1 from public.projects p
                          where p.id = custom_fields.project_id and p.org_id = custom_fields.org_id) end);
create policy "fields: change" on public.custom_fields
  for update to authenticated using (
    case when project_id is null then has_org_role(org_id, array['owner','admin'])
         else can_write_project(project_id) end);
create policy "fields: remove" on public.custom_fields
  for delete to authenticated using (
    case when project_id is null then has_org_role(org_id, array['owner','admin'])
         else can_write_project(project_id) end);
revoke all on public.custom_fields from anon, authenticated;
grant select, insert, delete on public.custom_fields to authenticated;
grant update (name, options, position) on public.custom_fields to authenticated;

create table public.custom_field_values (
  task_id  uuid not null references public.tasks(id) on delete cascade,
  field_id uuid not null references public.custom_fields(id) on delete cascade,
  org_id   uuid not null references public.organizations(id) on delete cascade,
  value    jsonb not null,
  primary key (task_id, field_id)
);
create index custom_field_values_field_idx on public.custom_field_values(field_id);

alter table public.custom_field_values enable row level security;
create policy "field values: read" on public.custom_field_values
  for select to authenticated using (can_access_task(task_id));
create policy "field values: add" on public.custom_field_values
  for insert to authenticated with check (can_write_task(task_id) and task_in_org(task_id, org_id));
create policy "field values: change" on public.custom_field_values
  for update to authenticated using (can_write_task(task_id))
  with check (can_write_task(task_id) and task_in_org(task_id, org_id));
create policy "field values: remove" on public.custom_field_values
  for delete to authenticated using (can_write_task(task_id));
revoke all on public.custom_field_values from anon, authenticated;
grant select, insert, update, delete on public.custom_field_values to authenticated;

-- Whether a value suits a field, and the field a project.
create function public.custom_value_ok(p_field uuid, p_project uuid, p_value jsonb)
returns boolean language plpgsql stable
set search_path = public as $$
declare
  f custom_fields%rowtype;
  v text := p_value #>> '{}';
begin
  select cf.* into f from custom_fields cf join projects p on p.id = p_project
    where cf.id = p_field and cf.org_id = p.org_id
      and (cf.project_id is null or cf.project_id = p_project);
  if f.id is null then return false; end if;
  case f.type
    when 'number'   then return jsonb_typeof(p_value) = 'number';
    when 'checkbox' then return jsonb_typeof(p_value) = 'boolean';
    when 'text'     then return jsonb_typeof(p_value) = 'string' and char_length(v) between 1 and 5000;
    when 'url'      then return jsonb_typeof(p_value) = 'string' and v ~* '^https?://\S+$'
                                and char_length(v) <= 2000;
    when 'date'     then
      if jsonb_typeof(p_value) <> 'string' or v !~ '^\d{4}-\d{2}-\d{2}$' then return false; end if;
      begin
        perform v::date;
        return true;
      exception when others then return false;
      end;
    when 'select'   then
      return jsonb_typeof(p_value) = 'string'
        and exists (select 1 from jsonb_array_elements(f.options) o where o->>'id' = v);
    when 'multi_select' then
      if jsonb_typeof(p_value) <> 'array' then return false; end if;
      return jsonb_array_length(p_value) between 1 and 100
        and not exists (
          select 1 from jsonb_array_elements(p_value) x
          where jsonb_typeof(x) <> 'string'
             or not exists (select 1 from jsonb_array_elements(f.options) o
                            where o->>'id' = x #>> '{}'));
  end case;
  return false;
end; $$;
revoke execute on function public.custom_value_ok(uuid, uuid, jsonb) from public, anon;
grant  execute on function public.custom_value_ok(uuid, uuid, jsonb) to authenticated;

create function public.check_custom_value()
returns trigger language plpgsql security definer
set search_path = public as $$
begin
  if not custom_value_ok(new.field_id, (select project_id from tasks where id = new.task_id), new.value) then
    raise exception 'That value does not fit this field' using errcode = 'P0001';
  end if;
  return new;
end; $$;
create trigger trg_custom_values_check
  before insert or update on public.custom_field_values
  for each row execute function public.check_custom_value();

-- ------------------------------------------------------------
-- 5. Copying a task: a snapshot, and a task made from one. Used by templates
-- and recurring tasks. Dates are stored as days from a base day. Both run as
-- the caller, so RLS decides what can be read and created.
-- ------------------------------------------------------------
create function public.task_snapshot(p_task uuid, p_base date)
returns jsonb language sql stable
set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'title', t.title, 'type', t.type, 'priority', t.priority, 'estimate', t.estimate_minutes,
    'start', t.start_date - p_base,
    'due', (t.due_date at time zone 'UTC')::date - p_base,
    'assignees', (select jsonb_agg(a.user_id order by a.assigned_at, a.user_id)
                  from task_assignees a where a.task_id = t.id),
    'labels', (select jsonb_agg(l.label_id) from task_labels l where l.task_id = t.id),
    'checklist', (select jsonb_agg(c.title order by c.position, c.created_at)
                  from checklist_items c where c.task_id = t.id)
  -- The rest keeps its nulls: rich text may contain them.
  )) || jsonb_build_object(
    'description', t.description,
    'subtasks', coalesce((select jsonb_agg(task_snapshot(s.id, p_base) order by s.position, s.created_at)
                          from tasks s where s.parent_id = t.id and s.archived_at is null), '[]'::jsonb),
    'fields', coalesce((select jsonb_object_agg(v.field_id, v.value)
                        from custom_field_values v where v.task_id = t.id), '{}'::jsonb))
  from tasks t where t.id = p_task;
$$;

create function public.task_from_snapshot(
  p_snap jsonb, p_project uuid, p_parent uuid, p_status uuid, p_base date, p_creator uuid
)
returns uuid language plpgsql
set search_path = public as $$
declare
  v_id     uuid := gen_random_uuid();
  v_org    uuid;
  v_people uuid[];
  v_pos    numeric;
  s        jsonb;
begin
  select org_id into v_org from projects where id = p_project;
  if v_org is null then raise exception 'Project not found'; end if;
  if p_status is not null and not exists
     (select 1 from task_statuses where id = p_status and project_id = p_project) then
    raise exception 'That column belongs to another project';
  end if;

  -- Only people still in the workspace.
  select array_agg(m.user_id order by x.n) into v_people
    from jsonb_array_elements_text(p_snap->'assignees') with ordinality x(id, n)
    join organization_members m on m.org_id = v_org and m.user_id = x.id::uuid;
  select coalesce(max(position), 0) + 1000 into v_pos from tasks
    where case when p_parent is null
          then parent_id is null and project_id = p_project and status_id is not distinct from p_status
          else parent_id = p_parent end;

  insert into tasks (id, org_id, project_id, parent_id, status_id, title, description, type,
                     priority, estimate_minutes, assignee_id, start_date, due_date, position, created_by)
  values (v_id, v_org, p_project, p_parent, p_status, p_snap->>'title',
          nullif(p_snap->'description', 'null'::jsonb),
          coalesce(p_snap->>'type', 'task'),
          coalesce(p_snap->>'priority', 'none')::task_priority,
          (p_snap->>'estimate')::int, v_people[1],
          p_base + (p_snap->>'start')::int,
          (p_base + (p_snap->>'due')::int)::timestamp at time zone 'UTC',
          v_pos, p_creator);

  insert into task_assignees (task_id, user_id, org_id)
    select v_id, u, v_org from unnest(v_people[2:]) u on conflict do nothing;
  insert into task_labels (task_id, label_id, org_id)
    select v_id, l.id, v_org from jsonb_array_elements_text(p_snap->'labels') x
    join labels l on l.id = x::uuid and l.org_id = v_org on conflict do nothing;
  insert into checklist_items (org_id, task_id, title, position)
    select v_org, v_id, x.title, x.n * 1000
    from jsonb_array_elements_text(p_snap->'checklist') with ordinality x(title, n);
  insert into custom_field_values (task_id, field_id, org_id, value)
    select v_id, x.key::uuid, v_org, x.value from jsonb_each(p_snap->'fields') x
    where custom_value_ok(x.key::uuid, p_project, x.value);

  for s in select * from jsonb_array_elements(p_snap->'subtasks') loop
    perform task_from_snapshot(s, p_project, v_id, p_status, p_base, p_creator);
  end loop;
  return v_id;
end; $$;
revoke execute on function public.task_snapshot(uuid, date) from public, anon;
revoke execute on function public.task_from_snapshot(jsonb, uuid, uuid, uuid, date, uuid) from public, anon;
grant  execute on function public.task_snapshot(uuid, date) to authenticated;
grant  execute on function public.task_from_snapshot(jsonb, uuid, uuid, uuid, date, uuid) to authenticated;

-- ------------------------------------------------------------
-- 6. Task templates. project_id null = offered in every project.
-- ------------------------------------------------------------
create table public.task_templates (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  content    jsonb not null
             check (jsonb_typeof(content) = 'object' and octet_length(content::text) <= 1048576),
  has_dates  boolean not null default false,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index task_templates_org_idx on public.task_templates(org_id);

alter table public.task_templates enable row level security;
create policy "templates: read" on public.task_templates
  for select to authenticated using (
    case when project_id is null then is_org_member(org_id) else can_access_project(project_id) end);
create policy "templates: add" on public.task_templates
  for insert to authenticated with check (
    created_by = auth.uid()
    and case when project_id is null then has_org_role(org_id, array['owner','admin','member'])
             else can_write_project(project_id)
                  and exists (select 1 from public.projects p
                              where p.id = task_templates.project_id and p.org_id = task_templates.org_id) end);
create policy "templates: remove own, admins any" on public.task_templates
  for delete to authenticated using (
    (created_by = auth.uid() or has_org_role(org_id, array['owner','admin']))
    and case when project_id is null then is_org_member(org_id) else can_access_project(project_id) end);
revoke all on public.task_templates from anon, authenticated;
grant select, insert, delete on public.task_templates to authenticated;

create function public.save_task_template(p_task uuid, p_name text, p_everywhere boolean)
returns uuid language plpgsql
set search_path = public as $$
declare
  t      tasks%rowtype;
  v_base date;
  v_id   uuid := gen_random_uuid();
begin
  select * into t from tasks where id = p_task;
  if t.id is null then raise exception 'Task not found'; end if;
  -- Day one of the template is the earliest date in the task or its subtasks.
  with recursive tree as (
    select * from tasks where id = p_task
    union all
    select c.* from tasks c join tree on c.parent_id = tree.id where c.archived_at is null
  )
  select min(least(start_date, (due_date at time zone 'UTC')::date)) into v_base from tree;
  insert into task_templates (id, org_id, project_id, name, content, has_dates)
  values (v_id, t.org_id, case when p_everywhere then null else t.project_id end, btrim(p_name),
          task_snapshot(p_task, v_base), v_base is not null);
  return v_id;
end; $$;

create function public.create_task_from_template(
  p_template uuid, p_project uuid, p_status uuid, p_title text default null, p_start date default null
)
returns uuid language plpgsql
set search_path = public as $$
declare tpl task_templates%rowtype;
begin
  select * into tpl from task_templates where id = p_template
    and (project_id is null or project_id = p_project)
    and org_id = (select org_id from projects where id = p_project);
  if tpl.id is null then raise exception 'Template not found'; end if;
  return task_from_snapshot(
    case when btrim(coalesce(p_title, '')) = '' then tpl.content
         else jsonb_set(tpl.content, '{title}', to_jsonb(btrim(p_title))) end,
    p_project, null, p_status, p_start, auth.uid());
end; $$;
revoke execute on function public.save_task_template(uuid, text, boolean) from public, anon;
revoke execute on function public.create_task_from_template(uuid, uuid, uuid, text, date) from public, anon;
grant  execute on function public.save_task_template(uuid, text, boolean) to authenticated;
grant  execute on function public.create_task_from_template(uuid, uuid, uuid, text, date) to authenticated;

-- ------------------------------------------------------------
-- 7. Recurring tasks. Finishing the task creates the next one, in the same
-- transaction and however it was finished; the rule moves on to the new task.
-- ------------------------------------------------------------
create table public.task_recurrences (
  task_id         uuid primary key references public.tasks(id) on delete cascade,
  org_id          uuid not null references public.organizations(id) on delete cascade,
  unit            text not null check (unit in ('day','week','month','year')),
  every           integer not null default 1 check (every between 1 and 365),
  -- ISO days (1 = Monday), for weekly rules. Empty = same weekday as before.
  weekdays        integer[] not null default '{}' check (weekdays <@ array[1,2,3,4,5,6,7]),
  -- Count from the day it was finished instead of from its due date.
  from_completion boolean not null default false,
  until           date,
  -- Kept by the trigger, so the 31st survives a short month.
  month_day       integer
);

alter table public.task_recurrences enable row level security;
create policy "recurrence: read" on public.task_recurrences
  for select to authenticated using (can_access_task(task_id));
create policy "recurrence: add" on public.task_recurrences
  for insert to authenticated with check (
    can_write_task(task_id)
    and exists (select 1 from public.tasks t where t.id = task_recurrences.task_id
                and t.org_id = task_recurrences.org_id and t.parent_id is null));
create policy "recurrence: change" on public.task_recurrences
  for update to authenticated using (can_write_task(task_id)) with check (can_write_task(task_id));
create policy "recurrence: remove" on public.task_recurrences
  for delete to authenticated using (can_write_task(task_id));
revoke all on public.task_recurrences from anon, authenticated;
grant select, insert, delete on public.task_recurrences to authenticated;
grant update (unit, every, weekdays, from_completion, until) on public.task_recurrences to authenticated;

create function public.next_occurrence(
  p_from date, p_unit text, p_every integer, p_weekdays integer[], p_month_day integer
)
returns date language plpgsql immutable
set search_path = public as $$
declare
  v_first date;
begin
  if p_unit = 'day' then return p_from + p_every; end if;
  if p_unit = 'week' then
    if cardinality(p_weekdays) = 0 then return p_from + 7 * p_every; end if;
    return (select min(d) from (select p_from + i as d from generate_series(1, 7 * p_every + 7) i) x
            where extract(isodow from d)::int = any(p_weekdays)
              and ((date_trunc('week', d)::date - date_trunc('week', p_from)::date) / 7) % p_every = 0);
  end if;
  v_first := (date_trunc('month', p_from)
              + make_interval(months => p_every * case p_unit when 'year' then 12 else 1 end))::date;
  return v_first - 1 + least(
    coalesce(p_month_day, extract(day from p_from)::int),
    extract(day from v_first + interval '1 month' - interval '1 day')::int);
end; $$;

create function public.repeat_finished_task()
returns trigger language plpgsql security definer
set search_path = public as $$
declare
  r       task_recurrences%rowtype;
  v_zone  text;
  v_today date := (now() at time zone 'UTC')::date;
  v_base  date;
  v_from  date;
  v_day   integer;
  v_next  date;
  v_open  uuid;
  v_new   uuid;
begin
  if new.archived_at is not null
     or not exists (select 1 from task_statuses where id = new.status_id and category = 'done')
     or exists (select 1 from task_statuses where id = old.status_id and category = 'done') then
    return null;
  end if;
  select * into r from task_recurrences where task_id = new.id for update;
  if r.task_id is null then return null; end if;

  -- "Today" for the person finishing it.
  select timezone into v_zone from profiles where id = auth.uid();
  begin
    v_today := (now() at time zone coalesce(nullif(v_zone, ''), 'UTC'))::date;
  exception when others then null; -- unknown timezone: UTC
  end;

  v_base := coalesce((new.due_date at time zone 'UTC')::date, new.start_date, v_today);
  v_from := case when r.from_completion then v_today else v_base end;
  v_day  := extract(day from v_from)::int;
  -- 28 Feb may stand for the 31st, unless someone moved the date since.
  if r.month_day > v_day
     and extract(month from v_from + 1) <> extract(month from v_from) then
    v_day := r.month_day;
  end if;

  v_next := next_occurrence(v_from, r.unit, r.every, r.weekdays, v_day);
  -- Finished late: skip the dates that have already gone by.
  while v_next < v_today loop
    v_next := next_occurrence(v_next, r.unit, r.every, r.weekdays, v_day);
  end loop;
  if v_next > r.until then
    delete from task_recurrences where task_id = new.id;
    return null;
  end if;

  select id into v_open from task_statuses
    where project_id = new.project_id and category <> 'done'
    order by (category = 'todo') desc, position limit 1;
  v_new := task_from_snapshot(task_snapshot(new.id, v_base), new.project_id, null, v_open,
                              v_next, new.created_by);
  if new.due_date is null and new.start_date is null then
    update tasks set due_date = v_next::timestamp at time zone 'UTC' where id = v_new;
  end if;
  update task_recurrences set task_id = v_new, month_day = v_day where task_id = new.id;
  insert into activity_log (org_id, task_id, actor_id, action, meta) values
    (new.org_id, new.id, auth.uid(), 'repeated', jsonb_build_object('next_task_id', v_new)),
    (new.org_id, v_new, auth.uid(), 'created', jsonb_build_object('repeats_task_id', new.id));
  return null;
end; $$;
create trigger trg_tasks_repeat
  after update of status_id on public.tasks
  for each row when (old.status_id is distinct from new.status_id)
  execute function public.repeat_finished_task();

-- ------------------------------------------------------------
-- 8. A change to any of these counts as a change to the task: updated_at
-- moves, and everyone with the project open sees it live.
-- ------------------------------------------------------------
create function public.touch_parent_task()
returns trigger language plpgsql security definer
set search_path = public as $$
begin
  if tg_op <> 'INSERT' then
    update tasks set updated_at = now() where id = old.task_id;
  end if;
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and new.task_id <> old.task_id) then
    update tasks set updated_at = now() where id = new.task_id;
  end if;
  return null;
end; $$;
create trigger trg_checklist_touch after insert or update or delete on public.checklist_items
  for each row execute function public.touch_parent_task();
create trigger trg_dependencies_touch after insert or delete on public.task_dependencies
  for each row execute function public.touch_parent_task();
create trigger trg_time_touch after insert or update or delete on public.time_entries
  for each row execute function public.touch_parent_task();
create trigger trg_custom_values_touch after insert or update or delete on public.custom_field_values
  for each row execute function public.touch_parent_task();
create trigger trg_recurrences_touch after insert or update or delete on public.task_recurrences
  for each row execute function public.touch_parent_task();

revoke execute on function public.refuse_dependency_loop() from public, anon, authenticated;
revoke execute on function public.check_custom_value()     from public, anon, authenticated;
revoke execute on function public.repeat_finished_task()   from public, anon, authenticated;
revoke execute on function public.touch_parent_task()      from public, anon, authenticated;
revoke execute on function public.next_occurrence(date, text, integer, integer[], integer)
  from public, anon, authenticated;

-- ------------------------------------------------------------
-- 9. What cards and lists show about each task, in one read.
-- ------------------------------------------------------------
create view public.task_extras with (security_invoker = true) as
select
  t.id as task_id, t.org_id, t.project_id, t.estimate_minutes,
  coalesce((select jsonb_object_agg(v.field_id, v.value)
            from public.custom_field_values v where v.task_id = t.id), '{}'::jsonb) as fields,
  (select count(*)::int from public.checklist_items c where c.task_id = t.id) as checklist_total,
  (select count(*)::int from public.checklist_items c where c.task_id = t.id and c.done) as checklist_done,
  (select count(*)::int from public.task_dependencies d
     join public.tasks b on b.id = d.depends_on_id
     left join public.task_statuses s on s.id = b.status_id
     where d.task_id = t.id and b.archived_at is null
       and s.category is distinct from 'done') as waiting_on,
  exists (select 1 from public.task_recurrences r where r.task_id = t.id) as repeats,
  coalesce((select sum(extract(epoch from e.ended_at - e.started_at))::bigint
            from public.time_entries e where e.task_id = t.id and e.ended_at is not null), 0) as tracked_seconds
from public.tasks t;
revoke all on public.task_extras from anon, authenticated;
grant select on public.task_extras to authenticated;
