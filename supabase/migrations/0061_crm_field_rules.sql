-- A field with choices can be filled in by rules: "Health is Risky when the last
-- login was more than 14 days ago". The rules are looked at every five minutes, so
-- they also notice when nothing happens. Workflows on that field do the rest, such
-- as a task for the owner.
begin;

-- ------------------------------------------------------------
-- 1. What the GetRepair app sends about a company, as fields for conditions and
-- reports: "g:last_login". Keep the list in step with lib/crm/query.ts.
-- ------------------------------------------------------------
create function public.crm_fact(p_facts jsonb, p_key text)
returns text language sql immutable set search_path = public as $$
  select case lower(v) when 'yes' then 'true' when 'no' then 'false' else v end
    from (select coalesce(p_facts->>p_key, p_facts->>('getrepair_' || p_key)) v) x;
$$;
create function public.crm_fact_sql(p_alias text, p_key text)
returns text language plpgsql immutable set search_path = public as $$
declare v text; v_limit text;
begin
  -- How much of the weekly Iris limit is used, in percent.
  if p_key <> 'iris_percent_week' then return format('crm_fact(%I.getrepair, %L)', p_alias, p_key); end if;
  v := crm_as_number(crm_fact_sql(p_alias, 'iris_spend_week'), 'prop');
  v_limit := crm_as_number(crm_fact_sql(p_alias, 'iris_limit_week'), 'prop');
  return format('round(100 * %s / nullif(%s, 0), 1)::text', v, v_limit);
end; $$;

-- As in 0033, with what GetRepair sends.
create or replace function public.crm_field(p_source text, p_field text, out expr text, out kind text)
language plpgsql immutable set search_path = public as $$
begin
  if p_field like 'p:_%' and p_source <> 'activity' then
    expr := format('(d.properties->>%L)', substr(p_field, 3)); kind := 'prop'; return;
  elsif p_field like 'company:p:_%' and p_source in ('contact','lead','deal') then
    expr := format('(c.properties->>%L)', substr(p_field, 11)); kind := 'prop'; return;
  elsif p_field like 'g:_%' and p_source = 'company' then
    expr := crm_fact_sql('d', substr(p_field, 3)); kind := 'prop'; return;
  elsif p_field like 'company:g:_%' and p_source in ('contact','lead','deal') then
    expr := crm_fact_sql('c', substr(p_field, 11)); kind := 'prop'; return;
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

-- As in 0033, which skipped the 29th, 30th and 31st of every month.
create function public.crm_day(p_text text)
returns date language sql immutable set search_path = public as $$
  select case when p_text ~ '^(?!0000)\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])' then
    case when substr(p_text, 9, 2)::int <= extract(day from (left(p_text, 7) || '-01')::date + interval '1 month -1 day')
      then left(p_text, 10)::date end end;
$$;
create or replace function public.crm_as_day(p_expr text, p_kind text, p_tz text)
returns text language sql immutable set search_path = public as $$
  select case p_kind
    when 'date' then p_expr
    when 'time' then format('((%s) at time zone %L)::date', p_expr, p_tz)
    when 'prop' then format('crm_day(%s)', p_expr)
    else 'null::date' end;
$$;

-- ------------------------------------------------------------
-- 2. The rules of a field: {"only": conditions, "set": [{"value", "conditions"}], "otherwise": value or null}
-- The first of "set" that fits gives the value. Records outside "only" have none.
-- ------------------------------------------------------------
alter table public.crm_fields add column rules jsonb check (jsonb_typeof(rules) = 'object' and octet_length(rules::text) <= 40000);
grant insert (rules), update (rules) on public.crm_fields to authenticated;

create function public.check_crm_rules()
returns trigger language plpgsql set search_path = public as $$
declare s jsonb; r jsonb; v_other text;
begin
  if new.rules is null then return new; end if;
  if not new.custom or new.type <> 'select' then raise exception 'Only a field with choices can have rules' using errcode = 'P0001'; end if;
  if jsonb_typeof(new.rules->'set') is distinct from 'array' or jsonb_array_length(new.rules->'set') not between 1 and 20 then
    raise exception 'Add between 1 and 20 rules' using errcode = 'P0001';
  end if;
  if new.rules->>'otherwise' is not null and not new.rules->>'otherwise' = any(new.options) then
    raise exception 'The rules use “%”, which isn''t one of the choices', new.rules->>'otherwise' using errcode = 'P0001';
  end if;
  for s in select * from jsonb_array_elements(new.rules->'set') loop
    if s->>'value' is null or not s->>'value' = any(new.options) then
      raise exception 'The rules use “%”, which isn''t one of the choices', coalesce(s->>'value', '') using errcode = 'P0001';
    end if;
    if jsonb_typeof(s->'conditions'->'rules') is distinct from 'array' or jsonb_array_length(s->'conditions'->'rules') = 0 then
      raise exception 'Say when it is “%”', s->>'value' using errcode = 'P0001';
    end if;
    -- Says so when a condition can't be worked out.
    perform crm_where(new.entity, s->'conditions');
  end loop;
  perform crm_where(new.entity, coalesce(new.rules->'only', '{}'));

  -- Fields with rules that look at each other could go back and forth for ever.
  for r in select x from jsonb_path_query(new.rules, '$.**.rules[*]') x loop
    if r->>'field' = 'updated_at' then raise exception 'Rules can''t look at when a record was last changed' using errcode = 'P0001'; end if;
    if r->>'field' = 'p:' || new.key then raise exception 'Rules can''t look at the field they fill in' using errcode = 'P0001'; end if;
    select label into v_other from crm_fields where org_id = new.org_id and entity = new.entity and id <> new.id
      and rules is not null and 'p:' || key = r->>'field';
    if found then raise exception 'Rules can''t look at %, which has rules itself', v_other using errcode = 'P0001'; end if;
  end loop;
  select label into v_other from crm_fields f where org_id = new.org_id and entity = new.entity and id <> new.id
    and exists (select 1 from jsonb_path_query(f.rules, '$.**.rules[*]') x where x->>'field' = 'p:' || new.key) limit 1;
  if found then raise exception 'The rules of % look at this field, so it can''t have rules itself', v_other using errcode = 'P0001'; end if;
  return new;
