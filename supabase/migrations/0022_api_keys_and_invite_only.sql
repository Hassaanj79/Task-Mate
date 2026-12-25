-- ============================================================
-- API keys, and invitation-only sign-up. Safe to apply before or after
-- deploying the matching app version. Existing accounts are not affected.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Invitation-only sign-up. To open sign-up to everyone later:
--      update public.app_config set invite_only = false;
-- ------------------------------------------------------------
create table public.app_config (
  id          boolean primary key default true check (id),
  invite_only boolean not null default true
);
insert into public.app_config default values;
-- No policies: only changeable from the SQL editor.
alter table public.app_config enable row level security;
revoke all on public.app_config from anon, authenticated;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer
set search_path = public as $$
declare
  new_org uuid;
  invited boolean := exists (
    select 1 from invitations
    where lower(email) = lower(new.email) and status = 'pending' and expires_at > now());
begin
  -- The very first account of a new installation needs no invitation.
  if not invited
     and coalesce((select invite_only from app_config), true)
     and exists (select 1 from organizations) then
    raise exception 'Sign-up is by invitation only';
  end if;

  insert into public.profiles (id, email, full_name, avatar_url)
  values (new.id, new.email,
          new.raw_user_meta_data->>'full_name',
          new.raw_user_meta_data->>'avatar_url');

  -- Someone who was invited joins that workspace; they don't need their own.
  if invited then
    return new;
  end if;

  insert into public.organizations (name, slug, created_by)
  values (coalesce(new.raw_user_meta_data->>'full_name','My') || '''s Workspace',
          'org-' || substr(new.id::text,1,8), new.id)
  returning id into new_org;

  insert into public.organization_members (org_id, user_id, role)
  values (new_org, new.id, 'owner');
  return new;
end; $$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- ------------------------------------------------------------
-- 2. API keys. Only a SHA-256 hash is stored; the key itself is shown once.
-- A key acts as the person who created it, inside one workspace.
-- ------------------------------------------------------------
create table public.api_keys (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations(id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 1 and 60),
  -- First characters of the key, to tell keys apart.
  prefix       text not null,
  key_hash     text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  can_write    boolean not null default false,
  created_by   uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz
);
create index api_keys_org_idx on public.api_keys(org_id);

alter table public.api_keys enable row level security;
create policy "api_keys: admins read" on public.api_keys
  for select using (has_org_role(org_id, array['owner','admin']));
create policy "api_keys: admins create own" on public.api_keys
  for insert with check (
    created_by = auth.uid() and has_org_role(org_id, array['owner','admin']));
create policy "api_keys: admins delete" on public.api_keys
  for delete using (has_org_role(org_id, array['owner','admin']));

revoke all on public.api_keys from anon, authenticated;
grant select (id, org_id, name, prefix, can_write, created_by, created_at, last_used_at)
  on public.api_keys to authenticated;
grant insert (org_id, name, prefix, key_hash, can_write, created_by)
  on public.api_keys to authenticated;
grant delete on public.api_keys to authenticated;

-- Look a key up by its hash. Callable without a session: knowing the hash
-- means knowing the key. Stops working once the creator is no longer an
-- owner or admin of the workspace.
create function public.resolve_api_key(p_hash text)
returns table (key_id uuid, org_id uuid, user_id uuid, can_write boolean)
language plpgsql security definer volatile
set search_path = public as $$
declare k api_keys%rowtype;
begin
  select a.* into k from api_keys a
    join organization_members m on m.org_id = a.org_id and m.user_id = a.created_by
    where a.key_hash = p_hash and m.role in ('owner','admin');
  if k.id is null then
    return;
  end if;
  if k.last_used_at is null or k.last_used_at < now() - interval '1 minute' then
    update api_keys set last_used_at = now() where id = k.id;
  end if;
  return query select k.id, k.org_id, k.created_by, k.can_write;
end; $$;
revoke execute on function public.resolve_api_key(text) from public;
grant execute on function public.resolve_api_key(text) to anon, authenticated;
