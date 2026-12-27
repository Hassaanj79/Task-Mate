-- ============================================================
-- CRM lead routing, workflows, reports, dashboards, targets and performance.
-- Requires 0031 and 0032. Safe to apply before or after deploying the matching
-- app version; until it is applied, those screens say they aren't set up.
--
-- Workflows run in the database: right away when a record is added or changed,
-- and every five minutes (pg_cron) for what has to wait. They work whether or
-- not anyone has the app open. Records brought over from elsewhere (with a
-- hubspot_id or their own created_at) never start one.
-- ============================================================

-- ------------------------------------------------------------
-- 1. What records can be filtered, grouped and measured by. Workflows, routing
-- and reports all use these, so the same condition means the same everywhere.
-- These only build text: fields come from the list below, values are quoted.
-- Keep the list in step with lib/crm/query.ts.
-- ------------------------------------------------------------
create function public.crm_field(p_source text, p_field text, out expr text, out kind text)
language plpgsql immutable set search_path = public as $$
begin
  if p_field like 'p:_%' and p_source <> 'activity' then
    expr := format('(d.properties->>%L)', substr(p_field, 3)); kind := 'prop'; return;
  elsif p_field like 'company:p:_%' and p_source in ('contact','lead','deal') then
    expr := format('(c.properties->>%L)', substr(p_field, 11)); kind := 'prop'; return;
  elsif p_field ~ '^company:(name|domain|city|state|zip|country|industry|lifecycle)$' and p_source <> 'company' then
    expr := 'c.' || substr(p_field, 9); kind := 'text'; return;
  end if;
  select f.e, f.k into expr, kind from (values
    ('*', 'owner_id', 'd.owner_id', 'id'),
    ('*', 'created_by', 'd.created_by', 'id'),
    ('*', 'created_at', 'd.created_at', 'time'),
    ('*', 'updated_at', 'd.updated_at', 'time'),

    ('deal', 'name', 'd.name', 'text'),
    ('deal', 'pipeline_id', 'd.pipeline_id', 'id'),
    ('deal', 'stage_id', 'd.stage_id', 'id'),
    ('deal', 'stage_kind', 's.kind', 'text'),
    ('deal', 'amount', 'd.amount', 'num'),
    ('deal', 'weighted', '(d.amount * s.probability / 100)', 'num'),
    ('deal', 'close_date', 'd.close_date', 'date'),
    ('deal', 'closed_at', 'd.closed_at', 'time'),
    ('deal', 'stage_entered_at', 'd.stage_entered_at', 'time'),
    ('deal', 'days_in_stage', '(extract(epoch from now() - d.stage_entered_at) / 86400)', 'num'),
    ('deal', 'days_to_close', '(extract(epoch from d.closed_at - d.created_at) / 86400)', 'num'),
    ('deal', 'lost_reason', 'd.lost_reason', 'text'),
    ('deal', 'description', 'd.description', 'text'),
    ('deal', 'last_activity', '(select max(x.happened_at) from crm_activities x where x.org_id = d.org_id and x.deal_id = d.id and x.type <> ''task'' and x.happened_at <= now())', 'time'),

    ('contact', 'name', 'd.name', 'text'),
    ('contact', 'email', 'd.email', 'text'),
    ('contact', 'phone', 'd.phone', 'text'),
    ('contact', 'job_title', 'd.job_title', 'text'),
    ('contact', 'description', 'd.description', 'text'),
    ('contact', 'lifecycle', 'd.lifecycle', 'text'),
    ('contact', 'last_activity', '(select max(x.happened_at) from crm_activities x where x.org_id = d.org_id and x.contact_id = d.id and x.type <> ''task'' and x.happened_at <= now())', 'time'),
    ('contact', 'response_hours', '(select extract(epoch from min(x.happened_at) - d.created_at) / 3600 from crm_activities x where x.org_id = d.org_id and x.contact_id = d.id and x.type in (''call'',''email'',''meeting'') and x.happened_at between d.created_at and now())', 'num'),

    ('company', 'name', 'd.name', 'text'),
    ('company', 'domain', 'd.domain', 'text'),
    ('company', 'phone', 'd.phone', 'text'),
    ('company', 'city', 'd.city', 'text'),
    ('company', 'state', 'd.state', 'text'),
    ('company', 'zip', 'd.zip', 'text'),
    ('company', 'country', 'd.country', 'text'),
    ('company', 'industry', 'd.industry', 'text'),
    ('company', 'description', 'd.description', 'text'),
    ('company', 'lifecycle', 'd.lifecycle', 'text'),
    ('company', 'last_activity', '(select max(x.happened_at) from crm_activities x where x.org_id = d.org_id and x.company_id = d.id and x.type <> ''task'' and x.happened_at <= now())', 'time'),

    ('activity', 'type', 'd.type', 'text'),
    ('activity', 'subject', 'd.subject', 'text'),
    ('activity', 'happened_at', 'd.happened_at', 'time'),
    ('activity', 'due_date', 'd.due_date', 'date'),
    ('activity', 'done_at', 'd.done_at', 'time'),
    -- Whoever did it: its owner, or else who logged it.
    ('activity', 'person', 'coalesce(d.owner_id, d.created_by)', 'id'),
    ('activity', 'state', '(case when d.type <> ''task'' then null when d.done_at is not null then ''done'' when d.due_date < current_date then ''late'' else ''open'' end)', 'text')
  ) f(s, n, e, k)
  where f.n = p_field and f.s in ('*', case p_source when 'lead' then 'contact' else p_source end);
  if expr is null then raise exception 'There is no field "%" here', p_field using errcode = 'P0001'; end if;
end; $$;

create function public.crm_from(p_source text)
returns text language plpgsql immutable set search_path = public as $$
begin
  return case p_source
    when 'deal' then 'crm_deals d join crm_stages s on s.id = d.stage_id
      left join crm_companies c on c.org_id = d.org_id and c.id = d.company_id'
    when 'contact' then 'crm_contacts d left join crm_companies c on c.org_id = d.org_id and c.id = d.company_id'
    when 'lead' then 'crm_contacts d left join crm_companies c on c.org_id = d.org_id and c.id = d.company_id'
    when 'company' then 'crm_companies d'
    when 'activity' then 'crm_activities d left join crm_companies c on c.org_id = d.org_id and c.id = d.company_id'
    end;
end; $$;

-- The field as a day or as a number, or null when it isn't one.
create function public.crm_as_day(p_expr text, p_kind text, p_tz text)
returns text language sql immutable set search_path = public as $$
  select case p_kind
    when 'date' then p_expr
    when 'time' then format('((%s) at time zone %L)::date', p_expr, p_tz)
    when 'prop' then format('(case when %1$s ~ ''^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|1\d|2[0-8])'' then left(%1$s, 10)::date end)', p_expr)
    else 'null::date' end;
$$;
create function public.crm_as_number(p_expr text, p_kind text)
returns text language sql immutable set search_path = public as $$
  select case p_kind
    when 'num' then p_expr
    when 'prop' then format('(case when %1$s ~ ''^-?\d{1,15}(\.\d{1,10})?$'' then (%1$s)::numeric end)', p_expr)
    else 'null::numeric' end;
$$;

-- {"match": "all"|"any", "rules": [{"field", "op", "value"}]} as SQL.
create function public.crm_where(p_source text, p_conditions jsonb, p_tz text default 'UTC')
returns text language plpgsql stable set search_path = public as $$
declare
  r jsonb; f record; v text; vals text[]; dday text; today text; part text; parts text[] := '{}';