end; $$;
create trigger trg_check_rules before insert or update of rules, options on public.crm_fields
  for each row execute function public.check_crm_rules();

-- Gives every record the value it should have now, and says how many changed.
create function public.crm_apply_rules(f public.crm_fields, p_quiet boolean)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_table text := case f.entity when 'company' then 'crm_companies' when 'contact' then 'crm_contacts' else 'crm_deals' end;
  v_by text := coalesce(current_setting('crm.by', true), '');
  v_history text := coalesce(current_setting('crm.history', true), '');
  v_zone text; v_value text; s jsonb; n integer;
begin
  if f.rules is null then return 0; end if;
  select z.name into v_zone from organization_members m join profiles p on p.id = m.user_id
    join pg_timezone_names z on z.name = p.timezone where m.org_id = f.org_id and m.role = 'owner' order by p.id limit 1;
  v_zone := coalesce(v_zone, 'UTC');
  v_value := format('case when not %s then null', crm_where(f.entity, coalesce(f.rules->'only', '{}'), v_zone));
  for s in select * from jsonb_array_elements(f.rules->'set') loop
    v_value := v_value || format(' when %s then %L', crm_where(f.entity, s->'conditions', v_zone), s->>'value');
  end loop;
  v_value := v_value || format(' else %L end', f.rules->>'otherwise');

  perform set_config('crm.by', 'workflow:Rules of ' || f.label, true);
  if p_quiet then perform set_config('crm.history', '1', true); end if;
  execute format('update %I t set properties = case when x.v is null then t.properties - $2::text
        else t.properties || jsonb_build_object($2::text, x.v) end
      from (select d.id, (%s)::text as v from %s where d.org_id = $1) x
      where t.id = x.id and t.org_id = $1 and t.properties->>$2::text is distinct from x.v', v_table, v_value, crm_from(f.entity))
    using f.org_id, f.key;
  get diagnostics n = row_count;
  perform set_config('crm.by', v_by, true);
  perform set_config('crm.history', v_history, true);
  return n;
end; $$;

-- New rules count right away. That fills in many records at once, so it starts no
-- workflows: for those there's run_crm_workflow below.
create function public.crm_rules_changed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.rules is not null and (tg_op = 'INSERT' or new.rules is distinct from old.rules) then perform crm_apply_rules(new, true); end if;
  return null;
end; $$;
create trigger trg_rules after insert or update of rules on public.crm_fields
  for each row execute function public.crm_rules_changed();

create function public.crm_rules_tick()
returns void language plpgsql security definer set search_path = public as $$
declare f crm_fields;
begin
  for f in select * from crm_fields where rules is not null order by org_id, created_at loop
    begin perform crm_apply_rules(f, false);
    exception when others then raise warning 'crm rules %: %', f.id, sqlerrm;
    end;
  end loop;
end; $$;

-- As in 0060, now also when the rules change.
drop trigger trg_log_change on public.crm_fields;
create trigger trg_log_change after update on public.crm_fields
  for each row when ((old.label, old.options, old.required, old.hidden, old.applies_to, old.section, old.rules)
    is distinct from (new.label, new.options, new.required, new.hidden, new.applies_to, new.section, new.rules))
  execute function public.log_crm_change('field');

-- ------------------------------------------------------------
-- 3. A workflow for what meets its conditions already, without waiting for a
-- change. Leaves out what it ran for before, so pressing twice does no harm.
-- ------------------------------------------------------------
create function public.run_crm_workflow(p_id uuid, p_only_count boolean default false)
returns integer language plpgsql security definer set search_path = public as $$
declare w crm_workflows; v record; n integer := 0; v_from text;
begin
  select * into w from crm_workflows where id = p_id;
  if w.id is null or not has_org_role(w.org_id, array['owner','admin']) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if w.trigger->>'type' not in ('added','changed') then
    raise exception 'This workflow starts at its own time' using errcode = 'P0001';
  end if;
  v_from := format('from %s where d.org_id = $1 and %s and not exists (select 1 from crm_runs x where x.workflow_id = $2 and x.record_id = d.id)',
    crm_from(w.entity), crm_where(w.entity, w.conditions));
  if p_only_count then
    execute 'select count(*) ' || v_from into n using w.org_id, w.id;
    return n;
  end if;
  if not w.enabled then raise exception 'Turn the workflow on first' using errcode = 'P0001'; end if;
  for v in execute 'select d.id, d.name ' || v_from || ' order by d.created_at limit 200' using w.org_id, w.id loop
    perform crm_start(w, v.id, left(v.name, 200), 0);
    n := n + 1;
  end loop;
  return n;
end; $$;

revoke execute on function public.crm_apply_rules(public.crm_fields, boolean), public.crm_rules_changed(),
  public.crm_rules_tick(), public.check_crm_rules() from public, anon, authenticated;
revoke execute on function public.run_crm_workflow(uuid, boolean) from public, anon;
grant execute on function public.run_crm_workflow(uuid, boolean) to authenticated;

select cron.schedule('crm-rules', '*/5 * * * *', $$select public.crm_rules_tick()$$);

commit;
