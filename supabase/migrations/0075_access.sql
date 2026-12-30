-- ============================================================
-- Roles, and access per module. Requires 0074 (and so everything before it).
-- Apply it before deploying the matching app version. Run it once, as a whole.
--
-- Three roles can be given: Admin, Member and Viewer. A viewer is stored as
-- 'guest', the name this role had before. The owner is an admin who can also
-- delete the workspace and can't be removed by other admins.
--
-- Each person has a level in each module (tasks, crm, chat, support, design)
-- and for the API: 0 nothing, 1 view, 2 edit.
--   * owners and admins: always 2
--   * members: 2 unless organization_members.access says less; the API only
--     when it is given
--   * viewers: 1 unless it says none, and never more than 1; the API only when
--     it is given
-- Goals, sprints, docs and forms belong to tasks.
--
-- For the API, 1 is adding keys and apps that only read, 2 also those that
-- write. It is checked at every use, so taking it away stops a key right away.
-- A key or app never reaches more than the person it belongs to.
--
-- What changes for people who are here already:
--   * members keep everything in the modules. Those with a connected app keep
--     the API, the others need to be given it.
--   * guests become viewers and still don't get the CRM, support and design.
--     They now also see goals. In chat they read, but no longer write.
-- ============================================================
begin;

-- ------------------------------------------------------------
-- 1. Who has what
-- ------------------------------------------------------------
create function public.access_ok(p_access jsonb)
returns boolean language sql immutable set search_path = public as $$
  select case when jsonb_typeof(p_access) = 'object' then not exists (
    select 1 from jsonb_each_text(p_access) x
      where x.key not in ('tasks','crm','chat','support','design','api') or coalesce(x.value, '') not in ('none','view','edit'))
  else false end;
$$;

alter table public.organization_members
  add column access jsonb not null default '{}' constraint organization_members_access_ok check (access_ok(access));
alter table public.invitations
  add column access jsonb not null default '{}' constraint invitations_access_ok check (access_ok(access));

update public.organization_members set access = '{"crm":"none","support":"none","design":"none"}' where role = 'guest';
update public.invitations set access = '{"crm":"none","support":"none","design":"none"}' where role = 'guest' and status = 'pending';
update public.organization_members m set access = jsonb_build_object('api', case when k.writes then 'edit' else 'view' end)
  from (select org_id, created_by, bool_or(can_write) as writes from public.api_keys where client_id is not null group by 1, 2) k
  where m.role = 'member' and k.org_id = m.org_id and k.created_by = m.user_id;

-- Keep in step with levelOf in lib/rbac.ts. A module it doesn't know gives nothing.
create function public.access_level(p_role org_role, p_access jsonb, p_module text)
returns integer language sql immutable set search_path = public as $$
  select case
    when p_role is null or p_module is null or p_module not in ('tasks','crm','chat','support','design','api') then 0
    when p_role in ('owner','admin') then 2
    else least(
      case p_role when 'member' then 2 else 1 end,
      case coalesce(p_access->>p_module, case when p_module = 'api' then 'none' else 'edit' end)
        when 'edit' then 2 when 'view' then 1 else 0 end)
  end;
$$;
create function public.module_level_of(p_org uuid, p_user uuid, p_module text)
returns integer language sql security definer stable set search_path = public as $$
  select coalesce((select access_level(m.role, m.access, p_module) from organization_members m
    where m.org_id = p_org and m.user_id = p_user), 0);
$$;
/* The caller's own level. */
create function public.module_level(p_org uuid, p_module text)
returns integer language sql security definer stable set search_path = public as $$
  select module_level_of(p_org, auth.uid(), p_module);
$$;
/* All levels of someone, for the API. */
create function public.module_levels_of(p_org uuid, p_user uuid)
returns jsonb language sql security definer stable set search_path = public as $$
  select jsonb_object_agg(x, module_level_of(p_org, p_user, x)) from unnest(array['tasks','crm','chat','support','design','api']) x;
$$;
revoke execute on function public.access_ok(jsonb), public.access_level(org_role, jsonb, text), public.module_level_of(uuid, uuid, text),
  public.module_level(uuid, text), public.module_levels_of(uuid, uuid) from public, anon, authenticated;
-- The check on the column runs as whoever changes the row.
grant execute on function public.access_ok(jsonb), public.module_level(uuid, text) to authenticated;