begin
  if jsonb_typeof(p_conditions->'rules') is distinct from 'array' then return 'true'; end if;
  if jsonb_array_length(p_conditions->'rules') > 30 then
    raise exception 'At most 30 conditions' using errcode = 'P0001';
  end if;
  today := format('(now() at time zone %L)::date', p_tz);
  for r in select * from jsonb_array_elements(p_conditions->'rules') loop
    f := crm_field(p_source, r->>'field');
    v := r->>'value';
    dday := crm_as_day(f.expr, f.kind, p_tz);
    if r->>'op' in ('is','is_not') then
      -- One value or any of several. "me" is whoever is looking.
      select coalesce(array_agg(lower(case when f.kind = 'id' and x = 'me' then coalesce(auth.uid()::text, 'me') else x end)), '{}')
        into vals from jsonb_array_elements_text(
          case jsonb_typeof(r->'value') when 'array' then r->'value' else jsonb_build_array(v) end) x;
    elsif r->>'op' in ('more','less') and coalesce(v, '') !~ '^-?\d{1,15}(\.\d{1,10})?$' then
      raise exception 'Give a number to compare with' using errcode = 'P0001';
    elsif r->>'op' in ('last_days','next_days','older_days') and coalesce(v, '') !~ '^\d{1,4}$' then
      raise exception 'Give a number of days' using errcode = 'P0001';
    elsif r->>'op' in ('before','after') and coalesce(v, '') !~ '^\d{4}-\d\d-\d\d$' then
      raise exception 'Give a date' using errcode = 'P0001';
    end if;
    part := case r->>'op'
      when 'filled' then format('coalesce((%s)::text, '''') <> ''''', f.expr)
      when 'empty' then format('coalesce((%s)::text, '''') = ''''', f.expr)
      when 'is' then format('coalesce(lower((%s)::text) = any(%L::text[]), false)', f.expr, vals)
      when 'is_not' then format('coalesce(lower((%s)::text) <> all(%L::text[]), true)', f.expr, vals)
      when 'contains' then format('coalesce(strpos(lower((%s)::text), lower(%L)) > 0, false)', f.expr, v)
      when 'not_contains' then format('coalesce(strpos(lower((%s)::text), lower(%L)) = 0, true)', f.expr, v)
      when 'starts' then format('coalesce(starts_with(lower((%s)::text), lower(%L)), false)', f.expr, v)
      when 'more' then format('coalesce(%s > %L::numeric, false)', crm_as_number(f.expr, f.kind), v)
      when 'less' then format('coalesce(%s < %L::numeric, false)', crm_as_number(f.expr, f.kind), v)
      when 'after' then format('coalesce(%s > %L::date, false)', dday, v)
      when 'before' then format('coalesce(%s < %L::date, false)', dday, v)
      when 'last_days' then format('coalesce(%s between %s - %s and %s, false)', dday, today, v, today)
      when 'next_days' then format('coalesce(%s between %s and %s + %s, false)', dday, today, today, v)
      when 'older_days' then format('coalesce(%s < %s - %s, false)', dday, today, v)
      end;
    if part is null then raise exception 'Unknown comparison' using errcode = 'P0001'; end if;
    parts := parts || part;
  end loop;
  if cardinality(parts) = 0 then return 'true'; end if;
  return '(' || array_to_string(parts, case p_conditions->>'match' when 'any' then ' or ' else ' and ' end) || ')';
end; $$;

create function public.crm_matches(p_source text, p_id uuid, p_conditions jsonb, p_tz text default 'UTC')
returns boolean language plpgsql stable set search_path = public as $$
declare v boolean;
begin
  execute format('select exists (select 1 from %s where d.id = $1 %s and %s)', crm_from(p_source),
      case p_source when 'lead' then 'and d.lifecycle = ''lead''' else '' end,
      crm_where(p_source, p_conditions, p_tz)) into v using p_id;
  return v;
end; $$;

-- How many records meet these conditions now, for the forms.
create function public.crm_count(p_org uuid, p_source text, p_conditions jsonb, p_tz text default 'UTC')
returns bigint language plpgsql stable set search_path = public as $$
declare v bigint;
begin
  execute format('select count(*) from %s where d.org_id = $1 %s and %s', crm_from(p_source),
      case p_source when 'lead' then 'and d.lifecycle = ''lead''' else '' end,
      crm_where(p_source, p_conditions, p_tz)) into v using p_org;
  return v;
end; $$;

-- ------------------------------------------------------------
-- 2. The change log also says which workflow or routing rule made a change.
-- Only the functions below set "crm.by"; requests can't.
-- ------------------------------------------------------------
create or replace function public.crm_via()
returns text language sql stable
set search_path = public as $$
  select case
    when coalesce(current_setting('crm.by', true), '') <> '' then split_part(current_setting('crm.by', true), ':', 1)
    when auth.uid() is null then 'system'
    when auth.jwt()->>'via' in ('api','mcp') then auth.jwt()->>'via'
    else 'app' end;
$$;

create or replace function public.log_crm_change()
returns trigger language plpgsql security definer
set search_path = public as $$
declare
  o jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
  n jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end;
  r jsonb := case when tg_op = 'DELETE' then o else n end;
  org uuid := (r->>'org_id')::uuid;
  v_via text := crm_via();
  diff jsonb;
begin
  -- The whole workspace is being deleted, and its log with it.
  if not exists (select 1 from organizations where id = org) then return null; end if;

  select jsonb_object_agg(k, jsonb_build_array(o->k, n->k)) into diff
    from jsonb_object_keys(r) k
    where k not in ('id','org_id','search','created_at','created_by','updated_at','stage_entered_at','enabled_at')
      and coalesce(o->k, 'null'::jsonb) <> coalesce(n->k, 'null'::jsonb);
  if diff is null and tg_op = 'UPDATE' then return null; end if;

  insert into crm_changes (org_id, entity, record_id, label, action, changes, actor_id, via, api_key)
  values (org, tg_argv[0], (r->>'id')::uuid,
          left(coalesce(r->>'name', r->>'subject', r->>'body', r->>'label', r->>'key'), 200),
          case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end,
          coalesce(diff, '{}'::jsonb),
          case when v_via not in ('workflow','routing') then (select p.id from profiles p where p.id = auth.uid()) end,
          v_via,
          case when v_via in ('workflow','routing') then substr(current_setting('crm.by', true), length(v_via) + 2)
               when v_via <> 'app' then (select k.name from api_keys k where k.id::text = auth.jwt()->>'api_key') end);
  return null;
end; $$;

-- ------------------------------------------------------------
-- 3. Who can be given records now, and whose turn it is.
-- ------------------------------------------------------------
create table public.crm_availability (
  org_id    uuid not null,
  user_id   uuid not null,
  away      boolean not null default false,
  -- The most open leads and deals together. null: no limit.
  max_open  integer check (max_open between 0 and 100000),
  primary key (org_id, user_id),
  foreign key (org_id, user_id) references public.organization_members(org_id, user_id) on delete cascade
);
alter table public.crm_availability enable row level security;
create policy "crm: read" on public.crm_availability for select to authenticated using (can_use_crm(org_id));
create policy "crm: own or admins add" on public.crm_availability for insert to authenticated
  with check ((user_id = auth.uid() and max_open is null and can_use_crm(org_id)) or has_org_role(org_id, array['owner','admin']));
create policy "crm: admins change" on public.crm_availability for update to authenticated
  using (has_org_role(org_id, array['owner','admin']));
revoke all on public.crm_availability from anon, authenticated;
grant select on public.crm_availability to authenticated;
grant insert (org_id, user_id, away, max_open), update (away, max_open) on public.crm_availability to authenticated;

