-- ============================================================
-- Everyone in the CRM can put together their own home page. Until now only
-- admins could, for everyone or for one person. Requires 0034. Safe to apply
-- before or after deploying the matching app version. Run it once, as a whole.
-- ============================================================
begin;

-- The reports an admin put there. Those are seen by whoever has the page; one
-- that people add to their own page is seen only as long as it's shared with them.
alter table public.crm_homes add column given uuid[] not null default '{}';
update public.crm_homes h set given = coalesce((
  select array_agg(r.id) from jsonb_array_elements(h.blocks) b join public.crm_reports r on r.id::text = b->>'report_id' and r.org_id = h.org_id), '{}');

-- As in 0034, but only for reports admins put there.
create or replace function public.can_see_crm_report(p_id uuid, p_edit boolean default false)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from crm_reports r where r.id = p_id and can_use_crm(r.org_id)
    and (r.created_by = auth.uid()
      or ((r.shared = 'team' or (r.shared = 'people' and auth.uid() = any(r.people))) and (r.can_edit or not p_edit))
      or (r.shared <> 'me' and has_org_role(r.org_id, array['owner','admin']))
      or (not p_edit and exists (select 1 from crm_dashboard_items i where i.report_id = r.id and can_see_crm_dashboard(i.dashboard_id)))
      or (not p_edit and exists (select 1 from crm_homes h where h.org_id = r.org_id and r.id = any(h.given)
            and (h.user_id is null or h.user_id = auth.uid() or has_org_role(h.org_id, array['owner','admin']))))));
$$;

-- For the log, which the whole team reads: what's on a page and how it's shown,
-- without the names of reports that aren't the team's.
drop function public.crm_home_names(jsonb);
create function public.crm_home_names(p_blocks jsonb, p_given uuid[])
returns text language sql security definer stable set search_path = public as $$
  select string_agg(
      case when r.id is null then replace(b->>'type', '_', ' ')
           when r.shared = 'team' or r.id = any(p_given) then r.name
           else 'a private report' end
      || coalesce(' (' || left(b->>'show', 20) || ')', ''), ', ' order by at)
    from jsonb_array_elements(p_blocks) with ordinality x(b, at) left join crm_reports r on r.id::text = b->>'report_id';
$$;

-- p_user null: for everyone. p_blocks null: back to the standard one, or for a
-- person to everyone's. Admins can set all of them, others only their own.
create or replace function public.set_crm_home(p_org uuid, p_user uuid, p_blocks jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_old jsonb; v_had uuid[]; v_given uuid[] := '{}'; v_id uuid; b jsonb;
begin
  if not can_use_crm(p_org) or (p_user is distinct from auth.uid() and not has_org_role(p_org, array['owner','admin'])) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_user is not null and not exists (
      select 1 from organization_members where org_id = p_org and user_id = p_user and role <> 'guest') then
    raise exception 'This person has no access to the CRM' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_blocks) = 'array' then
    for b in select * from jsonb_array_elements(p_blocks) loop
      if b->>'type' = 'report' then
        if not exists (select 1 from crm_reports r
            where r.id::text = b->>'report_id' and r.org_id = p_org and can_see_crm_report(r.id)) then
          raise exception 'One of the reports is gone' using errcode = 'P0001';
        end if;
        v_given := v_given || (b->>'report_id')::uuid;
      end if;
    end loop;
  end if;

  select id, blocks, given into v_id, v_old, v_had from crm_homes where org_id = p_org and user_id is not distinct from p_user for update;
  -- On your own page, only what an admin gave you before stays given.
  if p_user = auth.uid() then
    v_given := array(select unnest(v_given) intersect select unnest(v_had));
  end if;
  if p_blocks is null then
    if v_id is null then return; end if;
    delete from crm_homes where id = v_id;
  elsif v_id is not null and v_old = p_blocks then return;
  else
    insert into crm_homes (org_id, user_id, blocks, given) values (p_org, p_user, p_blocks, v_given)
      on conflict (org_id, coalesce(user_id, '00000000-0000-0000-0000-000000000000'))
      do update set blocks = excluded.blocks, given = excluded.given
      returning id into v_id;
  end if;

  insert into crm_changes (org_id, entity, record_id, label, action, changes, actor_id, via, api_key)
  values (p_org, 'home', v_id,
    'for ' || coalesce((select coalesce(full_name, email) from profiles where id = p_user), 'everyone'),
    case when v_old is null then 'created' when p_blocks is null then 'deleted' else 'updated' end,
    jsonb_build_object('blocks', jsonb_build_array(crm_home_names(v_old, v_had), crm_home_names(p_blocks, v_given))),
    auth.uid(), crm_via(), (select k.name from api_keys k where k.id::text = auth.jwt()->>'api_key'));
end; $$;

revoke execute on function public.crm_home_names(jsonb, uuid[]) from public, anon, authenticated;

commit;