-- can_use_crm, can_support and can_design now mean seeing. These mean changing.
create or replace function public.can_use_crm(p_org uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select module_level(p_org, 'crm') >= 1;
$$;
create function public.can_edit_crm(p_org uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select module_level(p_org, 'crm') = 2;
$$;
create or replace function public.can_support(p_org uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select auth.jwt()->>'via' is null and module_level(p_org, 'support') >= 1;
$$;
create function public.can_answer_support(p_org uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select auth.jwt()->>'via' is null and module_level(p_org, 'support') = 2;
$$;
create or replace function public.can_design(p_org uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select module_level(p_org, 'design') >= 1;
$$;
create function public.can_edit_design(p_org uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select module_level(p_org, 'design') = 2;
$$;
revoke execute on function public.can_edit_crm(uuid), public.can_answer_support(uuid), public.can_edit_design(uuid) from public, anon;
grant execute on function public.can_edit_crm(uuid), public.can_answer_support(uuid), public.can_edit_design(uuid) to authenticated;

-- ------------------------------------------------------------
-- 2. Functions that check access themselves. Only the check changes: each row
-- says what is replaced in which function. If one doesn't hold that text (the
-- live function differs from the one in these files), all of this is undone.
-- ------------------------------------------------------------
do $do$
declare r record; f record; v_def text; v_found boolean;
begin
  for r in select * from (values
    -- Projects, and with them tasks, forms and everything on a task
    ('can_access_project', $a$where p.id = p_project$a$, $b$where p.id = p_project and access_level(m.role, m.access, 'tasks') >= 1$b$),
    ('can_write_project', $a$m.role in ('owner','admin','member')$a$, $b$access_level(m.role, m.access, 'tasks') = 2$b$),
    ('apply_automation_action_impl', $a$m.role in ('owner','admin','member')$a$, $b$access_level(m.role, m.access, 'tasks') = 2$b$),
    ('task_email_recipients', $a$where pe.uid <> auth.uid()$a$, $b$where pe.uid <> auth.uid() and access_level(m.role, m.access, 'tasks') >= 1$b$),
    ('can_use_goal', $a$has_org_role(p_org, array['owner','admin','member'])$a$, $b$module_level(p_org, 'tasks') = 2$b$),
    ('goal_task_counts', $a$has_org_role(p_org, array['owner','admin','member'])$a$, $b$module_level(p_org, 'tasks') >= 1$b$),
    ('update_goal_target', $a$not has_org_role(t.org_id, array['owner','admin','member'])$a$, $b$module_level(t.org_id, 'tasks') < 2$b$),
    ('complete_sprint', $a$not has_org_role(s.org_id, array['owner','admin','member'])$a$, $b$module_level(s.org_id, 'tasks') < 2$b$),
    ('create_doc', $a$not has_org_role(p_org, array['owner','admin','member'])$a$, $b$module_level(p_org, 'tasks') < 2$b$),
    ('doc_role_of', $a$  select case
    when d.created_by$a$, $b$  select case
    when access_level(m.role, m.access, 'tasks') = 0 then 0
    when access_level(m.role, m.access, 'tasks') = 1 and (d.created_by = p_user or exists (
      select 1 from doc_members dm where dm.doc_id = d.id and dm.user_id = p_user)) then 1
    when d.created_by$b$),
    ('doc_role_of', $a$when m.role = 'guest' then 1$a$, $b$when access_level(m.role, m.access, 'tasks') = 1 then 1$b$),
    -- CRM
    ('can_see_crm_dashboard', $a$where d.id = p_id and can_use_crm(d.org_id)$a$, $b$where d.id = p_id and can_use_crm(d.org_id) and (not p_edit or can_edit_crm(d.org_id))$b$),
    ('can_see_crm_report', $a$where r.id = p_id and can_use_crm(r.org_id)$a$, $b$where r.id = p_id and can_use_crm(r.org_id) and (not p_edit or can_edit_crm(r.org_id))$b$),
    ('share_crm_item', $a$can_use_crm(org_id)$a$, $b$can_edit_crm(org_id)$b$),
    ('set_crm_away', $a$can_use_crm(p_org)$a$, $b$can_edit_crm(p_org)$b$),
    ('set_crm_home', $a$user_id = p_user and role <> 'guest'$a$, $b$user_id = p_user and access_level(role, access, 'crm') >= 1$b$),
    ('crm_email_recipients', $a$m.role in ('owner','admin','member')$a$, $b$access_level(m.role, m.access, 'crm') >= 1$b$),
    ('crm_pick', $a$m.role <> 'guest'$a$, $b$access_level(m.role, m.access, 'crm') = 2$b$),
    ('crm_step', $a$user_id = v_who and role <> 'guest'$a$, $b$user_id = v_who and access_level(role, access, 'crm') = 2$b$),
    ('crm_step', $a$where org_id = r.org_id and role <> 'guest'$a$, $b$where org_id = r.org_id and access_level(role, access, 'crm') >= 1$b$),
    ('crm_tell', $a$m.role <> 'guest'$a$, $b$access_level(m.role, m.access, 'crm') >= 1$b$),
    -- Chat. Whoever only views reads the channels they were added to.
    ('chat_role_of', $a$  select case
    when cm.user_id is not null then 2
    when c.kind = 'channel' and not c.is_private and m.role <> 'guest' then 1$a$, $b$  select case
    when cm.user_id is not null then access_level(m.role, m.access, 'chat')
    when c.kind = 'channel' and not c.is_private and access_level(m.role, m.access, 'chat') = 2 then 1$b$),
    ('set_chat_prefs', $a$need_chat_role(p_channel, 2)$a$, $b$need_chat_role(p_channel, 1)$b$),
    ('add_chat_members', $a$not has_org_role((select org_id from chat_channels where id = p_channel), array['owner','admin','member'])$a$,
      $b$module_level((select org_id from chat_channels where id = p_channel), 'chat') < 2$b$),
    ('create_chat_channel', $a$not has_org_role(p_org, array['owner','admin','member'])$a$, $b$module_level(p_org, 'chat') < 2$b$),
    ('open_chat_dm', $a$not is_org_member(p_org)$a$, $b$module_level(p_org, 'chat') < 2$b$),
    ('open_chat_dm', $a$where m.org_id = p_org and m.user_id = u)$a$, $b$where m.org_id = p_org and m.user_id = u and access_level(m.role, m.access, 'chat') >= 1)$b$),
    ('open_chat_dm', $a$They aren''t in this workspace.$a$, $b$They don''t have chat in this workspace.$b$),
    ('chat_put_in', $a$m.user_id = any(p_users)$a$, $b$m.user_id = any(p_users) and module_level_of(m.org_id, m.user_id, 'chat') >= 1$b$),
    ('my_chat', $a$is_org_member(p_org)$a$, $b$module_level(p_org, 'chat') >= 1$b$),
    ('search_chat', $a$not is_org_member(p_org)$a$, $b$module_level(p_org, 'chat') < 1$b$),
    ('mcp_may_chat', $a$m.role <> 'guest'$a$, $b$access_level(m.role, m.access, 'chat') = 2 and access_level(m.role, m.access, 'api') = 2$b$),
    -- Support
    ('need_support', $a$can_support(c.org_id)$a$, $b$can_answer_support(c.org_id)$b$),
    ('block_support_visitor', $a$can_support(v_org)$a$, $b$can_answer_support(v_org)$b$),
    ('link_support_visitor', $a$can_support(v.org_id)$a$, $b$can_answer_support(v.org_id)$b$),
    ('name_support_visitor', $a$can_support(v.org_id)$a$, $b$can_answer_support(v.org_id)$b$),
    ('merge_support', $a$can_support(c.org_id)$a$, $b$can_answer_support(c.org_id)$b$),
    ('react_to_support', $a$can_support(m.org_id)$a$, $b$can_answer_support(m.org_id)$b$),
    -- Visitors see who is online: those who can answer.
    ('support_here', $a$can_support(p_org)$a$, $b$can_answer_support(p_org)$b$),
    ('assign_support', $a$m.role <> 'guest'$a$, $b$access_level(m.role, m.access, 'support') = 2$b$),
    ('send_support_macro', $a$m.role <> 'guest'$a$, $b$access_level(m.role, m.access, 'support') = 2$b$),
    ('support_flow_steps', $a$m.role <> 'guest'$a$, $b$module_level_of(m.org_id, m.user_id, 'support') = 2$b$),
    ('support_team', $a$m.role <> 'guest'$a$, $b$module_level_of(m.org_id, m.user_id, 'support') = 2$b$),
    ('support_team', $a$x.role <> 'guest'$a$, $b$module_level_of(x.org_id, x.user_id, 'support') = 2$b$),
    ('support_notify', $a$m.role <> 'guest'$a$, $b$module_level_of(m.org_id, m.user_id, 'support') >= 1$b$),
    ('reply_support', $a$m.role <> 'guest'$a$, $b$access_level(m.role, m.access, 'support') >= 1$b$),
    -- Design
    ('create_design', $a$can_design(p_org)$a$, $b$can_edit_design(p_org)$b$),
    ('design_to_change', $a$can_design(d.org_id)$a$, $b$can_edit_design(d.org_id)$b$),
    ('save_brand', $a$can_design(p_org)$a$, $b$can_edit_design(p_org)$b$),
    -- Joining, and apps that sign in
    ('accept_invitation', $a$(org_id, user_id, role)
  values (inv.org_id, auth.uid(), inv.role)$a$, $b$(org_id, user_id, role, access)
  values (inv.org_id, auth.uid(), inv.role, inv.access)$b$),
    ('oauth_allow_many', $a$m.role <> 'guest'))$a$, $b$access_level(m.role, m.access, 'api') >= case when o = any(p_write_orgs) then 2 else 1 end))$b$),
    ('oauth_exchange', $a$m.role <> 'guest'$a$, $b$access_level(m.role, m.access, 'api') >= 1$b$),
    ('oauth_refresh', $a$bool_or(k.can_write)$a$, $b$bool_or(k.can_write and access_level(m.role, m.access, 'api') = 2)$b$),
    ('oauth_refresh', $a$m.role <> 'guest'$a$, $b$access_level(m.role, m.access, 'api') >= 1$b$),
    -- Only an owner changes or removes an owner
    ('enforce_member_role_change', $a$  if tg_op = 'UPDATE' and old.role = 'owner'$a$, $b$  if tg_op in ('UPDATE','DELETE') and old.role = 'owner' and auth.uid() is not null
     and exists (select 1 from organizations where id = old.org_id) and not has_org_role(old.org_id, array['owner']) then
    raise exception 'Only an owner can change or remove an owner';
  end if;

  if tg_op = 'UPDATE' and old.role = 'owner'$b$)
  ) as t(fn, was, now) loop
    v_found := false;
    for f in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.fn loop
      v_def := pg_get_functiondef(f.oid);
      if position(r.was in v_def) > 0 then
        execute replace(v_def, r.was, r.now);
        v_found := true;
      end if;
    end loop;
    if not v_found then raise exception 'Function % is not as expected; nothing was changed. Missing: %', r.fn, r.was; end if;
  end loop;
