-- ============================================================
-- CRM: companies, contacts, deals in pipelines, activities, and a log of every
-- change. Requires 0027 and Postgres 15 or later. Safe to apply before or
-- after deploying the matching app version; until then the CRM says it isn't
-- set up.
--
-- Everyone in the workspace except guests sees and edits everything. Only
-- owners and admins delete records and change pipelines.
-- ============================================================

create function public.can_use_crm(p_org uuid)
returns boolean language sql security definer stable
set search_path = public as $$
  select has_org_role(p_org, array['owner','admin','member']);
$$;
revoke execute on function public.can_use_crm(uuid) from public, anon;
grant  execute on function public.can_use_crm(uuid) to authenticated;

-- How a change is being made. The API signs "via" into its short-lived
-- tokens, so someone using the app can't claim it.
create function public.crm_via()
returns text language sql stable
set search_path = public as $$
  select case
    when auth.uid() is null then 'system'
    when auth.jwt()->>'via' in ('api','mcp') then auth.jwt()->>'via'
    else 'app' end;
$$;

-- ------------------------------------------------------------
-- 1. Pipelines and their stages. The composite keys below make sure a record
-- only ever points at records of its own workspace.
-- ------------------------------------------------------------
create table public.crm_pipelines (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  position   integer not null default 0,
  created_at timestamptz not null default now(),
  unique (org_id, id)
);
create unique index crm_pipelines_name_idx on public.crm_pipelines(org_id, lower(btrim(name)));

create table public.crm_stages (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  pipeline_id uuid not null,
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  kind        text not null default 'open' check (kind in ('open','won','lost')),
  probability integer not null default 0 check (probability between 0 and 100),
  position    integer not null default 0,
  created_at  timestamptz not null default now(),
  foreign key (org_id, pipeline_id) references public.crm_pipelines(org_id, id) on delete cascade,
  unique (org_id, pipeline_id, id)
);
create unique index crm_stages_name_idx on public.crm_stages(pipeline_id, lower(btrim(name)));

-- ------------------------------------------------------------
-- 2. Companies, contacts, deals and activities. owner_id empties when that
-- person leaves the workspace.
-- ------------------------------------------------------------
create table public.crm_companies (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.organizations(id) on delete cascade,
  name             text not null check (char_length(btrim(name)) between 1 and 300),
  domain           text check (char_length(domain) <= 255),
  phone            text check (char_length(phone) <= 60),
  address          text check (char_length(address) <= 500),
  city             text check (char_length(city) <= 120),
  state            text check (char_length(state) <= 120),
  zip              text check (char_length(zip) <= 30),
  country          text check (char_length(country) <= 120),
  industry         text check (char_length(industry) <= 120),
  description      text check (char_length(description) <= 10000),
  lifecycle        text not null default 'lead' check (lifecycle in ('lead','customer','former','other')),
  owner_id         uuid,
  -- Anything else worth keeping, as {"name": value}.
  properties       jsonb not null default '{}'::jsonb
                   check (jsonb_typeof(properties) = 'object' and octet_length(properties::text) <= 65536),
  -- What the GetRepair app reports about this customer. Set through the API only.
  getrepair        jsonb check (jsonb_typeof(getrepair) = 'object' and octet_length(getrepair::text) <= 65536),
  getrepair_org_id text check (char_length(getrepair_org_id) between 1 and 100),
  hubspot_id       text check (char_length(hubspot_id) between 1 and 100),
  created_by       uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  search           text generated always as (lower(
                     name || ' ' || coalesce(domain,'') || ' ' || coalesce(phone,'') || ' ' || coalesce(city,''))) stored,
  foreign key (org_id, owner_id) references public.organization_members(org_id, user_id)
    on delete set null (owner_id),
  unique (org_id, id)
);
create index crm_companies_created_idx on public.crm_companies(org_id, created_at desc);
create index crm_companies_domain_idx on public.crm_companies(org_id, lower(domain)) where domain is not null;
create index crm_companies_owner_idx on public.crm_companies(org_id, owner_id);
create unique index crm_companies_getrepair_idx on public.crm_companies(org_id, getrepair_org_id);
create unique index crm_companies_hubspot_idx on public.crm_companies(org_id, hubspot_id);

