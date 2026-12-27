-- ============================================================
-- The CRM's home page, as admins set it up: one for everyone, and optionally
-- another one for single people. Requires 0033. Safe to apply before or after
-- deploying the matching app version; until then everyone has the standard one.
-- ============================================================

create table public.crm_homes (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  -- null: everyone without one of their own.
  user_id    uuid,
  -- [{"type": "leads", "width": 2}, {"type": "report", "report_id": "…", "width": 2}], in order.
  blocks     jsonb not null check (jsonb_typeof(blocks) = 'array' and jsonb_array_length(blocks) <= 30
             and octet_length(blocks::text) <= 10000),
  foreign key (org_id, user_id) references public.organization_members(org_id, user_id) on delete cascade
);
create unique index crm_homes_one_idx on public.crm_homes(org_id, coalesce(user_id, '00000000-0000-0000-0000-000000000000'));
alter table public.crm_homes enable row level security;
create policy "crm: read own" on public.crm_homes for select to authenticated
  using (can_use_crm(org_id) and (user_id is null or user_id = auth.uid() or has_org_role(org_id, array['owner','admin'])));
-- Changed only by set_crm_home.
revoke all on public.crm_homes from anon, authenticated;
grant select on public.crm_homes to authenticated;

-- As in 0033, and: a report on someone's home page is seen by them.
create or replace function public.can_see_crm_report(p_id uuid, p_edit boolean default false)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from crm_reports r where r.id = p_id and can_use_crm(r.org_id)
    and (r.created_by = auth.uid()
      or ((r.shared = 'team' or (r.shared = 'people' and auth.uid() = any(r.people))) and (r.can_edit or not p_edit))
      or (r.shared <> 'me' and has_org_role(r.org_id, array['owner','admin']))
      or (not p_edit and exists (select 1 from crm_dashboard_items i where i.report_id = r.id and can_see_crm_dashboard(i.dashboard_id)))
      or (not p_edit and exists (select 1 from crm_homes h where h.org_id = r.org_id
            and (h.user_id is null or h.user_id = auth.uid() or has_org_role(h.org_id, array['owner','admin']))
            and h.blocks @> jsonb_build_array(jsonb_build_object('report_id', r.id))))));
$$;

create function public.crm_home_names(p_blocks jsonb)
returns text language sql security definer stable set search_path = public as $$
  select string_agg(coalesce(r.name, replace(b->>'type', '_', ' ')), ', ' order by at)
    from jsonb_array_elements(p_blocks) with ordinality x(b, at) left join crm_reports r on r.id::text = b->>'report_id';
$$;

-- p_user null: for everyone. p_blocks null: back to the standard one, or for a
-- person to everyone's.
create function public.set_crm_home(p_org uuid, p_user uuid, p_blocks jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_old jsonb; v_id uuid; b jsonb;
begin
  if not has_org_role(p_org, array['owner','admin']) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_user is not null and not exists (
      select 1 from organization_members where org_id = p_org and user_id = p_user and role <> 'guest') then
    raise exception 'This person has no access to the CRM' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_blocks) = 'array' then
    for b in select * from jsonb_array_elements(p_blocks) loop
      if b->>'type' = 'report' and not exists (select 1 from crm_reports r
          where r.id::text = b->>'report_id' and r.org_id = p_org and can_see_crm_report(r.id)) then
        raise exception 'One of the reports is gone' using errcode = 'P0001';
      end if;
    end loop;
  end if;

  select id, blocks into v_id, v_old from crm_homes where org_id = p_org and user_id is not distinct from p_user for update;
  if p_blocks is null then
    if v_id is null then return; end if;
    delete from crm_homes where id = v_id;
  elsif v_id is not null and v_old = p_blocks then return;
  else
    insert into crm_homes (org_id, user_id, blocks) values (p_org, p_user, p_blocks)
      on conflict (org_id, coalesce(user_id, '00000000-0000-0000-0000-000000000000')) do update set blocks = excluded.blocks
      returning id into v_id;
  end if;

  -- The log lists what's on it by name.
  insert into crm_changes (org_id, entity, record_id, label, action, changes, actor_id, via, api_key)
  values (p_org, 'home', v_id,
    'for ' || coalesce((select coalesce(full_name, email) from profiles where id = p_user), 'everyone'),
    case when v_old is null then 'created' when p_blocks is null then 'deleted' else 'updated' end,
    jsonb_build_object('blocks', jsonb_build_array(crm_home_names(v_old), crm_home_names(p_blocks))),
    auth.uid(), crm_via(), (select k.name from api_keys k where k.id::text = auth.jwt()->>'api_key'));
end; $$;

revoke execute on function public.crm_home_names(jsonb), public.set_crm_home(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.set_crm_home(uuid, uuid, jsonb) to authenticated;