end; $do$;

-- ------------------------------------------------------------
-- 3. Tables. "Restrictive" policies come on top of the ones there are: both
-- have to say yes.
-- ------------------------------------------------------------
do $do$
declare t text; v_module text;
begin
  -- Changing needs edit.
  foreach t in array array[
    'tasks.projects','tasks.project_members','tasks.goals','tasks.goal_targets','tasks.goal_updates','tasks.sprints','tasks.labels',
    'tasks.custom_fields','tasks.task_templates','tasks.form_folders','tasks.comments','tasks.time_entries','tasks.work_capacity','tasks.automation_runs',
    'crm.crm_companies','crm.crm_contacts','crm.crm_deals','crm.crm_activities','crm.crm_availability','crm.crm_dashboards',
    'crm.crm_reports','crm.crm_views','crm.crm_links','crm.crm_invoices',
    'support.support_articles','support.support_replies'] loop
    v_module := split_part(t, '.', 1); t := split_part(t, '.', 2);
    execute format('create policy "access: add" on public.%I as restrictive for insert to authenticated with check (module_level(org_id, %L) = 2)', t, v_module);
    execute format('create policy "access: change" on public.%I as restrictive for update to authenticated using (module_level(org_id, %L) = 2)', t, v_module);
    execute format('create policy "access: remove" on public.%I as restrictive for delete to authenticated using (module_level(org_id, %L) = 2)', t, v_module);
  end loop;
  -- Seeing needs view. The other tables ask can_access_project, can_use_crm and so on.
  foreach t in array array['projects','project_members','sprints','labels','custom_fields','task_templates','automations','automation_runs',
    'activity_log','work_capacity','time_entries'] loop
    execute format('create policy "access: see" on public.%I as restrictive for select to authenticated using (module_level(org_id, ''tasks'') >= 1)', t);
  end loop;