create table public.crm_contacts (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  first_name  text check (char_length(first_name) <= 120),
  last_name   text check (char_length(last_name) <= 120),
  email       text check (char_length(email) <= 320 and email ~ '^[^\s@]+@[^\s@]+$'),
  phone       text check (char_length(phone) <= 60),
  job_title   text check (char_length(job_title) <= 200),
  description text check (char_length(description) <= 10000),
  lifecycle   text not null default 'lead' check (lifecycle in ('lead','customer','former','other')),
  company_id  uuid,
  owner_id    uuid,
  properties  jsonb not null default '{}'::jsonb
              check (jsonb_typeof(properties) = 'object' and octet_length(properties::text) <= 65536),
  hubspot_id  text check (char_length(hubspot_id) between 1 and 100),
  created_by  uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  name        text generated always as (coalesce(
                nullif(btrim(coalesce(first_name,'') || ' ' || coalesce(last_name,'')), ''), email, phone)) stored,
  search      text generated always as (lower(
                coalesce(first_name,'') || ' ' || coalesce(last_name,'') || ' ' ||
                coalesce(email,'') || ' ' || coalesce(phone,''))) stored,
  constraint crm_contacts_someone check (
    btrim(coalesce(first_name,'') || coalesce(last_name,'') || coalesce(email,'') || coalesce(phone,'')) <> ''),
  foreign key (org_id, company_id) references public.crm_companies(org_id, id)
    on delete set null (company_id),
  foreign key (org_id, owner_id) references public.organization_members(org_id, user_id)
    on delete set null (owner_id),
  unique (org_id, id)
);
create index crm_contacts_created_idx on public.crm_contacts(org_id, created_at desc);
create index crm_contacts_company_idx on public.crm_contacts(org_id, company_id);
create index crm_contacts_owner_idx on public.crm_contacts(org_id, owner_id);
create unique index crm_contacts_email_idx on public.crm_contacts(org_id, lower(email));
create unique index crm_contacts_hubspot_idx on public.crm_contacts(org_id, hubspot_id);

create table public.crm_deals (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.organizations(id) on delete cascade,
  name             text not null check (char_length(btrim(name)) between 1 and 300),
  pipeline_id      uuid not null,
  stage_id         uuid not null,
  amount           numeric(14,2) check (amount >= 0),
  close_date       date,
  description      text check (char_length(description) <= 10000),
  lost_reason      text check (char_length(lost_reason) <= 1000),
  company_id       uuid,
  contact_id       uuid,
  owner_id         uuid,
  properties       jsonb not null default '{}'::jsonb
                   check (jsonb_typeof(properties) = 'object' and octet_length(properties::text) <= 65536),
  hubspot_id       text check (char_length(hubspot_id) between 1 and 100),
  stage_entered_at timestamptz not null default now(),
  -- When it was won or lost.
  closed_at        timestamptz,
  created_by       uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  search           text generated always as (lower(name)) stored,
  -- Checked at the end of the transaction, so a whole workspace can go at once.
  foreign key (org_id, pipeline_id, stage_id) references public.crm_stages(org_id, pipeline_id, id)
    deferrable initially deferred,
  foreign key (org_id, company_id) references public.crm_companies(org_id, id)
    on delete set null (company_id),
  foreign key (org_id, contact_id) references public.crm_contacts(org_id, id)
    on delete set null (contact_id),
  foreign key (org_id, owner_id) references public.organization_members(org_id, user_id)
    on delete set null (owner_id),
  unique (org_id, id)
);
create index crm_deals_stage_idx on public.crm_deals(org_id, pipeline_id, stage_id, stage_entered_at desc);
create index crm_deals_company_idx on public.crm_deals(org_id, company_id);
create index crm_deals_contact_idx on public.crm_deals(org_id, contact_id);
create index crm_deals_owner_idx on public.crm_deals(org_id, owner_id);
create unique index crm_deals_hubspot_idx on public.crm_deals(org_id, hubspot_id);

