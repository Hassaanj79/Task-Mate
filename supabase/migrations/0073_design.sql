-- ============================================================
-- Design: the workspace's brand (logos, colours, fonts, rules) and its library
-- of designs with their versions, read and added to from the app and through
-- MCP. Requires 0033. Safe to apply before or after deploying the matching app
-- version; until it is applied, the Design pages say so. Run it once, as a whole.
--
-- Guests see none of it. Everyone else can read and change it. An approved
-- design is what AI tools take as their example, so only a person in the app
-- can approve one. Tables are read directly and changed only by the functions.
-- ============================================================
begin;

create table public.brands (
  org_id     uuid primary key references public.organizations(id) on delete cascade,
  about      text not null default '' check (char_length(about) <= 10000),
  voice      text not null default '' check (char_length(voice) <= 10000),
  layout     text not null default '' check (char_length(layout) <= 10000),
  rules      text not null default '' check (char_length(rules) <= 10000),
  -- [{name, value, use}], [{name, use}] and [{name, path, use}]
  colors     jsonb not null default '[]' check (jsonb_typeof(colors) = 'array' and octet_length(colors::text) <= 50000),
  fonts      jsonb not null default '[]' check (jsonb_typeof(fonts) = 'array' and octet_length(fonts::text) <= 50000),
  logos      jsonb not null default '[]' check (jsonb_typeof(logos) = 'array' and octet_length(logos::text) <= 50000),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table public.designs (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.organizations(id) on delete cascade,
  title            text not null check (char_length(btrim(title)) between 1 and 200),
  kind             text not null default 'page' check (kind in ('page','screen','component','marketing','other')),
  notes            text not null default '' check (char_length(notes) <= 10000),
  figma_url        text check (figma_url ~ '^https://([a-z0-9-]+\.)?figma\.com/' and char_length(figma_url) <= 2000),
  -- A picture in design-files, for designs without a page of their own.
  image_path       text,
  status           text not null default 'draft' check (status in ('draft','approved','old')),
  -- The latest version, 0 when there is none, and the one that was approved.
  version          integer not null default 0,
  approved_version integer,
  created_by       uuid references public.profiles(id) on delete set null,
  updated_by       uuid references public.profiles(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (image_path is null or split_part(image_path, '/', 1) = org_id::text)
);
create index designs_org on public.designs (org_id, updated_at desc);

create table public.design_versions (
  design_id  uuid not null references public.designs(id) on delete cascade,
  number     integer not null,
  html       text not null check (octet_length(html) between 1 and 2097152),
  note       text not null default '' check (char_length(note) <= 1000),
  via        text not null default 'app',
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (design_id, number)
);

create function public.can_design(p_org uuid)
returns boolean language sql stable security definer
set search_path = public as $$
  select has_org_role(p_org, array['owner','admin','member']);
$$;

alter table public.brands          enable row level security;
alter table public.designs         enable row level security;
alter table public.design_versions enable row level security;
create policy "brands: read" on public.brands for select to authenticated using (can_design(org_id));
create policy "designs: read" on public.designs for select to authenticated using (can_design(org_id));
create policy "design_versions: read" on public.design_versions for select to authenticated using (
  exists (select 1 from public.designs d where d.id = design_id and can_design(d.org_id)));
revoke all on public.brands, public.designs, public.design_versions from anon, authenticated;
grant select on public.brands, public.designs, public.design_versions to authenticated;

-- Changes the parts of the brand that are given and leaves the rest.
create function public.save_brand(p_org uuid, p_changes jsonb)
returns void language plpgsql security definer
set search_path = public as $$
begin
  if not can_design(p_org) then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
  -- A logo is a file of this workspace.
  if exists (select 1 from jsonb_array_elements(coalesce(p_changes->'logos', '[]'::jsonb)) l
             where split_part(coalesce(l->>'path', ''), '/', 1) <> p_org::text) then
    raise exception 'Upload the logo first' using errcode = 'P0001';
  end if;
  insert into brands (org_id) values (p_org) on conflict do nothing;
  update brands set
    about  = coalesce(p_changes->>'about', about),
    voice  = coalesce(p_changes->>'voice', voice),
    layout = coalesce(p_changes->>'layout', layout),
    rules  = coalesce(p_changes->>'rules', rules),
    colors = coalesce(p_changes->'colors', colors),
    fonts  = coalesce(p_changes->'fonts', fonts),
    logos  = coalesce(p_changes->'logos', logos),
    updated_by = auth.uid(), updated_at = now()
  where org_id = p_org;
end; $$;

-- The design, locked, or an error that says no more than it should.
create function public.design_to_change(p_design uuid)
returns public.designs language plpgsql security definer
set search_path = public as $$
declare d designs;
begin
  select * into d from designs where id = p_design for update;
  if d.id is null or not can_design(d.org_id) then
    raise exception 'There is no such design' using errcode = 'P0001';
  end if;
  return d;
end; $$;

create function public.add_design_version(p_design uuid, p_html text, p_note text default '')
returns integer language plpgsql security definer
set search_path = public as $$
declare d designs := design_to_change(p_design);
begin
  insert into design_versions (design_id, number, html, note, via, created_by)
    values (d.id, d.version + 1, p_html, coalesce(p_note, ''), crm_via(), auth.uid());
  -- What was approved stays the example until someone approves the new one.
  update designs set version = d.version + 1, updated_by = auth.uid(), updated_at = now() where id = d.id;
  return d.version + 1;
end; $$;

create function public.create_design(
  p_org uuid, p_title text, p_kind text default 'page', p_notes text default '',
  p_html text default null, p_note text default '', p_figma text default null, p_image text default null
)
returns uuid language plpgsql security definer
set search_path = public as $$
declare v_id uuid;
begin
  if not can_design(p_org) then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
  if p_html is null and p_figma is null and p_image is null then
    raise exception 'Add a page, a picture or a Figma link' using errcode = 'P0001';
  end if;
  insert into designs (org_id, title, kind, notes, figma_url, image_path, created_by, updated_by)
    values (p_org, btrim(p_title), p_kind, coalesce(p_notes, ''), p_figma, p_image, auth.uid(), auth.uid())
    returning id into v_id;
  if p_html is not null then perform add_design_version(v_id, p_html, p_note); end if;
  return v_id;
end; $$;

-- Changes what is given: title, kind, notes, figma_url and image_path. Null
-- takes away the last two.
create function public.update_design(p_design uuid, p_changes jsonb)
returns void language plpgsql security definer
set search_path = public as $$
declare d designs := design_to_change(p_design);
begin
  update designs set
    title      = coalesce(btrim(p_changes->>'title'), title),
    kind       = coalesce(p_changes->>'kind', kind),
    notes      = coalesce(p_changes->>'notes', notes),
    figma_url  = case when p_changes ? 'figma_url' then p_changes->>'figma_url' else figma_url end,
    image_path = case when p_changes ? 'image_path' then p_changes->>'image_path' else image_path end,
    updated_by = auth.uid(), updated_at = now()
  where id = d.id;
end; $$;

-- Approving is for the version someone looked at, which may not be the latest.
create function public.set_design_status(p_design uuid, p_status text, p_version integer default null)
returns void language plpgsql security definer
set search_path = public as $$
declare d designs := design_to_change(p_design);
begin
  if crm_via() <> 'app' then
    raise exception 'Only a person can do that, in the app' using errcode = 'P0001';
  end if;
  if p_status = 'approved' and d.version > 0
     and not exists (select 1 from design_versions where design_id = d.id and number = p_version) then
    raise exception 'There is no such version' using errcode = 'P0001';
  end if;
  update designs set status = p_status,
    approved_version = case when p_status = 'approved' and d.version > 0 then p_version end,
    updated_by = auth.uid(), updated_at = now()
  where id = d.id;
end; $$;

create function public.delete_design(p_design uuid)
returns void language plpgsql security definer
set search_path = public as $$
declare d designs := design_to_change(p_design);
begin
  if crm_via() <> 'app' then
    raise exception 'Only a person can do that, in the app' using errcode = 'P0001';
  end if;
  if d.created_by is distinct from auth.uid() and not has_org_role(d.org_id, array['owner','admin']) then
    raise exception 'Only an admin or whoever added it can delete it' using errcode = 'P0001';
  end if;
  delete from designs where id = d.id;
end; $$;

do $$
declare f text;
begin
  foreach f in array array[
    'can_design(uuid)', 'save_brand(uuid, jsonb)', 'add_design_version(uuid, text, text)',
    'create_design(uuid, text, text, text, text, text, text, text)', 'update_design(uuid, jsonb)',
    'set_design_status(uuid, text, integer)', 'delete_design(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke execute on function public.design_to_change(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------
-- Logos and pictures: design-files/{org}/{file}.
-- ------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('design-files', 'design-files', false, 10485760,
          array['image/png','image/jpeg','image/gif','image/webp','image/avif','image/svg+xml'])
  on conflict (id) do nothing;
create policy "design-files read" on storage.objects for select to authenticated using (
  bucket_id = 'design-files' and public.can_design(((storage.foldername(name))[1])::uuid));
create policy "design-files write" on storage.objects for insert to authenticated with check (
  bucket_id = 'design-files' and public.can_design(((storage.foldername(name))[1])::uuid));
create policy "design-files delete" on storage.objects for delete to authenticated using (
  bucket_id = 'design-files' and public.can_design(((storage.foldername(name))[1])::uuid));

commit;