end; $do$;

-- Viewers see these too.
drop policy "goals: read" on public.goals;
create policy "goals: read" on public.goals for select using (module_level(org_id, 'tasks') >= 1);
drop policy "goal targets: read" on public.goal_targets;
create policy "goal targets: read" on public.goal_targets for select using (module_level(org_id, 'tasks') >= 1);
drop policy "goal updates: read" on public.goal_updates;
create policy "goal updates: read" on public.goal_updates for select using (module_level(org_id, 'tasks') >= 1);
drop policy "form folders: read" on public.form_folders;
create policy "form folders: read" on public.form_folders for select using (module_level(org_id, 'tasks') >= 1);

-- Files
drop policy "support-files write" on storage.objects;
create policy "support-files write" on storage.objects for insert with check (
  bucket_id = 'support-files' and public.support_file_role(name) >= 1 and public.can_answer_support(((storage.foldername(name))[1])::uuid)
  and split_part(name, '/', 2) = 'team' and split_part(name, '/', 3) = auth.uid()::text);
drop policy "support-public write" on storage.objects;
create policy "support-public write" on storage.objects for insert with check (
  bucket_id = 'support-public' and public.support_file_role(name) >= 1 and public.can_answer_support(((storage.foldername(name))[1])::uuid));
drop policy "design-files write" on storage.objects;
create policy "design-files write" on storage.objects for insert with check (
  bucket_id = 'design-files' and public.can_edit_design(((storage.foldername(name))[1])::uuid));