create table public.crm_activities (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  type        text not null check (type in ('note','call','email','meeting','task')),
  subject     text check (char_length(subject) <= 500),
  body        text check (char_length(body) <= 100000),
  -- When it happened, or takes place.
  happened_at timestamptz not null default now(),
  -- Follow-ups (type task) only.
  due_date    date,
  done_at     timestamptz,
  company_id  uuid,
  contact_id  uuid,
  deal_id     uuid,
  owner_id    uuid,
  hubspot_id  text check (char_length(hubspot_id) between 1 and 100),
  created_by  uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (btrim(coalesce(subject,'') || coalesce(body,'')) <> ''),
  check (type = 'task' or (due_date is null and done_at is null)),
  foreign key (org_id, company_id) references public.crm_companies(org_id, id)
    on delete set null (company_id),
  foreign key (org_id, contact_id) references public.crm_contacts(org_id, id)
    on delete set null (contact_id),
  foreign key (org_id, deal_id) references public.crm_deals(org_id, id)
    on delete set null (deal_id),
  foreign key (org_id, owner_id) references public.organization_members(org_id, user_id)
    on delete set null (owner_id)
);
create index crm_activities_org_idx on public.crm_activities(org_id, happened_at desc);
create index crm_activities_company_idx on public.crm_activities(org_id, company_id, happened_at desc);
create index crm_activities_contact_idx on public.crm_activities(org_id, contact_id, happened_at desc);
create index crm_activities_deal_idx on public.crm_activities(org_id, deal_id, happened_at desc);
create index crm_activities_open_idx on public.crm_activities(org_id, owner_id, due_date)
  where type = 'task' and done_at is null;
create unique index crm_activities_hubspot_idx on public.crm_activities(org_id, hubspot_id);

-- ------------------------------------------------------------
-- 3. The change log. Nobody can write to it: the triggers below do, in the
-- same transaction as the change, so there is no change without an entry.
-- ------------------------------------------------------------
create table public.crm_changes (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references public.organizations(id) on delete cascade,
  entity     text not null,
  record_id  uuid not null,
  -- What the record was called, for when it's gone.
  label      text,
  action     text not null check (action in ('created','updated','deleted')),
  -- {"field": [before, after]}
  changes    jsonb not null,
  actor_id   uuid references public.profiles(id) on delete set null,
  via        text not null,
  -- Which API key, when it came through one.
  api_key    text,
  created_at timestamptz not null default now()
);
create index crm_changes_org_idx on public.crm_changes(org_id, id desc);
create index crm_changes_record_idx on public.crm_changes(record_id, id desc);

create function public.log_crm_change()
returns trigger language plpgsql security definer
set search_path = public as $$
declare
  o jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
  n jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end;
  r jsonb := case when tg_op = 'DELETE' then o else n end;
  org uuid := (r->>'org_id')::uuid;
  diff jsonb;
begin
  -- The whole workspace is being deleted, and its log with it.
  if not exists (select 1 from organizations where id = org) then return null; end if;

  select jsonb_object_agg(k, jsonb_build_array(o->k, n->k)) into diff
    from jsonb_object_keys(r) k
    where k not in ('id','org_id','search','created_at','created_by','updated_at','stage_entered_at')
      and coalesce(o->k, 'null'::jsonb) <> coalesce(n->k, 'null'::jsonb);
  if diff is null and tg_op = 'UPDATE' then return null; end if;

  insert into crm_changes (org_id, entity, record_id, label, action, changes, actor_id, via, api_key)
  values (org, tg_argv[0], (r->>'id')::uuid,
          left(coalesce(r->>'name', r->>'subject', r->>'body'), 200),
          case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end,
          coalesce(diff, '{}'::jsonb),
          (select p.id from profiles p where p.id = auth.uid()),
          crm_via(),
          (select k.name from api_keys k
            where crm_via() <> 'app' and k.id::text = auth.jwt()->>'api_key'));
  return null;
