-- ============================================================
-- Phase 2: saved views. A view is a layout plus its filters, grouping and
-- sorting. Private to its creator unless shared with the project.
-- Safe to apply before or after deploying the matching app version: without
-- it, everything works except saving views.
-- ============================================================
create table public.saved_views (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 60),
  layout     text not null check (layout in ('board','list','calendar','timeline')),
  config     jsonb not null default '{}'::jsonb
             check (jsonb_typeof(config) = 'object' and octet_length(config::text) <= 8192),
  shared     boolean not null default false,
  created_by uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index saved_views_project_idx on public.saved_views(project_id);

alter table public.saved_views enable row level security;

create policy "views: read own or shared" on public.saved_views
  for select using (
    can_access_project(project_id) and (shared or created_by = auth.uid())
  );

-- Anyone who can open the project may keep private views; sharing needs
-- write access.
create policy "views: create own" on public.saved_views
  for insert with check (
    created_by = auth.uid()
    and can_access_project(project_id)
    and (not shared or can_write_project(project_id))
    and exists (select 1 from public.projects p
                where p.id = saved_views.project_id and p.org_id = saved_views.org_id)
  );

create policy "views: update own, admins shared" on public.saved_views
  for update using (
    can_access_project(project_id)
    and (created_by = auth.uid()
         or (shared and has_org_role(org_id, array['owner','admin'])))
  ) with check (
    can_access_project(project_id)
    and (not shared or can_write_project(project_id))
  );

create policy "views: delete own, admins shared" on public.saved_views
  for delete using (
    can_access_project(project_id)
    and (created_by = auth.uid()
         or (shared and has_org_role(org_id, array['owner','admin'])))
  );

-- A view can't be moved to another project or handed to another person.
revoke all on public.saved_views from anon;
revoke update on public.saved_views from authenticated;
grant select, insert, delete on public.saved_views to authenticated;
grant update (name, layout, config, shared) on public.saved_views to authenticated;
