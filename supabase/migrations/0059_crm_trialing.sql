-- Someone who's trying GetRepair is "Trialing": no longer just a lead, not yet a
-- customer. Chosen by hand, or set by the status their account has.
begin;

alter table public.crm_companies drop constraint crm_companies_lifecycle_check,
  add constraint crm_companies_lifecycle_check check (lifecycle in ('lead','trialing','customer','former','other'));
alter table public.crm_contacts drop constraint crm_contacts_lifecycle_check,
  add constraint crm_contacts_lifecycle_check check (lifecycle in ('lead','trialing','customer','former','other'));

-- As in 0033, but whoever starts with a trial still gets an owner by the
-- routing rules, as a new lead does.
create or replace function public.crm_matches(p_source text, p_id uuid, p_conditions jsonb, p_tz text default 'UTC')
returns boolean language plpgsql stable set search_path = public as $$
declare v boolean;
begin
  execute format('select exists (select 1 from %s where d.id = $1 %s and %s)', crm_from(p_source),
      case p_source when 'lead' then 'and d.lifecycle in (''lead'',''trialing'')' else '' end,
      crm_where(p_source, p_conditions, p_tz)) into v using p_id;
  return v;
end; $$;

create or replace function public.crm_route_waiting(p_org uuid, p_entity text)
returns integer language plpgsql security definer set search_path = public as $$
declare v_id uuid; n integer := 0;
begin
  if not has_org_role(p_org, array['owner','admin']) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_entity not in ('lead','company','deal') then return 0; end if;
  for v_id in execute format('select d.id from %s where d.org_id = $1 and d.owner_id is null %s order by d.created_at desc limit 500',
      crm_from(p_entity), case p_entity when 'lead' then 'and d.lifecycle in (''lead'',''trialing'')' when 'deal' then 'and s.kind = ''open''' else '' end)
      using p_org loop
    if crm_route(p_org, p_entity, v_id) is not null then n := n + 1; end if;
  end loop;
  return n;
end; $$;

create or replace function public.crm_record_changed()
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
      elsif n->>'lifecycle' in ('lead','trialing') then perform crm_route(new.org_id, 'lead', new.id); end if;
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

-- Those on a trial already. It's no news to them: no workflows, no routing.
select set_config('crm.history', '1', true);
update public.crm_contacts k set lifecycle = 'trialing'
  from public.crm_companies c
  where c.org_id = k.org_id and c.id = k.company_id and k.lifecycle = 'lead' and c.getrepair->>'status' ~* 'trial';
update public.crm_companies set lifecycle = 'trialing' where lifecycle = 'lead' and getrepair->>'status' ~* 'trial';

commit;