end; $$;
revoke execute on function public.log_crm_change() from public, anon, authenticated;

create trigger trg_log after insert or update or delete on public.crm_pipelines
  for each row execute function public.log_crm_change('pipeline');
create trigger trg_log after insert or update or delete on public.crm_stages
  for each row execute function public.log_crm_change('stage');
create trigger trg_log after insert or update or delete on public.crm_companies
  for each row execute function public.log_crm_change('company');
create trigger trg_log after insert or update or delete on public.crm_contacts
  for each row execute function public.log_crm_change('contact');
create trigger trg_log after insert or update or delete on public.crm_deals
  for each row execute function public.log_crm_change('deal');
create trigger trg_log after insert or update or delete on public.crm_activities
  for each row execute function public.log_crm_change('activity');

create trigger trg_touch before update on public.crm_companies
  for each row execute function public.touch_updated_at();
create trigger trg_touch before update on public.crm_contacts
  for each row execute function public.touch_updated_at();
create trigger trg_touch before update on public.crm_deals
  for each row execute function public.touch_updated_at();
create trigger trg_touch before update on public.crm_activities
  for each row execute function public.touch_updated_at();

-- ------------------------------------------------------------
-- 4. Rules
-- ------------------------------------------------------------
-- A deal's dates follow its stage.
create function public.track_deal_stage()
returns trigger language plpgsql security definer
set search_path = public as $$
declare v_kind text := (select kind from crm_stages where id = new.stage_id);
begin
  if tg_op = 'UPDATE' then
    if new.stage_id is not distinct from old.stage_id then return new; end if;
    new.stage_entered_at := now();
    new.closed_at := null;
  end if;
  new.closed_at := case when v_kind in ('won','lost') then coalesce(new.closed_at, now()) end;
  if v_kind is distinct from 'lost' then new.lost_reason := null; end if;
  return new;
end; $$;
revoke execute on function public.track_deal_stage() from public, anon, authenticated;
create trigger trg_deal_stage before insert or update on public.crm_deals
  for each row execute function public.track_deal_stage();

-- Subscription facts come from the GetRepair app, never from typing them in.
create function public.guard_getrepair_facts()
returns trigger language plpgsql
set search_path = public as $$
begin
  if crm_via() = 'app' and (
       (tg_op = 'INSERT' and (new.getrepair is not null or new.getrepair_org_id is not null))
    or (tg_op = 'UPDATE' and (new.getrepair is distinct from old.getrepair
                              or new.getrepair_org_id is distinct from old.getrepair_org_id))) then
    raise exception 'GetRepair details can only be set through the API' using errcode = 'P0001';
  end if;
  return new;
end; $$;
create trigger trg_getrepair before insert or update on public.crm_companies
  for each row execute function public.guard_getrepair_facts();

-- ------------------------------------------------------------
-- 5. Access
-- ------------------------------------------------------------
alter table public.crm_pipelines  enable row level security;
alter table public.crm_stages     enable row level security;
alter table public.crm_companies  enable row level security;
alter table public.crm_contacts   enable row level security;
alter table public.crm_deals      enable row level security;
alter table public.crm_activities enable row level security;
alter table public.crm_changes    enable row level security;

