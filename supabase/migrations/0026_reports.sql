-- ============================================================
-- Reports: when each task was finished, and one function that adds everything
-- up. Requires 0024. Safe to apply before or after deploying the matching app
-- version; until then the Reports page says it isn't set up.
-- ============================================================

-- ------------------------------------------------------------
-- 1. completed_at: set when a task enters a "done" column, cleared when it
-- leaves. Kept by the database, so nobody can write it by hand.
-- ------------------------------------------------------------
alter table public.tasks add column completed_at timestamptz;

-- Tasks finished before today: when they last changed column, as far as the
-- activity log knows, otherwise their last change. updated_at stays as it is.
alter table public.tasks disable trigger trg_tasks_touch;
update public.tasks t
set completed_at = greatest(t.created_at, coalesce(
  (select max(a.created_at) from public.activity_log a
   where a.task_id = t.id
     and a.action in ('status_changed', 'updated_status_id', 'automation_set_status')),
  t.updated_at))
where exists (select 1 from public.task_statuses s
              where s.id = t.status_id and s.category = 'done');
alter table public.tasks enable trigger trg_tasks_touch;

create function public.track_completion()
returns trigger language plpgsql security definer
set search_path = public as $$
begin
  if not exists (select 1 from task_statuses where id = new.status_id and category = 'done') then
    new.completed_at := null;
  elsif tg_op = 'UPDATE' and old.completed_at is not null then
    new.completed_at := old.completed_at; -- from one done column to another
  else
    new.completed_at := now();
  end if;
  return new;
end; $$;
create trigger trg_tasks_completion
  before insert or update of status_id, completed_at on public.tasks
  for each row execute function public.track_completion();

-- A column that becomes "done", or stops being it, takes its tasks along.
create function public.recheck_completion()
returns trigger language plpgsql security definer
set search_path = public as $$
begin
  update tasks set completed_at = completed_at where status_id = new.id;
  return null;
end; $$;
create trigger trg_statuses_completion
  after update of category on public.task_statuses
  for each row when ((old.category = 'done') is distinct from (new.category = 'done'))
  execute function public.recheck_completion();

revoke execute on function public.track_completion()   from public, anon, authenticated;
revoke execute on function public.recheck_completion() from public, anon, authenticated;

create index time_entries_org_started_idx on public.time_entries(org_id, started_at);

-- ------------------------------------------------------------
-- 2. The report. Runs as the caller, so RLS decides what is counted.
--   * "Open" and "overdue" are as of now; everything else is in the period,
--     whose days are the caller's (p_zone).
--   * Subtasks count as tasks. Archived tasks aren't open, but still count as
--     finished. Projects in the archive have no open tasks.
--   * p_person: tasks assigned to them, and time they tracked themselves.
--   * A stretch of time belongs to the day it started. Running timers wait.
-- ------------------------------------------------------------
create function public.workspace_report(
  p_org uuid, p_from date, p_to date, p_zone text default 'UTC',
  p_project uuid default null, p_person uuid default null
)
returns jsonb language plpgsql stable
set search_path = public as $$
declare
  v_days  integer := p_to - p_from + 1;
  v_start timestamptz;
  v_end   timestamptz;
  v_prev  timestamptz;
  v_today date;
  v_out   jsonb;