-- People say for themselves that they're away.
create function public.set_crm_away(p_org uuid, p_away boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not can_use_crm(p_org) then raise exception 'Not allowed' using errcode = '42501'; end if;
  insert into crm_availability (org_id, user_id, away) values (p_org, auth.uid(), p_away)
    on conflict (org_id, user_id) do update set away = excluded.away;
end; $$;

-- Who got the last one, per rule or workflow step.
create table public.crm_turns (
  slot    text primary key,
  org_id  uuid not null references public.organizations(id) on delete cascade,
  last_id uuid
);
alter table public.crm_turns enable row level security;
revoke all on public.crm_turns from anon, authenticated;

create function public.crm_pick(p_org uuid, p_slot text, p_how text, p_people uuid[], p_in_hours boolean, p_company uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_free uuid[]; v_last uuid; v_id uuid;
begin
  if p_how = 'company' then
    select c.owner_id into v_id from crm_companies c join organization_members m on m.org_id = c.org_id and m.user_id = c.owner_id
      where c.org_id = p_org and c.id = p_company and m.role <> 'guest';
    return v_id;
  end if;

  select array_agg(x.id order by x.at) into v_free
  from unnest(p_people) with ordinality x(id, at)
  join organization_members m on m.org_id = p_org and m.user_id = x.id and m.role <> 'guest'
  join profiles p on p.id = x.id
  left join crm_availability a on a.org_id = p_org and a.user_id = x.id
  cross join lateral (select now() at time zone coalesce(
    (select z.name from pg_timezone_names z where p_in_hours and z.name = p.timezone), 'UTC') as t) l
  where not coalesce(a.away, false)
    and (a.max_open is null or a.max_open >
         (select count(*) from crm_contacts k where k.org_id = p_org and k.owner_id = x.id and k.lifecycle = 'lead')
       + (select count(*) from crm_deals d join crm_stages s on s.id = d.stage_id and s.kind = 'open'
           where d.org_id = p_org and d.owner_id = x.id))
    and (not p_in_hours or case when p.work_start < p.work_end
          then extract(dow from l.t)::int = any(p.work_days) and l.t::time >= p.work_start and l.t::time < p.work_end
          else (extract(dow from l.t)::int = any(p.work_days) and l.t::time >= p.work_start)
            or ((extract(dow from l.t)::int + 6) % 7 = any(p.work_days) and l.t::time < p.work_end) end);
  if v_free is null then return null; end if;

  -- Locks the turn, so two records at once don't go to the same person.
  insert into crm_turns (slot, org_id) values (p_slot, p_org) on conflict do nothing;
  select last_id into v_last from crm_turns where slot = p_slot for update;
  if p_how = 'least' then
    select x into v_id from unnest(v_free) with ordinality u(x, at)
      order by (select count(*) from crm_contacts k where k.org_id = p_org and k.owner_id = x and k.lifecycle = 'lead')
             + (select count(*) from crm_deals d join crm_stages s on s.id = d.stage_id and s.kind = 'open'
                 where d.org_id = p_org and d.owner_id = x),
               (x is not distinct from v_last), at limit 1;
  else
    -- The first one after whoever had the last, going round.
    select x into v_id from unnest(p_people) with ordinality u(x, at)
      where x = any(v_free)
      order by (at <= coalesce(array_position(p_people, v_last), 0)), at limit 1;
  end if;
  update crm_turns set last_id = v_id where slot = p_slot;
  return v_id;
end; $$;

-- ------------------------------------------------------------
-- 4. Messages to people: the bell at once, emails through the app, which
-- knows each person's choices.
-- ------------------------------------------------------------
create table public.crm_outbox (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references public.organizations(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  kind       text not null check (kind in ('assigned','updates')),
  source     text not null,
  what       text not null,
  title      text not null,
  note       text,
  section    text,
  record_id  uuid,
  created_at timestamptz not null default now(),
  tries      integer not null default 0,
  taken_at   timestamptz
);
create index crm_outbox_org_idx on public.crm_outbox(org_id);
alter table public.crm_outbox enable row level security;
revoke all on public.crm_outbox from anon, authenticated;

create function public.crm_tell(p_org uuid, p_users uuid[], p_kind text, p_what text, p_entity text, p_record uuid,
  p_title text, p_note text default null, p_task uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_source text := regexp_replace(coalesce(current_setting('crm.by', true), ''), '^[a-z]+:', '');
begin
  insert into notifications (org_id, recipient_id, type, task_id, company_id, contact_id, deal_id, body)
    select p_org, u, 'workflow', p_task,
           case when p_task is null and p_entity = 'company' then p_record end,
           case when p_task is null and p_entity = 'contact' then p_record end,
           case when p_task is null and p_entity = 'deal' then p_record end,
           left(coalesce(p_note, p_what), 300)
      from (select distinct unnest(p_users) u) x
      join organization_members m on m.org_id = p_org and m.user_id = x.u and m.role <> 'guest'
      where u is distinct from auth.uid();
  insert into crm_outbox (org_id, user_id, kind, source, what, title, note, section, record_id)
    select p_org, u, p_kind, v_source, p_what, p_title, p_note,
           case p_entity when 'company' then 'companies' else p_entity || 's' end, p_record
      from (select distinct unnest(p_users) u) x
      join organization_members m on m.org_id = p_org and m.user_id = x.u and m.role <> 'guest'
      where u is distinct from auth.uid();
end; $$;

-- For the app's own server only: "worker" is signed into its token.
create function public.take_crm_outbox()
returns table (id bigint, org_id uuid, slug text, workspace text, kind text, source text, what text, title text, note text,
  section text, record_id uuid, email text, email_off text[], email_when text, work_days smallint[],
  work_start time, work_end time, timezone text)
language plpgsql security definer set search_path = public as $$
begin
  if auth.jwt()->>'via' is distinct from 'worker' then raise exception 'Not allowed' using errcode = '42501'; end if;
  delete from crm_outbox o where o.tries >= 3 or o.created_at < now() - interval '3 days';
  return query
    with taken as (
      update crm_outbox o set taken_at = now(), tries = o.tries + 1
        where o.id in (select x.id from crm_outbox x where x.taken_at is null or x.taken_at < now() - interval '10 minutes'
                       order by x.id limit 100 for update skip locked)
        returning o.*)
    select t.id, t.org_id, g.slug, g.name, t.kind, t.source, t.what, t.title, t.note, t.section, t.record_id,
           case when p.email_notifications and u.email_confirmed_at is not null then u.email::text end,
           p.email_off, p.email_when, p.work_days, p.work_start, p.work_end, p.timezone
      from taken t join organizations g on g.id = t.org_id join profiles p on p.id = t.user_id
      join auth.users u on u.id = t.user_id order by t.id;
end; $$;
create function public.done_crm_outbox(p_ids bigint[])
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.jwt()->>'via' is distinct from 'worker' then raise exception 'Not allowed' using errcode = '42501'; end if;
  delete from crm_outbox where id = any(p_ids);
end; $$;

-- ------------------------------------------------------------
-- 5. Lead routing: the first rule that fits a new record without an owner, and
-- has someone free, gives it one.
-- ------------------------------------------------------------
create table public.crm_routes (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  entity     text not null check (entity in ('lead','company','deal')),
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  enabled    boolean not null default true,
  position   integer not null default 0,
  conditions jsonb not null default '{"match":"all","rules":[]}'
             check (jsonb_typeof(conditions) = 'object' and octet_length(conditions::text) <= 20000),
  how        text not null default 'turns' check (how in ('turns','least','company')),
  people     uuid[] not null default '{}' check (cardinality(people) <= 200),
  -- Only people who are in their working hours.
  in_hours   boolean not null default false,
  created_at timestamptz not null default now(),
  check (how = 'company' or cardinality(people) > 0)
);
create index crm_routes_org_idx on public.crm_routes(org_id, entity, position);

create function public.crm_route(p_org uuid, p_entity text, p_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  t crm_routes; v_who uuid; v_company uuid; v_title text;
  v_table text := case p_entity when 'lead' then 'crm_contacts' when 'company' then 'crm_companies' else 'crm_deals' end;
  v_by text := coalesce(current_setting('crm.by', true), '');
begin
  for t in select * from crm_routes where org_id = p_org and entity = p_entity and enabled order by position, created_at loop
    begin
      if not crm_matches(p_entity, p_id, t.conditions) then continue; end if;
      if p_entity <> 'company' then
        execute format('select company_id from %I where id = $1', v_table) into v_company using p_id;
      end if;
      v_who := crm_pick(p_org, 'route:' || t.id, t.how, t.people, t.in_hours, v_company);
      if v_who is null then continue; end if;
      perform set_config('crm.by', 'routing:' || t.name, true);
      execute format('update %I set owner_id = $1 where org_id = $2 and id = $3 and owner_id is null returning name', v_table)
        into v_title using v_who, p_org, p_id;
      if v_title is not null then
        perform crm_tell(p_org, array[v_who], 'assigned',
          format('gave you a new %s', p_entity), case p_entity when 'lead' then 'contact' else p_entity end, p_id, v_title);
      end if;
      perform set_config('crm.by', v_by, true);
      return v_who;
    exception when others then
      -- A rule that can't run must never stop a record from being saved.
      perform set_config('crm.by', v_by, true);
      raise warning 'crm routing rule %: %', t.id, sqlerrm;
    end;
  end loop;
  return null;
end; $$;

-- Gives the records that have no owner one, by the rules as they are now.
create function public.crm_route_waiting(p_org uuid, p_entity text)
returns integer language plpgsql security definer set search_path = public as $$
declare v_id uuid; n integer := 0;
begin
  if not has_org_role(p_org, array['owner','admin']) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_entity not in ('lead','company','deal') then return 0; end if;
  for v_id in execute format('select d.id from %s where d.org_id = $1 and d.owner_id is null %s order by d.created_at desc limit 500',
      crm_from(p_entity), case p_entity when 'lead' then 'and d.lifecycle = ''lead''' when 'deal' then 'and s.kind = ''open''' else '' end)
      using p_org loop
    if crm_route(p_org, p_entity, v_id) is not null then n := n + 1; end if;
  end loop;
  return n;
end; $$;

-- ------------------------------------------------------------
-- 6. Workflows and their runs
-- ------------------------------------------------------------
create table public.crm_workflows (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  entity     text not null check (entity in ('contact','company','deal')),
  -- {"type": "added"} · {"type": "changed", "fields": [..]} · {"type": "quiet", "days": n}
  -- {"type": "stage", "days": n} · {"type": "date", "field": f, "days": n} (n below 0: before it)
  trigger    jsonb not null check (jsonb_typeof(trigger) = 'object' and trigger->>'type' in ('added','changed','quiet','stage','date')),
  conditions jsonb not null default '{"match":"all","rules":[]}' check (jsonb_typeof(conditions) = 'object'),
  steps      jsonb not null check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) between 1 and 30),
  enabled    boolean not null default false,
  -- Each record goes through it one time only.
  once       boolean not null default false,
  -- After a wait, go on only if the record still meets the conditions.
  recheck    boolean not null default true,
  -- Where the app is, to have it send emails and for links in tasks.
  app_url    text check (app_url ~ '^https?://[^\s/]+$' and char_length(app_url) <= 300),
  enabled_at timestamptz,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (octet_length(conditions::text) + octet_length(steps::text) + octet_length(trigger::text) <= 100000)
);
create index crm_workflows_org_idx on public.crm_workflows(org_id, entity) where enabled;

create table public.crm_runs (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references public.organizations(id) on delete cascade,
  workflow_id uuid not null references public.crm_workflows(id) on delete cascade,
  entity      text not null,
  record_id   uuid not null,
  label       text,
  -- As they were at the start: later edits are for later runs.
  steps       jsonb not null,
  step        integer not null default 0,
  depth       integer not null default 0,
  status      text not null default 'running' check (status in ('running','waiting','done','stopped','failed')),
  resume_at   timestamptz,
  -- What it started for, so a date or a quiet spell counts once.
  occasion    text,
  log         jsonb not null default '[]',
  created_at  timestamptz not null default now(),
  finished_at timestamptz
);
create index crm_runs_workflow_idx on public.crm_runs(workflow_id, id desc);
create index crm_runs_record_idx on public.crm_runs(record_id, workflow_id);
create index crm_runs_due_idx on public.crm_runs(resume_at) where status = 'waiting';
create unique index crm_runs_waiting_idx on public.crm_runs(workflow_id, record_id) where status = 'waiting';
create unique index crm_runs_occasion_idx on public.crm_runs(workflow_id, record_id, occasion) where occasion is not null;

create function public.note_crm_workflow()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.enabled and (tg_op = 'INSERT' or not old.enabled) then new.enabled_at := now(); end if;
  return new;
end; $$;
create trigger trg_enabled before insert or update on public.crm_workflows
  for each row execute function public.note_crm_workflow();
create function public.stop_crm_runs()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update crm_runs set status = 'stopped', finished_at = now(), resume_at = null,
      log = log || jsonb_build_object('text', 'The workflow was turned off', 'at', now())
    where workflow_id = new.id and status = 'waiting';
  return null;
end; $$;
create trigger trg_stop after update on public.crm_workflows
  for each row when (old.enabled and not new.enabled) execute function public.stop_crm_runs();

-- "Hi {{first_name}}" with the record's values.
create function public.crm_fill(p_text text, p_record jsonb)
returns text language plpgsql immutable set search_path = public as $$
declare m text[]; v text := p_text;
begin
  for m in select regexp_matches(p_text, '(\{\{\s*([^{}]+?)\s*\}\})', 'g') loop
    v := replace(v, m[1], coalesce(p_record->>lower(m[2]), ''));
  end loop;
  return btrim(v);
end; $$;

-- Does one step and says what it did.
create function public.crm_step(r public.crm_runs, w public.crm_workflows, st jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_table text := case r.entity when 'company' then 'crm_companies' when 'contact' then 'crm_contacts' else 'crm_deals' end;
  rec jsonb; v_owner uuid; v_who uuid; v_people uuid[]; v_id uuid; v_text text; v_field text; v_day date;
  v_company uuid; v_contact uuid; v_deal uuid; v_zone text := 'UTC'; stg crm_stages; v_cast text; v_url text;
begin
  execute format('select to_jsonb(d) from %I d where d.org_id = $1 and d.id = $2', v_table) into rec using r.org_id, r.record_id;
  if rec is null then raise exception 'The record is gone'; end if;
  v_owner := (rec->>'owner_id')::uuid;
  v_company := case r.entity when 'company' then r.record_id else (rec->>'company_id')::uuid end;
  v_contact := case r.entity when 'contact' then r.record_id else (rec->>'contact_id')::uuid end;
  v_deal := case r.entity when 'deal' then r.record_id end;
  rec := coalesce((select jsonb_object_agg(lower(key), value) from jsonb_each(rec->'properties')), '{}') || rec
    || jsonb_build_object(
      'owner', (select coalesce(full_name, email) from profiles where id = v_owner),
      'company', (select name from crm_companies where org_id = r.org_id and id = v_company),
      'contact', (select name from crm_contacts where org_id = r.org_id and id = v_contact),
      'stage', (select name from crm_stages where id = (rec->>'stage_id')::uuid));
  select z.name into v_zone from profiles p join pg_timezone_names z on z.name = p.timezone where p.id = coalesce(v_owner, w.created_by);
  v_day := (now() at time zone coalesce(v_zone, 'UTC'))::date + coalesce((st->>'days')::int, 0);
  -- "owner", a member's id, or nobody.
  v_who := case when st->>'who' = 'owner' then v_owner
                when st->>'who' ~ '^[0-9a-f-]{36}$' then (st->>'who')::uuid end;
  if v_who is not null and not exists (select 1 from organization_members where org_id = r.org_id and user_id = v_who and role <> 'guest') then
    v_who := null;
  end if;

  case st->>'type'
  when 'assign' then
    if v_owner is not null and coalesce((st->>'only_empty')::boolean, false) then return 'Kept its owner'; end if;
    select array_agg(x::uuid) into v_people from jsonb_array_elements_text(coalesce(st->'people', '[]')) x;
    v_who := crm_pick(r.org_id, w.id || ':' || r.step, coalesce(st->>'how', 'turns'), coalesce(v_people, '{}'),
                      coalesce((st->>'in_hours')::boolean, false), v_company);
    if v_who is null then raise exception 'Nobody was free to take it'; end if;
    if v_who is distinct from v_owner then
      execute format('update %I set owner_id = $1 where id = $2', v_table) using v_who, r.record_id;
      perform crm_tell(r.org_id, array[v_who], 'assigned', format('made you the owner of a %s', r.entity), r.entity, r.record_id, r.label);
    end if;
    return 'Owner: ' || (select coalesce(full_name, email) from profiles where id = v_who);

  when 'set' then
    v_field := st->>'field';
    if v_field like 'p:_%' then
      v_field := substr(v_field, 3);
      execute format('update %I set properties = case when $1 = ''null''::jsonb then properties - $2 else properties || jsonb_build_object($2, $1) end where id = $3', v_table)
        using coalesce(nullif(st->'value', '""'::jsonb), 'null'::jsonb), v_field, r.record_id;
    elsif v_field = 'stage_id' and r.entity = 'deal' then
      -- Checked here: the database itself would only find out at the very end, and refuse the whole change.
      select * into stg from crm_stages where org_id = r.org_id and id::text = st->>'value';
      if stg.id is null then raise exception 'That stage is gone'; end if;
      update crm_deals set pipeline_id = stg.pipeline_id, stage_id = stg.id where id = r.record_id;
      return 'Stage: ' || stg.name;
    elsif v_field in ('lifecycle','description') and r.entity <> 'deal'
       or v_field in ('amount','close_date','description','lost_reason') and r.entity = 'deal'
       or v_field in ('industry','city','state','zip','country') and r.entity = 'company'
       or v_field = 'job_title' and r.entity = 'contact' then
      v_cast := case v_field when 'amount' then '::numeric' when 'close_date' then '::date' else '' end;
      if v_field = 'close_date' and coalesce(st->>'value', '') ~ '^\d{1,4}$' then
        st := st || jsonb_build_object('value', (now() at time zone coalesce(v_zone, 'UTC'))::date + (st->>'value')::int);
      end if;
      execute format('update %I set %I = nullif($1, '''')%s where id = $2', v_table, v_field, v_cast)
        using st->>'value', r.record_id;
    else raise exception 'This field can''t be set'; end if;
    return 'Changed a field';

  when 'followup' then
    v_text := left(crm_fill(st->>'title', rec), 500);
    insert into crm_activities (org_id, type, subject, body, due_date, company_id, contact_id, deal_id, owner_id, created_by)
      values (r.org_id, 'task', v_text, nullif(crm_fill(st->>'text', rec), ''), v_day, v_company, v_contact, v_deal, v_who, null);
    if v_who is not null then
      perform crm_tell(r.org_id, array[v_who], 'assigned', 'gave you a follow-up', r.entity, r.record_id, r.label, v_text);
    end if;
    return 'Follow-up: ' || v_text;

  when 'note' then
    insert into crm_activities (org_id, type, body, company_id, contact_id, deal_id, created_by)
      values (r.org_id, 'note', crm_fill(st->>'text', rec), v_company, v_contact, v_deal, null);
    return 'Added a note';

  when 'task' then
    if not exists (select 1 from projects where org_id = r.org_id and id::text = st->>'project_id' and not archived) then
      raise exception 'The project is gone or archived';
    end if;
    v_text := left(crm_fill(st->>'title', rec), 500);
    v_url := w.app_url || '/' || (select slug from organizations where id = r.org_id) || '/crm/'
      || case r.entity when 'company' then 'companies' else r.entity || 's' end || '/' || r.record_id;
    insert into tasks (org_id, project_id, status_id, title, description, priority, assignee_id, due_date, position, created_by)
      select r.org_id, p.id, s.id, v_text,
        jsonb_build_object('type', 'doc', 'content', jsonb_strip_nulls(jsonb_build_array(
          case when crm_fill(st->>'text', rec) <> '' then jsonb_build_object('type', 'paragraph', 'content',
            jsonb_build_array(jsonb_build_object('type', 'text', 'text', crm_fill(st->>'text', rec)))) else jsonb_build_object('type', 'paragraph') end,
          jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
            jsonb_build_object('type', 'text', 'text', 'CRM: '),
            jsonb_build_object('type', 'text', 'text', r.label, 'marks', case when v_url is not null then
              jsonb_build_array(jsonb_build_object('type', 'link', 'attrs', jsonb_build_object('href', v_url))) end)))))),
        coalesce(nullif(st->>'priority', ''), 'none')::task_priority, v_who,
        case when st ? 'days' then v_day::timestamp at time zone 'UTC' end,
        coalesce((select max(position) from tasks t where t.project_id = p.id and t.parent_id is null and t.status_id is not distinct from s.id), 0) + 1000,
        coalesce(w.created_by, (select user_id from organization_members where org_id = r.org_id and role = 'owner' limit 1))
      from projects p
      left join lateral (select x.id from task_statuses x where x.project_id = p.id
        order by (x.category <> 'todo'), x.position limit 1) s on true
      where p.id::text = st->>'project_id'
      returning id into v_id;
    if v_who is not null then
      perform crm_tell(r.org_id, array[v_who], 'assigned', 'gave you a task', r.entity, r.record_id, r.label, v_text, v_id);
    end if;
    return 'Task: ' || v_text;

  when 'deal' then
    if r.entity = 'deal' then raise exception 'It is a deal already'; end if;
    select * into stg from crm_stages where org_id = r.org_id and id::text = st->>'stage_id';
    if stg.id is null then raise exception 'That stage is gone'; end if;
    if exists (select 1 from crm_deals d join crm_stages s on s.id = d.stage_id where d.org_id = r.org_id and s.kind = 'open'
        and d.pipeline_id = stg.pipeline_id
        and case r.entity when 'contact' then d.contact_id = v_contact else d.company_id = v_company end) then
      return 'It already has an open deal';
    end if;
    v_text := left(coalesce(nullif(crm_fill(st->>'title', rec), ''), r.label), 300);
    insert into crm_deals (org_id, name, pipeline_id, stage_id, amount, company_id, contact_id, owner_id, created_by)
      values (r.org_id, v_text, stg.pipeline_id, stg.id, nullif(st->>'amount', '')::numeric, v_company, v_contact, v_owner, null);
    return 'Deal: ' || v_text;

  when 'tell' then
    v_people := case st->>'who' when 'admins' then
        (select array_agg(user_id) from organization_members where org_id = r.org_id and role in ('owner','admin'))
      when 'team' then (select array_agg(user_id) from organization_members where org_id = r.org_id and role <> 'guest')
      else array_remove(array[v_who], null) end;
    if coalesce(cardinality(v_people), 0) = 0 then return 'Nobody to tell'; end if;
    perform crm_tell(r.org_id, v_people, 'updates', 'has news about', r.entity, r.record_id, r.label, crm_fill(st->>'text', rec));
    return 'Told ' || case when cardinality(v_people) = 1 then (select coalesce(full_name, email) from profiles where id = v_people[1])
                           else cardinality(v_people) || ' people' end;
  else raise exception 'Unknown step';
  end case;
end; $$;

-- Goes on with a run until it's done or has to wait.
create function public.crm_go_on(p_run bigint)
returns void language plpgsql security definer set search_path = public as $$
declare
  r crm_runs; w crm_workflows; st jsonb; v_said text; v_bad boolean;
  v_by text := coalesce(current_setting('crm.by', true), '');
  v_depth text := coalesce(current_setting('crm.depth', true), '');
  v_in text := coalesce(current_setting('crm.workflow', true), '');
begin
  select * into r from crm_runs where id = p_run for update;
  if r.id is null or r.status not in ('running','waiting') then return; end if;
  select * into w from crm_workflows where id = r.workflow_id;
  v_bad := r.log @> '[{"ok": false}]';
  if r.step > 0 and w.recheck and not crm_matches(r.entity, r.record_id, w.conditions) then
    update crm_runs set status = 'stopped', finished_at = now(), resume_at = null,
      log = log || jsonb_build_object('text', 'It no longer meets the conditions', 'at', now()) where id = r.id;
    return;
  end if;
  perform set_config('crm.by', 'workflow:' || w.name, true);
  perform set_config('crm.depth', (r.depth + 1)::text, true);
  perform set_config('crm.workflow', w.id::text, true);
  r.status := 'done'; r.resume_at := null;
  while r.step < jsonb_array_length(r.steps) loop
    st := r.steps->r.step;
    r.step := r.step + 1;
    if st->>'type' = 'wait' then
      r.status := 'waiting';
      r.resume_at := now() + make_interval(days => coalesce((st->>'days')::int, 0), hours => coalesce((st->>'hours')::int, 0));
      exit;
    end if;
    begin
      if st->>'type' = 'check' then
        if not crm_matches(r.entity, r.record_id, st->'conditions') then
          r.status := 'stopped';
          r.log := r.log || jsonb_build_object('type', 'check', 'text', 'Stopped here: it doesn''t meet the condition', 'at', now());
          exit;
        end if;
        continue;
      end if;
      v_said := crm_step(r, w, st);
      r.log := r.log || jsonb_build_object('type', st->>'type', 'ok', true, 'text', v_said, 'at', now());
    exception when others then
      -- One step that fails doesn't hold back the others, nor the change that started this.
      v_bad := true;
      r.log := r.log || jsonb_build_object('type', st->>'type', 'ok', false, 'text', left(sqlerrm, 300), 'at', now());
    end;
  end loop;
  if v_bad and r.status = 'done' then r.status := 'failed'; end if;
  perform set_config('crm.by', v_by, true);
  perform set_config('crm.depth', v_depth, true);
  perform set_config('crm.workflow', v_in, true);
  update crm_runs set status = r.status, step = r.step, log = r.log, resume_at = r.resume_at,
      finished_at = case when r.status <> 'waiting' then now() end where id = r.id;
end; $$;

create function public.crm_start(w public.crm_workflows, p_record uuid, p_label text, p_depth integer, p_occasion text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_run bigint;
begin
  if exists (select 1 from crm_runs where record_id = p_record and workflow_id = w.id and (w.once or status in ('waiting','running'))) then return; end if;
  insert into crm_runs (org_id, workflow_id, entity, record_id, label, steps, depth, occasion)
    values (w.org_id, w.id, w.entity, p_record, p_label, w.steps, p_depth, p_occasion)
    on conflict do nothing returning id into v_run;
  if v_run is not null then perform crm_go_on(v_run); end if;
end; $$;

-- An import that sends hubspot_id again isn't news either.
create function public.mark_crm_history()
returns trigger language plpgsql set search_path = public as $$
begin
  perform set_config('crm.history', '1', true);
  return new;
end; $$;

create function public.crm_record_changed()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_entity text := tg_argv[0];
  v_depth integer := coalesce(nullif(current_setting('crm.depth', true), ''), '0')::int;
  n jsonb := to_jsonb(new); o jsonb; v_keys text[]; w crm_workflows;
begin
  if current_setting('crm.history', true) = '1' then return null; end if;
  if tg_op = 'INSERT' then
    if new.hubspot_id is not null or new.created_at <> now() then return null; end if;
    if new.owner_id is null then
      if v_entity <> 'contact' then perform crm_route(new.org_id, v_entity, new.id);
      elsif n->>'lifecycle' = 'lead' then perform crm_route(new.org_id, 'lead', new.id); end if;
    end if;
  end if;
  -- Workflows can start each other, but not without end.
  if v_depth >= 3 then return null; end if;
  if tg_op = 'UPDATE' then
    o := to_jsonb(old);
    select array_agg(k) into v_keys from (
      select k from jsonb_object_keys(n) k
        where k not in ('updated_at','search','name','properties','stage_entered_at','closed_at','getrepair') and n->k is distinct from o->k
      union all select 'name' where n->'name' is distinct from o->'name'
      union all select 'p:' || k from jsonb_object_keys((n->'properties') || (o->'properties')) k
        where n->'properties'->k is distinct from o->'properties'->k) x;
    if v_keys is null then return null; end if;
  end if;
  for w in select * from crm_workflows
      where org_id = new.org_id and entity = v_entity and enabled
        and trigger->>'type' = case tg_op when 'INSERT' then 'added' else 'changed' end
        and id::text is distinct from nullif(current_setting('crm.workflow', true), '')
      order by created_at loop
    begin
      if tg_op = 'UPDATE' and jsonb_array_length(coalesce(w.trigger->'fields', '[]')) > 0
         and not (w.trigger->'fields' ?| v_keys) then continue; end if;
      if crm_matches(v_entity, new.id, w.conditions) then
        perform crm_start(w, new.id, left(n->>'name', 200), v_depth);
      end if;
    exception when others then
      raise warning 'crm workflow %: %', w.id, sqlerrm;
    end;
  end loop;
  return null;
end; $$;

do $$
declare t text; e text;
begin
  foreach t in array array['crm_companies','crm_contacts','crm_deals'] loop
    e := case t when 'crm_companies' then 'company' when 'crm_contacts' then 'contact' else 'deal' end;
    execute format('create trigger trg_history before update of hubspot_id on public.%I for each row execute function public.mark_crm_history()', t);
    -- After trg_log: the log has the change before what came of it.
    execute format('create trigger trg_zz_workflows after insert or update on public.%I for each row execute function public.crm_record_changed(%L)', t, e);
  end loop;
end $$;

-- Deleting a field changes many records, but nobody's work.
create or replace function public.delete_crm_field(p_id uuid)
returns boolean language plpgsql
set search_path = public as $$
declare f crm_fields;
begin
  delete from crm_fields where id = p_id and custom returning * into f;
  if not found then return false; end if;
  perform set_config('crm.history', '1', true);
  execute format('update %I set properties = properties - $1 where org_id = $2 and properties ? $1',
      case f.entity when 'company' then 'crm_companies' when 'contact' then 'crm_contacts' else 'crm_deals' end)
    using f.key, f.org_id;
  return true;
end; $$;

-- Every five minutes: waits that are over, quiet records and dates.
create function public.crm_tick()
returns void language plpgsql security definer set search_path = public as $$
declare w crm_workflows; v record; v_id bigint; v_since text; v_zone text; v_url text; f record; v_day text;
begin
  for v_id in select id from crm_runs where status = 'waiting' and resume_at <= now() order by resume_at limit 500 for update skip locked loop
    begin perform crm_go_on(v_id);
    exception when others then
      update crm_runs set status = 'failed', finished_at = now(), resume_at = null,
        log = log || jsonb_build_object('ok', false, 'text', left(sqlerrm, 300), 'at', now()) where id = v_id;
    end;
  end loop;

  for w in select * from crm_workflows where enabled and trigger->>'type' in ('quiet','stage','date') loop
    begin
      select coalesce((select z.name from profiles p join pg_timezone_names z on z.name = p.timezone where p.id = w.created_by), 'UTC') into v_zone;
      if w.trigger->>'type' = 'date' then
        -- In the morning of the day, or up to two days late.
        if (now() at time zone v_zone)::time < '08:00' then continue; end if;
        f := crm_field(w.entity, w.trigger->>'field');
        v_day := format('(%s + %s)', crm_as_day(f.expr, f.kind, v_zone), coalesce((w.trigger->>'days')::int, 0));
        v_since := format('%1$s between greatest((now() at time zone %2$L)::date - 2, (%3$L::timestamptz at time zone %2$L)::date) and (now() at time zone %2$L)::date',
          v_day, v_zone, w.enabled_at);
      else
        -- Quiet since: the last thing that happened, or when it was added. Only
        -- what goes quiet after the workflow was turned on.
        v_day := case when w.trigger->>'type' = 'stage' and w.entity = 'deal' then 'd.stage_entered_at'
          else format('greatest(d.created_at, %s)', (crm_field(w.entity, 'last_activity')).expr) end;
        v_since := format('%1$s + make_interval(days => %2$s) between %3$L::timestamptz and now()',
          v_day, greatest(1, coalesce((w.trigger->>'days')::int, 1)), w.enabled_at);
      end if;
      for v in execute format(
          'select d.id, d.name, (%1$s)::text as occasion from %2$s where d.org_id = $1 and %3$s and %4$s
             and not exists (select 1 from crm_runs x where x.workflow_id = $2 and x.record_id = d.id and x.occasion = (%1$s)::text) limit 500',
          v_day, crm_from(w.entity), v_since, crm_where(w.entity, w.conditions, v_zone)) using w.org_id, w.id loop
        perform crm_start(w, v.id, left(v.name, 200), 0, v.occasion);
      end loop;
    exception when others then
      raise warning 'crm workflow %: %', w.id, sqlerrm;
    end;
  end loop;

  delete from crm_runs where finished_at < now() - interval '180 days' and occasion is null
    and workflow_id in (select id from crm_workflows where not once);

  -- Emails wait: have the app send them.
  if to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is not null then
    for v_url in select distinct x.app_url from crm_workflows x
        where x.app_url like 'https://%' and exists (select 1 from crm_outbox o where o.org_id = x.org_id) loop
      begin execute 'select net.http_post($1)' using v_url || '/api/crm/deliver';
      exception when others then raise warning 'crm emails: %', sqlerrm;
      end;
    end loop;
  end if;
end; $$;

do $$ begin
  create extension if not exists pg_net;
exception when others then
  raise notice 'pg_net is not available: emails of workflows go out with the next change made in the app';
end $$;
select cron.schedule('crm-workflows', '*/5 * * * *', $$select public.crm_tick()$$);

-- ------------------------------------------------------------
-- 7. Reports, dashboards and targets
-- ------------------------------------------------------------
create table public.crm_reports (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  created_by  uuid default auth.uid() references public.profiles(id) on delete set null,
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  definition  jsonb not null check (jsonb_typeof(definition) = 'object' and octet_length(definition::text) <= 20000),
  -- Who else sees it: nobody, some people, or everyone with the CRM.
  shared      text not null default 'me' check (shared in ('me','people','team')),
  people      uuid[] not null default '{}' check (cardinality(people) <= 200),
  -- The people who see it can also change it.
  can_edit    boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create table public.crm_dashboards (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  created_by  uuid default auth.uid() references public.profiles(id) on delete set null,
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  shared      text not null default 'me' check (shared in ('me','people','team')),
  people      uuid[] not null default '{}' check (cardinality(people) <= 200),
  can_edit    boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create table public.crm_dashboard_items (
  dashboard_id uuid not null references public.crm_dashboards(id) on delete cascade,
  report_id    uuid not null references public.crm_reports(id) on delete cascade,
  position     integer not null default 0,
  -- Columns out of four.
  width        integer not null default 2 check (width between 1 and 4),
  primary key (dashboard_id, report_id)
);
create index crm_reports_org_idx on public.crm_reports(org_id);
create index crm_dashboards_org_idx on public.crm_dashboards(org_id);
create index crm_dashboard_items_report_idx on public.crm_dashboard_items(report_id);
create trigger trg_touch before update on public.crm_reports for each row execute function public.touch_updated_at();
create trigger trg_touch before update on public.crm_dashboards for each row execute function public.touch_updated_at();

create function public.can_see_crm_dashboard(p_id uuid, p_edit boolean default false)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from crm_dashboards d where d.id = p_id and can_use_crm(d.org_id)
    and (d.created_by = auth.uid()
      or ((d.shared = 'team' or (d.shared = 'people' and auth.uid() = any(d.people))) and (d.can_edit or not p_edit))
      or (d.shared <> 'me' and has_org_role(d.org_id, array['owner','admin']))));
$$;
-- A report on a dashboard is seen by everyone who sees the dashboard.
create function public.can_see_crm_report(p_id uuid, p_edit boolean default false)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from crm_reports r where r.id = p_id and can_use_crm(r.org_id)
    and (r.created_by = auth.uid()
      or ((r.shared = 'team' or (r.shared = 'people' and auth.uid() = any(r.people))) and (r.can_edit or not p_edit))
      or (r.shared <> 'me' and has_org_role(r.org_id, array['owner','admin']))
      or (not p_edit and exists (select 1 from crm_dashboard_items i where i.report_id = r.id and can_see_crm_dashboard(i.dashboard_id)))));
$$;

-- What a team wants to reach in a month; user_id null: all together.
create table public.crm_targets (
  id      uuid primary key default gen_random_uuid(),
  org_id  uuid not null references public.organizations(id) on delete cascade,
  user_id uuid,
  metric  text not null check (metric in ('won_amount','won','new_leads','calls','emails','meetings')),
  amount  numeric(14,2) not null check (amount > 0),
  foreign key (org_id, user_id) references public.organization_members(org_id, user_id) on delete cascade
);
create unique index crm_targets_one_idx on public.crm_targets(org_id, metric, coalesce(user_id, '00000000-0000-0000-0000-000000000000'));

alter table public.crm_routes          enable row level security;
alter table public.crm_workflows       enable row level security;
alter table public.crm_runs            enable row level security;
alter table public.crm_reports         enable row level security;
alter table public.crm_dashboards      enable row level security;
alter table public.crm_dashboard_items enable row level security;
alter table public.crm_targets         enable row level security;

do $$
declare t text;
begin
  foreach t in array array['crm_routes','crm_workflows','crm_targets'] loop
    execute format('create policy "crm: read" on public.%I for select to authenticated using (can_use_crm(org_id))', t);
    execute format('create policy "crm: admins add" on public.%I for insert to authenticated with check (has_org_role(org_id, array[''owner'',''admin'']))', t);
    execute format('create policy "crm: admins change" on public.%I for update to authenticated using (has_org_role(org_id, array[''owner'',''admin'']))', t);
    execute format('create policy "crm: admins delete" on public.%I for delete to authenticated using (has_org_role(org_id, array[''owner'',''admin'']))', t);
  end loop;
end $$;
create policy "crm: read" on public.crm_runs for select to authenticated using (can_use_crm(org_id));

create policy "crm: read" on public.crm_reports for select to authenticated
  using ((created_by = auth.uid() and can_use_crm(org_id)) or can_see_crm_report(id));
create policy "crm: add own" on public.crm_reports for insert to authenticated with check (created_by = auth.uid() and can_use_crm(org_id));
create policy "crm: change" on public.crm_reports for update to authenticated using (can_see_crm_report(id, true));
create policy "crm: delete" on public.crm_reports for delete to authenticated
  using (can_use_crm(org_id) and (created_by = auth.uid() or (shared <> 'me' and has_org_role(org_id, array['owner','admin']))));
create policy "crm: read" on public.crm_dashboards for select to authenticated
  using ((created_by = auth.uid() and can_use_crm(org_id)) or can_see_crm_dashboard(id));
create policy "crm: add own" on public.crm_dashboards for insert to authenticated with check (created_by = auth.uid() and can_use_crm(org_id));
create policy "crm: change" on public.crm_dashboards for update to authenticated using (can_see_crm_dashboard(id, true));
create policy "crm: delete" on public.crm_dashboards for delete to authenticated
  using (can_use_crm(org_id) and (created_by = auth.uid() or (shared <> 'me' and has_org_role(org_id, array['owner','admin']))));
create policy "crm: read" on public.crm_dashboard_items for select to authenticated using (can_see_crm_dashboard(dashboard_id));
create policy "crm: add" on public.crm_dashboard_items for insert to authenticated
  with check (can_see_crm_dashboard(dashboard_id, true) and can_see_crm_report(report_id)
    and (select d.org_id from crm_dashboards d where d.id = dashboard_id) = (select r.org_id from crm_reports r where r.id = report_id));
create policy "crm: change" on public.crm_dashboard_items for update to authenticated using (can_see_crm_dashboard(dashboard_id, true));
create policy "crm: delete" on public.crm_dashboard_items for delete to authenticated using (can_see_crm_dashboard(dashboard_id, true));

revoke all on public.crm_routes, public.crm_workflows, public.crm_runs, public.crm_reports, public.crm_dashboards,
  public.crm_dashboard_items, public.crm_targets from anon, authenticated;
grant select on public.crm_runs to authenticated;
grant select, delete on public.crm_routes, public.crm_workflows, public.crm_reports, public.crm_dashboards,
  public.crm_dashboard_items, public.crm_targets to authenticated;
grant insert (org_id, entity, name, enabled, position, conditions, how, people, in_hours),
  update (entity, name, enabled, position, conditions, how, people, in_hours) on public.crm_routes to authenticated;
grant insert (org_id, name, entity, trigger, conditions, steps, enabled, once, recheck, app_url),
  update (name, trigger, conditions, steps, enabled, once, recheck, app_url) on public.crm_workflows to authenticated;
-- Only whoever made it decides who else sees it: see share_crm_item below.
grant insert (org_id, name, definition, shared, people, can_edit), update (name, definition) on public.crm_reports to authenticated;
grant insert (org_id, name, shared, people, can_edit), update (name) on public.crm_dashboards to authenticated;
grant insert (dashboard_id, report_id, position, width), update (position, width) on public.crm_dashboard_items to authenticated;
grant insert (org_id, user_id, metric, amount), update (amount) on public.crm_targets to authenticated;

create function public.share_crm_item(p_kind text, p_id uuid, p_shared text, p_people uuid[], p_can_edit boolean)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_done uuid;
begin
  if p_kind not in ('report','dashboard') then return false; end if;
  execute format('update %I set shared = $2, people = $3, can_edit = $4
      where id = $1 and can_use_crm(org_id) and (created_by = auth.uid() or (shared <> ''me'' and has_org_role(org_id, array[''owner'',''admin''])))
      returning id', case p_kind when 'report' then 'crm_reports' else 'crm_dashboards' end)
    into v_done using p_id, p_shared, coalesce(p_people, '{}'), p_can_edit;
  return v_done is not null;
end; $$;

create trigger trg_log after insert or delete on public.crm_routes for each row execute function public.log_crm_change('route');
create trigger trg_log_change after update on public.crm_routes for each row
  when ((old.name, old.enabled, old.conditions, old.how, old.people, old.in_hours) is distinct from (new.name, new.enabled, new.conditions, new.how, new.people, new.in_hours))
  execute function public.log_crm_change('route');
create trigger trg_log after insert or update or delete on public.crm_workflows for each row execute function public.log_crm_change('workflow');

-- {"source", "measure": {"how", "field"}, "group": {"field", "by"}, "split": {..}, "conditions",
--  "period": {"field", "from", "to"}, "owner"}
create function public.crm_report_parts(p_def jsonb, p_tz text, out src text, out g text, out s text, out v text, out cond text)
language plpgsql stable set search_path = public as $$
declare f record; how text := coalesce(p_def->'measure'->>'how', 'count'); part text; e text; pd text;
begin
  src := p_def->>'source';
  if crm_from(src) is null then raise exception 'Choose what the report is about' using errcode = 'P0001'; end if;
  foreach part in array array['group','split'] loop
    e := 'null::text';
    if p_def->part->>'field' is not null then
      f := crm_field(src, p_def->part->>'field');
      if f.kind in ('time','date') or p_def->part->>'by' is not null then
        if coalesce(p_def->part->>'by', 'month') not in ('day','week','month','quarter','year') then
          raise exception 'Unknown period' using errcode = 'P0001';
        end if;
        e := format('to_char(date_trunc(%L, %s::timestamp), ''YYYY-MM-DD'')', coalesce(p_def->part->>'by', 'month'), crm_as_day(f.expr, f.kind, p_tz));
      else e := format('nullif((%s)::text, '''')', f.expr); end if;
    end if;
    if part = 'group' then g := e; else s := e; end if;
  end loop;

  if how = 'count' then v := 'count(*)::numeric';
  elsif how = 'win_rate' and src = 'deal' then
    v := 'round(100.0 * count(*) filter (where s.kind = ''won'') / nullif(count(*) filter (where s.kind <> ''open''), 0), 1)';
  elsif how in ('sum','avg','min','max','median') then
    f := crm_field(src, p_def->'measure'->>'field');
    e := crm_as_number(f.expr, f.kind);
    v := case how when 'median' then format('round((percentile_cont(0.5) within group (order by (%s)))::numeric, 2)', e)
         when 'sum' then format('coalesce(sum(%s), 0)::numeric', e) else format('round(%s(%s)::numeric, 2)', how, e) end;
  else raise exception 'Unknown measure' using errcode = 'P0001'; end if;

  cond := 'd.org_id = $1 and ' || crm_where(src, coalesce(p_def->'conditions', '{}'), p_tz);
  if src = 'lead' then cond := cond || ' and d.lifecycle = ''lead'''; end if;
  if p_def->'period'->>'field' is not null then
    f := crm_field(src, p_def->'period'->>'field');
    pd := crm_as_day(f.expr, f.kind, p_tz);
    if p_def->'period'->>'from' is not null then cond := cond || format(' and %s >= %L::date', pd, p_def->'period'->>'from'); end if;
    if p_def->'period'->>'to' is not null then cond := cond || format(' and %s <= %L::date', pd, p_def->'period'->>'to'); end if;
  end if;
  if p_def->>'owner' is not null then
    cond := cond || format(' and %s = %L::uuid', case src when 'activity' then 'coalesce(d.owner_id, d.created_by)' else 'd.owner_id' end,
      case p_def->>'owner' when 'me' then auth.uid()::text else p_def->>'owner' end);
  end if;
end; $$;

create function public.crm_report(p_org uuid, p_def jsonb, p_tz text default 'UTC')
returns table (g text, s text, v numeric, n bigint)
language plpgsql stable set search_path = public as $$
declare q record;
begin
  q := crm_report_parts(p_def, p_tz);
  return query execute format('select %s, %s, %s, count(*) from %s where %s group by 1, 2 order by 4 desc, 1 limit 1000',
    q.g, q.s, q.v, crm_from(q.src), q.cond) using p_org;
end; $$;

-- The records behind a number. p_at: {"g": ..} and {"s": ..} for one group or part of it.
create function public.crm_report_records(p_org uuid, p_def jsonb, p_at jsonb, p_tz text default 'UTC', p_limit integer default 200)
returns table (id uuid, name text, v numeric, owner_id uuid, at timestamptz, kind text, link_id uuid)
language plpgsql stable set search_path = public as $$
declare q record; f record; v_num text := 'null::numeric'; v_field text := p_def->'measure'->>'field';
begin
  q := crm_report_parts(p_def, p_tz);
  if v_field is not null then f := crm_field(q.src, v_field); v_num := crm_as_number(f.expr, f.kind);
  elsif q.src = 'deal' then v_num := 'd.amount'; end if;
  if p_at ? 'g' then q.cond := q.cond || format(' and %s is not distinct from %L', q.g, p_at->>'g'); end if;
  if p_at ? 's' then q.cond := q.cond || format(' and %s is not distinct from %L', q.s, p_at->>'s'); end if;
  return query execute format('select d.id, %s, round((%s)::numeric, 2), d.owner_id, %s, %s, %s from %s where %s order by 5 desc limit %s',
    case q.src when 'activity' then 'left(coalesce(d.subject, d.body), 160)' else 'd.name' end, v_num,
    case q.src when 'activity' then 'd.happened_at' else 'd.created_at' end,
    case q.src when 'activity' then 'case when d.deal_id is not null then ''deals'' when d.contact_id is not null then ''contacts'' when d.company_id is not null then ''companies'' end'
      when 'deal' then '''deals''' when 'company' then '''companies''' else '''contacts''' end,
    case q.src when 'activity' then 'coalesce(d.deal_id, d.contact_id, d.company_id)' else 'd.id' end,
    crm_from(q.src), q.cond, least(greatest(p_limit, 1), 5000)) using p_org;
end; $$;

-- Each person's work and results between two days.
create function public.crm_performance(p_org uuid, p_from date, p_to date, p_tz text default 'UTC')
returns table (user_id uuid, new_leads bigint, answered bigint, response_hours numeric, calls bigint, emails bigint, meetings bigint,
  notes bigint, followups_done bigint, followups_late bigint, deals_added bigint, won bigint, lost bigint, won_amount numeric,
  cycle_days numeric, open_deals bigint, open_amount numeric)
language sql stable set search_path = public as $$
  with b as (select (p_from::timestamp at time zone p_tz) as f, ((p_to + 1)::timestamp at time zone p_tz) as t),
  leads as (
    select k.owner_id as u, count(*) as n, count(a.h) as ans, percentile_cont(0.5) within group (order by a.h) as med
      from b cross join crm_contacts k
      left join lateral (select extract(epoch from min(x.happened_at) - k.created_at) / 3600 as h from crm_activities x
        where x.org_id = k.org_id and x.contact_id = k.id and x.type in ('call','email','meeting')
          and x.happened_at between k.created_at and now()) a on true
      where k.org_id = p_org and k.created_at >= b.f and k.created_at < b.t group by 1),
  acts as (
    select coalesce(x.owner_id, x.created_by) as u,
        count(*) filter (where x.type = 'call' and x.happened_at >= b.f and x.happened_at < least(b.t, now())) as calls,
        count(*) filter (where x.type = 'email' and x.happened_at >= b.f and x.happened_at < least(b.t, now())) as emails,
        count(*) filter (where x.type = 'meeting' and x.happened_at >= b.f and x.happened_at < least(b.t, now())) as meetings,
        count(*) filter (where x.type = 'note' and x.happened_at >= b.f and x.happened_at < least(b.t, now())) as notes,
        count(*) filter (where x.type = 'task' and x.done_at >= b.f and x.done_at < b.t) as done,
        count(*) filter (where x.type = 'task' and x.done_at is null and x.due_date < (now() at time zone p_tz)::date) as late
      from b cross join crm_activities x where x.org_id = p_org group by 1),
  deals as (
    select d.owner_id as u,
        count(*) filter (where d.created_at >= b.f and d.created_at < b.t) as added,
        count(*) filter (where s.kind = 'won' and d.closed_at >= b.f and d.closed_at < b.t) as won,
        count(*) filter (where s.kind = 'lost' and d.closed_at >= b.f and d.closed_at < b.t) as lost,
        coalesce(sum(d.amount) filter (where s.kind = 'won' and d.closed_at >= b.f and d.closed_at < b.t), 0) as amt,
        avg(extract(epoch from d.closed_at - d.created_at) / 86400) filter (where s.kind = 'won' and d.closed_at >= b.f and d.closed_at < b.t) as cycle,
        count(*) filter (where s.kind = 'open') as open, coalesce(sum(d.amount) filter (where s.kind = 'open'), 0) as open_amt
      from b cross join crm_deals d join crm_stages s on s.id = d.stage_id where d.org_id = p_org group by 1),
  who as (select u from leads union select u from acts union select u from deals)
  select w.u, coalesce(l.n, 0), coalesce(l.ans, 0), round(l.med::numeric, 2), coalesce(a.calls, 0), coalesce(a.emails, 0), coalesce(a.meetings, 0),
      coalesce(a.notes, 0), coalesce(a.done, 0), coalesce(a.late, 0), coalesce(d.added, 0), coalesce(d.won, 0), coalesce(d.lost, 0),
      coalesce(d.amt, 0), round(d.cycle::numeric, 1), coalesce(d.open, 0), coalesce(d.open_amt, 0)
    from who w left join leads l on l.u is not distinct from w.u left join acts a on a.u is not distinct from w.u
    left join deals d on d.u is not distinct from w.u;
$$;

-- How each workflow is doing.
create function public.crm_workflow_totals(p_org uuid)
returns table (workflow_id uuid, runs bigint, waiting bigint, failed bigint, last_at timestamptz)
language sql stable set search_path = public as $$
  select r.workflow_id, count(*), count(*) filter (where r.status = 'waiting'), count(*) filter (where r.status = 'failed'), max(r.created_at)
    from crm_runs r where r.org_id = p_org group by 1;
$$;

-- ------------------------------------------------------------
-- 8. Who may call what. The ones that act without checking are nobody's.
-- ------------------------------------------------------------
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (
      'crm_field','crm_from','crm_as_day','crm_as_number','crm_where','crm_matches','crm_count','set_crm_away','crm_pick','crm_tell',
      'take_crm_outbox','done_crm_outbox','crm_route','crm_route_waiting','note_crm_workflow','stop_crm_runs','crm_fill','crm_step',
      'crm_go_on','crm_start','mark_crm_history','crm_record_changed','crm_tick','can_see_crm_dashboard','can_see_crm_report',
      'share_crm_item','crm_report_parts','crm_report','crm_report_records','crm_performance','crm_workflow_totals') loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (
      'crm_field','crm_from','crm_as_day','crm_as_number','crm_where','crm_count','set_crm_away','take_crm_outbox','done_crm_outbox',
      'crm_route_waiting','can_see_crm_dashboard','can_see_crm_report','share_crm_item','crm_report_parts','crm_report',
      'crm_report_records','crm_performance','crm_workflow_totals') loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