drop policy "design-files delete" on storage.objects;
create policy "design-files delete" on storage.objects for delete using (
  bucket_id = 'design-files' and public.can_edit_design(((storage.foldername(name))[1])::uuid));

-- Nobody hears about what they can't open, whatever the news comes from.
create function public.notify_who_has_access()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_module text := case
  when new.support_conversation_id is not null then 'support'
  when new.chat_message_id is not null then 'chat'
  when new.deal_id is not null or new.contact_id is not null or new.company_id is not null then 'crm'
  when new.task_id is not null or new.doc_id is not null or new.form_id is not null then 'tasks' end;
begin
  if v_module is not null and module_level_of(new.org_id, new.recipient_id, v_module) = 0 then return null; end if;
  return new;
end; $$;
revoke execute on function public.notify_who_has_access() from public, anon, authenticated;
-- Named to run before the triggers that check or pass on what is added.
create trigger a_notify_who_has_access before insert on public.notifications
  for each row execute function public.notify_who_has_access();

-- ------------------------------------------------------------
-- 4. API keys: for everyone who was given the API
-- ------------------------------------------------------------
drop policy "api_keys: admins create own" on public.api_keys;
create policy "api_keys: create own" on public.api_keys for insert with check (
  created_by = auth.uid() and auth.jwt()->>'via' is null
  and module_level(org_id, 'api') >= case when can_write then 2 else 1 end);
drop policy "api_keys: own connections" on public.api_keys;
create policy "api_keys: own" on public.api_keys for select using (created_by = auth.uid());
drop policy "api_keys: end own connections" on public.api_keys;
create policy "api_keys: end own" on public.api_keys for delete using (created_by = auth.uid());

drop function public.resolve_api_key(text);
create function public.resolve_api_key(p_hash text)
returns table (key_id uuid, org_id uuid, user_id uuid, can_write boolean, levels jsonb)
language plpgsql security definer volatile set search_path = public as $$
declare k api_keys%rowtype; v_api integer;
begin
  select a.* into k from api_keys a where a.key_hash = p_hash and a.client_id is null;
  v_api := module_level_of(k.org_id, k.created_by, 'api');
  if k.id is null or v_api = 0 then return; end if;
  if k.last_used_at is null or k.last_used_at < now() - interval '1 minute' then
    update api_keys a set last_used_at = now() where a.id = k.id;
  end if;
  return query select k.id, k.org_id, k.created_by, k.can_write and v_api = 2, module_levels_of(k.org_id, k.created_by);
end; $$;

drop function public.oauth_resolve(text);
create function public.oauth_resolve(p_hash text)
returns table (key_id uuid, org_id uuid, user_id uuid, can_write boolean, org_slug text, org_name text, levels jsonb)
language sql stable security definer set search_path = public as $$
  select k.id, k.org_id, k.created_by, k.can_write and access_level(m.role, m.access, 'api') = 2, o.slug::text, o.name::text,
      module_levels_of(k.org_id, k.created_by)
    from oauth_tokens t join api_keys k on k.connection_id = t.connection_id
    join organization_members m on m.org_id = k.org_id and m.user_id = k.created_by and access_level(m.role, m.access, 'api') >= 1
    join organizations o on o.id = k.org_id
    where t.token_hash = p_hash and t.kind = 'access' and t.expires_at > now()
    order by o.name, o.id;
$$;
revoke execute on function public.resolve_api_key(text), public.oauth_resolve(text) from public;
grant execute on function public.resolve_api_key(text), public.oauth_resolve(text) to anon, authenticated;

commit;