begin
  if v_days is null or v_days < 1 or v_days > 366 then
    raise exception 'Choose a period of 1 to 366 days';
  end if;
  if not exists (select 1 from pg_timezone_names where name = p_zone) then
    raise exception 'Unknown timezone';
  end if;
  v_start := p_from::timestamp at time zone p_zone;
  v_end   := (p_to + 1)::timestamp at time zone p_zone;
  v_prev  := (p_from - v_days)::timestamp at time zone p_zone;
  v_today := (now() at time zone p_zone)::date;

  with t as materialized (
    select t.id, t.project_id, t.created_at, t.completed_at,
      (t.completed_at is null and t.archived_at is null and not p.archived) as is_open,
      coalesce((t.due_date at time zone 'UTC')::date < v_today, false) as late
    from tasks t join projects p on p.id = t.project_id
    where t.org_id = p_org
      and (p_project is null or t.project_id = p_project)
      and (p_person is null or exists
           (select 1 from task_assignees a where a.task_id = t.id and a.user_id = p_person))
      -- Nothing else can count.
      and (t.completed_at is null or t.completed_at >= v_prev or t.created_at >= v_prev)
  ),
  e as materialized (
    select e.user_id, e.task_id, t.project_id, e.started_at,
      extract(epoch from e.ended_at - e.started_at) as secs
    from time_entries e join tasks t on t.id = e.task_id
    where e.org_id = p_org and e.ended_at is not null
      and e.started_at >= v_prev and e.started_at < v_end
      and (p_project is null or t.project_id = p_project)
      and (p_person is null or e.user_id = p_person)
  ),
  now_e as (select * from e where started_at >= v_start),
  person_tasks as (
    select a.user_id,
      count(*) filter (where t.is_open) as open,
      count(*) filter (where t.is_open and t.late) as overdue,
      count(*) filter (where t.completed_at >= v_start and t.completed_at < v_end) as completed
    from t left join task_assignees a on a.task_id = t.id
    where p_person is null or a.user_id = p_person
    group by a.user_id
  ),
  person_time as (select user_id, sum(secs) as secs from now_e group by user_id),
  project_tasks as (
    select project_id,
      count(*) filter (where is_open) as open,
      count(*) filter (where is_open and late) as overdue,
      count(*) filter (where completed_at >= v_start and completed_at < v_end) as completed
    from t group by project_id
  ),
  project_time as (select project_id, sum(secs) as secs from now_e group by project_id),
  top_tasks as (
    select task_id, sum(secs) as secs from now_e group by task_id order by 2 desc, 1 limit 50
  )
  select jsonb_build_object(
    'totals', (
      select jsonb_build_object(
        'open', count(*) filter (where is_open),
        'overdue', count(*) filter (where is_open and late),
        'created', count(*) filter (where created_at >= v_start and created_at < v_end),
        'completed', count(*) filter (where completed_at >= v_start and completed_at < v_end),
        'previous_created', count(*) filter (where created_at >= v_prev and created_at < v_start),
        'previous_completed', count(*) filter (where completed_at >= v_prev and completed_at < v_start))
      from t) || (
      select jsonb_build_object(
        'seconds', coalesce(sum(secs) filter (where started_at >= v_start), 0)::bigint,
        'previous_seconds', coalesce(sum(secs) filter (where started_at < v_start), 0)::bigint)
      from e),
    'days', (
      select jsonb_agg(jsonb_build_object(
        'day', d.day, 'created', coalesce(c.n, 0), 'completed', coalesce(f.n, 0),
        'seconds', coalesce(s.n, 0)) order by d.day)
      from (select p_from + i as day from generate_series(0, v_days - 1) i) d
      left join (select (created_at at time zone p_zone)::date as day, count(*) as n from t
                 where created_at >= v_start and created_at < v_end group by 1) c using (day)
      left join (select (completed_at at time zone p_zone)::date as day, count(*) as n from t
                 where completed_at >= v_start and completed_at < v_end group by 1) f using (day)
      left join (select (started_at at time zone p_zone)::date as day, sum(secs)::bigint as n
                 from now_e group by 1) s using (day)),
    -- user_id null: tasks nobody is assigned to.
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', coalesce(k.user_id, m.user_id), 'open', coalesce(k.open, 0),
        'overdue', coalesce(k.overdue, 0), 'completed', coalesce(k.completed, 0),
        'seconds', coalesce(m.secs, 0)::bigint))
      from person_tasks k full join person_time m on m.user_id = k.user_id
      where k.open > 0 or k.completed > 0 or m.secs > 0), '[]'::jsonb),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object(
        'project_id', coalesce(k.project_id, m.project_id), 'open', coalesce(k.open, 0),
        'overdue', coalesce(k.overdue, 0), 'completed', coalesce(k.completed, 0),
        'seconds', coalesce(m.secs, 0)::bigint))
      from project_tasks k full join project_time m on m.project_id = k.project_id
      where k.open > 0 or k.completed > 0 or m.secs > 0), '[]'::jsonb),
    'timesheet', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', user_id, 'day', day, 'seconds', n) order by day)
      from (select user_id, (started_at at time zone p_zone)::date as day, sum(secs)::bigint as n
            from now_e group by 1, 2) x), '[]'::jsonb),
    'tasks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'task_id', k.id, 'title', k.title, 'project_id', k.project_id,
        'seconds', x.secs::bigint, 'estimate_minutes', k.estimate_minutes,
        'total_seconds', (select sum(extract(epoch from z.ended_at - z.started_at))::bigint
                          from time_entries z where z.task_id = k.id and z.ended_at is not null))
        order by x.secs desc, k.id)
      from top_tasks x join tasks k on k.id = x.task_id), '[]'::jsonb)
  ) into v_out;
  return v_out;
end; $$;
revoke execute on function public.workspace_report(uuid, date, date, text, uuid, uuid) from public, anon;
grant  execute on function public.workspace_report(uuid, date, date, text, uuid, uuid) to authenticated;