do $$
declare t text;
begin
  foreach t in array array['crm_pipelines','crm_stages'] loop
    execute format('create policy "crm: read" on public.%I for select to authenticated using (can_use_crm(org_id))', t);
    execute format('create policy "crm: admins add" on public.%I for insert to authenticated with check (has_org_role(org_id, array[''owner'',''admin'']))', t);
    execute format('create policy "crm: admins change" on public.%I for update to authenticated using (has_org_role(org_id, array[''owner'',''admin'']))', t);
    execute format('create policy "crm: admins delete" on public.%I for delete to authenticated using (has_org_role(org_id, array[''owner'',''admin'']))', t);
  end loop;
  foreach t in array array['crm_companies','crm_contacts','crm_deals','crm_activities'] loop
    execute format('create policy "crm: read" on public.%I for select to authenticated using (can_use_crm(org_id))', t);
    execute format('create policy "crm: add" on public.%I for insert to authenticated with check (can_use_crm(org_id) and created_by = auth.uid())', t);
    execute format('create policy "crm: change" on public.%I for update to authenticated using (can_use_crm(org_id))', t);
    execute format('create policy "crm: admins delete" on public.%I for delete to authenticated using (has_org_role(org_id, array[''owner'',''admin'']))', t);
  end loop;
end $$;
create policy "crm: read" on public.crm_changes for select to authenticated using (can_use_crm(org_id));

revoke all on public.crm_pipelines, public.crm_stages, public.crm_companies, public.crm_contacts,
  public.crm_deals, public.crm_activities, public.crm_changes from anon, authenticated;
grant select on public.crm_pipelines, public.crm_stages, public.crm_companies, public.crm_contacts,
  public.crm_deals, public.crm_activities, public.crm_changes to authenticated;
grant delete on public.crm_pipelines, public.crm_stages, public.crm_companies, public.crm_contacts,
  public.crm_deals, public.crm_activities to authenticated;

-- No one changes a record's workspace, author or timestamps. created_at can be
-- given for a new record, for history brought over from elsewhere; the log
-- still shows when it really arrived.
grant insert (org_id, name, position) on public.crm_pipelines to authenticated;
grant update (name, position) on public.crm_pipelines to authenticated;
grant insert (org_id, pipeline_id, name, kind, probability, position) on public.crm_stages to authenticated;
grant update (name, kind, probability, position) on public.crm_stages to authenticated;

grant insert (org_id, name, domain, phone, address, city, state, zip, country, industry, description,
  lifecycle, owner_id, properties, getrepair, getrepair_org_id, hubspot_id, created_at)
  on public.crm_companies to authenticated;
grant update (name, domain, phone, address, city, state, zip, country, industry, description,
  lifecycle, owner_id, properties, getrepair, getrepair_org_id, hubspot_id)
  on public.crm_companies to authenticated;

grant insert (org_id, first_name, last_name, email, phone, job_title, description, lifecycle,
  company_id, owner_id, properties, hubspot_id, created_at) on public.crm_contacts to authenticated;
grant update (first_name, last_name, email, phone, job_title, description, lifecycle,
  company_id, owner_id, properties, hubspot_id) on public.crm_contacts to authenticated;

grant insert (org_id, name, pipeline_id, stage_id, amount, close_date, description, lost_reason,
  company_id, contact_id, owner_id, properties, hubspot_id, closed_at, created_at)
  on public.crm_deals to authenticated;
grant update (name, pipeline_id, stage_id, amount, close_date, description, lost_reason,
  company_id, contact_id, owner_id, properties, hubspot_id) on public.crm_deals to authenticated;

grant insert (org_id, type, subject, body, happened_at, due_date, done_at, company_id, contact_id,
  deal_id, owner_id, hubspot_id, created_at) on public.crm_activities to authenticated;
grant update (subject, body, happened_at, due_date, done_at, company_id, contact_id, deal_id,
  owner_id, hubspot_id) on public.crm_activities to authenticated;

-- Saved list filters: the page's address parameters under a name.
create table public.crm_views (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  created_by uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  section    text not null check (section in ('leads','contacts','companies','deals','activities')),
  name       text not null check (char_length(btrim(name)) between 1 and 60),
  params     text not null check (char_length(params) <= 2000),
  shared     boolean not null default false,
  created_at timestamptz not null default now()
);
create index crm_views_org_idx on public.crm_views(org_id, section);
alter table public.crm_views enable row level security;
create policy "crm views: read own or shared" on public.crm_views
  for select to authenticated using (can_use_crm(org_id) and (shared or created_by = auth.uid()));
