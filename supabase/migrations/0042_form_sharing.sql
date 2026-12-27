-- ============================================================
-- Forms: folders, and who on the team can open or change each form.
-- Requires 0040 and 0041. Apply it before using the matching app version;
-- until then its forms page says so. Forms made earlier stay as they were:
-- open to everyone in their project.
-- ============================================================

create table public.form_folders (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index form_folders_org_idx on public.form_folders(org_id);

alter table public.forms
  -- Deleting a folder leaves its forms.
  add column folder_id   uuid references public.form_folders(id) on delete set null,
  -- Who can open it besides its maker, the admins and form_members: everyone
  -- in its project, or nobody. This is about the team; `audience` is about who
  -- fills it in.
  add column access      text not null default 'project' check (access in ('project','private')),
  add column access_role text not null default 'edit' check (access_role in ('view','edit'));
create index forms_folder_idx on public.forms(folder_id);

create table public.form_members (
  form_id    uuid not null references public.forms(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  role       text not null check (role in ('view','edit')),
  created_at timestamptz not null default now(),
  primary key (form_id, user_id)
);
create index form_members_user_idx on public.form_members(user_id);

alter table public.notifications add column form_id uuid references public.forms(id) on delete cascade;
create index notifications_form_idx on public.notifications(form_id) where form_id is not null;

-- What the caller may do with a form: 0 nothing, 1 open it and its responses,
-- 2 change it, 3 share and delete it. Never more than the project allows. Takes
-- the columns, not the id: a form just being added can't be looked up yet.
create function public.form_role(p_id uuid, p_project uuid, p_creator uuid, p_access text, p_role text)
returns integer language sql security definer stable
set search_path = public as $$
  select case
    when not can_access_project(p_project) then 0
    else least(
      case when can_write_project(p_project) then 3 else 1 end,
      case
        when p_creator = auth.uid()
          or exists (select 1 from projects p where p.id = p_project and has_org_role(p.org_id, array['owner','admin'])) then 3
        else greatest(
          case when p_access = 'project' then case p_role when 'edit' then 2 else 1 end else 0 end,
          coalesce((select case fm.role when 'edit' then 2 else 1 end from form_members fm
                    where fm.form_id = p_id and fm.user_id = auth.uid()), 0))
      end)
  end;
$$;
revoke execute on function public.form_role(uuid, uuid, uuid, text, text) from public, anon;
grant  execute on function public.form_role(uuid, uuid, uuid, text, text) to authenticated;

-- The same, as a column to read along with a form.
create function public.my_role(f public.forms)
returns integer language sql stable
set search_path = public as $$ select form_role(f.id, f.project_id, f.created_by, f.access, f.access_role); $$;
revoke execute on function public.my_role(public.forms) from public, anon;
grant  execute on function public.my_role(public.forms) to authenticated;

create function public.folder_in_org(p_folder uuid, p_org uuid)
returns boolean language sql security definer stable
set search_path = public as $$
  select p_folder is null or exists (select 1 from form_folders where id = p_folder and org_id = p_org);
$$;
revoke execute on function public.folder_in_org(uuid, uuid) from public, anon;
grant  execute on function public.folder_in_org(uuid, uuid) to authenticated;

-- ------------------------------------------------------------
-- Forms
-- ------------------------------------------------------------
drop policy "forms: read" on public.forms;
drop policy "forms: add" on public.forms;
drop policy "forms: change" on public.forms;
drop policy "forms: remove" on public.forms;
create policy "forms: read" on public.forms
  for select to authenticated using (form_role(id, project_id, created_by, access, access_role) >= 1);
create policy "forms: add" on public.forms
  for insert to authenticated with check (
    can_write_project(project_id) and project_in_org(project_id, org_id) and folder_in_org(folder_id, org_id));
create policy "forms: change" on public.forms
  for update to authenticated using (form_role(id, project_id, created_by, access, access_role) >= 2)
  with check (form_role(id, project_id, created_by, access, access_role) >= 2 and folder_in_org(folder_id, org_id));
create policy "forms: remove" on public.forms
  for delete to authenticated using (form_role(id, project_id, created_by, access, access_role) >= 3);
grant insert (folder_id, access, access_role) on public.forms to authenticated;
-- Access is changed with set_form_access, below.
grant update (folder_id) on public.forms to authenticated;

-- Reading responses already follows from reading the form.
drop policy "submissions: remove" on public.form_submissions;
create policy "submissions: remove" on public.form_submissions
  for delete to authenticated using (exists (select 1 from public.forms f
    where f.id = form_id and form_role(f.id, f.project_id, f.created_by, f.access, f.access_role) >= 2));

-- ------------------------------------------------------------
-- Folders belong to the workspace. Guests don't get their names.
-- ------------------------------------------------------------
alter table public.form_folders enable row level security;
create policy "form folders: read" on public.form_folders
  for select to authenticated using (has_org_role(org_id, array['owner','admin','member']));
create policy "form folders: add" on public.form_folders
  for insert to authenticated with check (has_org_role(org_id, array['owner','admin','member']));
create policy "form folders: rename" on public.form_folders
  for update to authenticated using (has_org_role(org_id, array['owner','admin','member']));
create policy "form folders: remove" on public.form_folders
  for delete to authenticated using (
    has_org_role(org_id, array['owner','admin'])
    or (created_by = auth.uid() and has_org_role(org_id, array['member'])));
revoke all on public.form_folders from anon, authenticated;
grant select, delete on public.form_folders to authenticated;
grant insert (org_id, name), update (name) on public.form_folders to authenticated;

-- ------------------------------------------------------------
-- Sharing
-- ------------------------------------------------------------
alter table public.form_members enable row level security;
-- The subquery runs as the caller, so it only finds forms they can open.
create policy "form members: read" on public.form_members
  for select to authenticated using (exists (select 1 from public.forms f where f.id = form_id));
revoke all on public.form_members from anon, authenticated;
grant select on public.form_members to authenticated;

create function public.need_form(p_form uuid)
returns public.forms language plpgsql security definer stable
set search_path = public as $$
declare f forms%rowtype;
begin
  select * into f from forms where id = p_form;
  if f.id is null or form_role(f.id, f.project_id, f.created_by, f.access, f.access_role) < 3 then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
  return f;
end; $$;
revoke execute on function public.need_form(uuid) from public, anon, authenticated;

create function public.set_form_access(p_form uuid, p_access text, p_role text)
returns void language plpgsql security definer
set search_path = public as $$
begin
  perform need_form(p_form);
  update forms set access = p_access, access_role = p_role where id = p_form;
end; $$;

-- A null role takes the person off the list.
create function public.share_form(p_form uuid, p_user uuid, p_role text)
returns void language plpgsql security definer
set search_path = public as $$
declare f forms%rowtype;
begin
  f := need_form(p_form);
  if p_role is null then
    delete from form_members where form_id = p_form and user_id = p_user;
    return;
  end if;
  if not exists (
    select 1 from projects p join organization_members m on m.org_id = p.org_id and m.user_id = p_user
    where p.id = f.project_id
      and (p.visibility = 'workspace' or p.created_by = p_user or m.role in ('owner','admin')
           or exists (select 1 from project_members pm where pm.project_id = p.id and pm.user_id = p_user))) then
    raise exception 'They can''t open the project this form is in. Add them to the project first.' using errcode = 'P0001';
  end if;
  if exists (select 1 from form_members where form_id = p_form and user_id = p_user) then
    update form_members set role = p_role where form_id = p_form and user_id = p_user;
    return;
  end if;
  insert into form_members (form_id, user_id, role) values (p_form, p_user, p_role);
  if p_user <> auth.uid() then
    insert into notifications (org_id, recipient_id, actor_id, type, form_id, body)
      values (f.org_id, p_user, auth.uid(), 'form_shared', p_form, 'shared a form with you:');
  end if;
end; $$;
revoke execute on function public.set_form_access(uuid, text, text) from public, anon;
revoke execute on function public.share_form(uuid, uuid, text) from public, anon;
grant  execute on function public.set_form_access(uuid, text, text) to authenticated;
grant  execute on function public.share_form(uuid, uuid, text) to authenticated;

-- Document comments show up as they're written, also where 0041 was applied
-- before it said so.
do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'doc_comments') then
    alter publication supabase_realtime add table public.doc_comments;
  end if;
end $$;
