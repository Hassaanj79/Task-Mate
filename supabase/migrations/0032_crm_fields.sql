-- ============================================================
-- CRM fields: a workspace's own fields on companies, contacts (leads included)
-- and deals, and changes to the built-in ones: another name, order, hidden,
-- required. Requires 0029. Safe to apply before or after deploying the
-- matching app version; until it is applied, the built-in fields are as they were.
--
-- A record's values for these fields are in its `properties`, by the field's key.
-- ============================================================
create table public.crm_fields (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  entity     text not null check (entity in ('company','contact','deal')),
  key        text not null check (char_length(key) between 1 and 100),
  -- false: a change to a built-in field. What isn't changed is empty here.
  custom     boolean not null,
  label      text check (char_length(btrim(label)) between 1 and 80),
  type       text check (type in ('text','area','number','money','date','select','yesno','url','email','tel')),
  options    text[] not null default '{}' check (cardinality(options) <= 200),
  required   boolean not null default false,
  hidden     boolean not null default false,
  -- For contacts: everyone, only leads, or only the others.
  applies_to text not null default 'all' check (applies_to in ('all','leads','others')),
  position   integer,
  created_at timestamptz not null default now(),
  check (custom = (type is not null)),
  check (not custom or label is not null),
  check (entity = 'contact' or applies_to = 'all'),
  unique (org_id, entity, key)
);
create unique index crm_fields_label_idx on public.crm_fields(org_id, entity, lower(btrim(label)));

alter table public.crm_fields enable row level security;
create policy "crm: read" on public.crm_fields for select to authenticated using (can_use_crm(org_id));
create policy "crm: admins add" on public.crm_fields for insert to authenticated
  with check (has_org_role(org_id, array['owner','admin']));
create policy "crm: admins change" on public.crm_fields for update to authenticated
  using (has_org_role(org_id, array['owner','admin']));
create policy "crm: admins delete" on public.crm_fields for delete to authenticated
  using (has_org_role(org_id, array['owner','admin']));
revoke all on public.crm_fields from anon, authenticated;
grant select, delete on public.crm_fields to authenticated;
grant insert (org_id, entity, key, custom, label, type, options, required, hidden, applies_to, position)
  on public.crm_fields to authenticated;
-- The kind of value stays: what's saved in the records wouldn't fit another.
grant update (label, options, required, hidden, applies_to, position) on public.crm_fields to authenticated;

-- ------------------------------------------------------------
-- The change log, as in 0029, now also knowing a field by its label.
-- ------------------------------------------------------------
create or replace function public.log_crm_change()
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
          left(coalesce(r->>'name', r->>'subject', r->>'body', r->>'label', r->>'key'), 200),
          case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end,
          coalesce(diff, '{}'::jsonb),
          (select p.id from profiles p where p.id = auth.uid()),
          crm_via(),
          (select k.name from api_keys k
            where crm_via() <> 'app' and k.id::text = auth.jwt()->>'api_key'));
  return null;
end; $$;

-- Moving fields up and down isn't worth an entry for every one of them.
create trigger trg_log_add after insert on public.crm_fields
  for each row when (new.custom or new.label is not null or new.required or new.hidden or new.applies_to <> 'all')
  execute function public.log_crm_change('field');
create trigger trg_log_change after update on public.crm_fields
  for each row when ((old.label, old.options, old.required, old.hidden, old.applies_to)
    is distinct from (new.label, new.options, new.required, new.hidden, new.applies_to))
  execute function public.log_crm_change('field');
create trigger trg_log_delete after delete on public.crm_fields
  for each row execute function public.log_crm_change('field');

-- ------------------------------------------------------------
-- All of these run as the caller, so the policies decide what's allowed.
-- ------------------------------------------------------------
-- Puts fields in this order. Built-in ones get a row to keep their place.
create function public.order_crm_fields(p_org uuid, p_entity text, p_keys text[])
returns void language sql
set search_path = public as $$
  insert into crm_fields (org_id, entity, key, custom, position)
    select p_org, p_entity, k, false, i from unnest(p_keys) with ordinality t(k, i)
  on conflict (org_id, entity, key) do update set position = excluded.position;
$$;
revoke execute on function public.order_crm_fields(uuid, text, text[]) from public, anon;
grant  execute on function public.order_crm_fields(uuid, text, text[]) to authenticated;

-- Deletes a workspace's own field together with its value in every record.
-- The change log keeps each value.
create function public.delete_crm_field(p_id uuid)
returns boolean language plpgsql
set search_path = public as $$
declare f crm_fields;
begin
  delete from crm_fields where id = p_id and custom returning * into f;
  if not found then return false; end if;
  execute format('update %I set properties = properties - $1 where org_id = $2 and properties ? $1',
      case f.entity when 'company' then 'crm_companies' when 'contact' then 'crm_contacts' else 'crm_deals' end)
    using f.key, f.org_id;
  return true;
end; $$;
revoke execute on function public.delete_crm_field(uuid) from public, anon;
grant  execute on function public.delete_crm_field(uuid) to authenticated;

-- Which properties the records have, and how many have each.
create function public.crm_property_counts(p_org uuid)
returns table (entity text, key text, records bigint)
language sql stable set search_path = public as $$
  select t.entity, k, count(*) from (
    select 'company' as entity, properties from crm_companies where org_id = p_org
    union all select 'contact', properties from crm_contacts where org_id = p_org
    union all select 'deal', properties from crm_deals where org_id = p_org
  ) t, jsonb_object_keys(t.properties) k
  group by 1, 2;
$$;
revoke execute on function public.crm_property_counts(uuid) from public, anon;
grant  execute on function public.crm_property_counts(uuid) to authenticated;