create policy "crm views: add own" on public.crm_views
  for insert to authenticated with check (can_use_crm(org_id) and created_by = auth.uid());
create policy "crm views: delete own, admins shared" on public.crm_views
  for delete to authenticated using (can_use_crm(org_id) and (created_by = auth.uid()
    or (shared and has_org_role(org_id, array['owner','admin']))));
revoke all on public.crm_views from anon, authenticated;
grant select, delete on public.crm_views to authenticated;
grant insert (org_id, section, name, params, shared) on public.crm_views to authenticated;

-- ------------------------------------------------------------
-- 6. Totals. Runs as the caller, so RLS decides what counts.
-- ------------------------------------------------------------
create function public.crm_stage_totals(p_org uuid, p_owner uuid default null, p_search text default null)
returns table (pipeline_id uuid, stage_id uuid, deals bigint, amount numeric)
language sql stable set search_path = public as $$
  select d.pipeline_id, d.stage_id, count(*), coalesce(sum(d.amount), 0)
    from crm_deals d
    where d.org_id = p_org
      and (p_owner is null or d.owner_id = p_owner)
      and (p_search is null or strpos(d.search, lower(p_search)) > 0)
    group by 1, 2;
$$;
revoke execute on function public.crm_stage_totals(uuid, uuid, text) from public, anon;
grant  execute on function public.crm_stage_totals(uuid, uuid, text) to authenticated;

-- Deals won and lost, and activities logged, per person since a moment.
create function public.crm_people_totals(p_org uuid, p_since timestamptz)
returns table (owner_id uuid, won bigint, lost bigint, won_amount numeric, activities bigint)
language sql stable set search_path = public as $$
  select person, sum(w)::bigint, sum(l)::bigint, sum(amt), sum(a)::bigint from (
    select d.owner_id as person, (s.kind = 'won')::int as w, (s.kind = 'lost')::int as l,
           case when s.kind = 'won' then coalesce(d.amount, 0) else 0 end as amt, 0 as a
      from crm_deals d join crm_stages s on s.id = d.stage_id
      where d.org_id = p_org and d.closed_at >= p_since
    union all
    select x.created_by, 0, 0, 0, 1 from crm_activities x
      where x.org_id = p_org and x.happened_at >= p_since and x.happened_at <= now()
  ) t group by person;
$$;
revoke execute on function public.crm_people_totals(uuid, timestamptz) from public, anon;
grant  execute on function public.crm_people_totals(uuid, timestamptz) to authenticated;

-- A new pipeline with its stages, all or nothing.
create function public.create_crm_pipeline(p_org uuid, p_name text, p_stages jsonb)
returns uuid language plpgsql
set search_path = public as $$
declare v_id uuid;
begin
  if jsonb_typeof(p_stages) <> 'array' or jsonb_array_length(p_stages) not between 1 and 30 then
    raise exception 'A pipeline needs 1 to 30 stages' using errcode = 'P0001';
  end if;
  insert into crm_pipelines (org_id, name, position)
    values (p_org, p_name, (select count(*) from crm_pipelines where org_id = p_org))
    returning id into v_id;
  insert into crm_stages (org_id, pipeline_id, name, kind, probability, position)
    select p_org, v_id, s->>'name', coalesce(s->>'kind', 'open'),
           coalesce((s->>'probability')::int, case s->>'kind' when 'won' then 100 else 0 end), i
      from jsonb_array_elements(p_stages) with ordinality as t(s, i);
  return v_id;
end; $$;
revoke execute on function public.create_crm_pipeline(uuid, text, jsonb) from public, anon;
grant  execute on function public.create_crm_pipeline(uuid, text, jsonb) to authenticated;
