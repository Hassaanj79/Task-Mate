-- ============================================================
-- One MCP sign-in for several workspaces, so that the same Claude can work in
-- all of them. Requires 0037. Safe to apply before or after deploying the
-- matching app version. Run it once, as a whole.
--
-- A connection has one row in api_keys per workspace, each with its own access.
-- Logs, roles and disconnecting work per workspace as before: ending one leaves
-- the others. Connections made before this keep working, with their one workspace.
-- ============================================================
begin;

create table public.oauth_connections (
  id         uuid primary key default gen_random_uuid(),
  client_id  uuid not null references public.oauth_clients(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index oauth_connections_client_idx on public.oauth_connections(client_id, user_id);
-- Only the functions below use it.
alter table public.oauth_connections enable row level security;
revoke all on public.oauth_connections from anon, authenticated;

alter table public.api_keys add column connection_id uuid references public.oauth_connections(id) on delete cascade;
create index api_keys_connection_idx on public.api_keys(connection_id) where connection_id is not null;
alter table public.oauth_tokens add column connection_id uuid references public.oauth_connections(id) on delete cascade;

insert into public.oauth_connections (id, client_id, user_id, created_at)
  select id, client_id, created_by, created_at from public.api_keys where client_id is not null;
update public.api_keys set connection_id = id where client_id is not null;
update public.oauth_tokens set connection_id = key_id;

alter table public.oauth_tokens alter column connection_id set not null;
alter table public.oauth_tokens drop column key_id;
create index oauth_tokens_connection_idx on public.oauth_tokens(connection_id);

-- Codes last five minutes: whoever is connecting right now starts again.
delete from public.oauth_codes;
alter table public.oauth_codes drop column org_id, drop column can_write, drop column key_id,
  add column orgs uuid[] not null check (cardinality(orgs) between 1 and 100),
  -- Those of them it may change things in.
  add column write_orgs uuid[] not null,
  add column connection_id uuid references public.oauth_connections(id) on delete set null;

-- A connection without workspaces is over.
create function public.oauth_connection_over()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from oauth_connections c where c.id = old.connection_id
    and not exists (select 1 from api_keys k where k.connection_id = c.id);
  return null;
end; $$;
create trigger api_keys_connection_over after delete on public.api_keys
  for each row when (old.connection_id is not null) execute function public.oauth_connection_over();

create function public.oauth_allow_many(p_client uuid, p_redirect text, p_challenge text, p_orgs uuid[], p_write_orgs uuid[], p_code_hash text)
returns void language plpgsql security definer set search_path = public as $$
begin
  -- Only from the app itself: a key or connection can't make another one.
  if auth.uid() is null or auth.jwt()->>'via' is not null or exists (
      select 1 from unnest(p_orgs) o where not exists (
        select 1 from organization_members m where m.org_id = o and m.user_id = auth.uid() and m.role <> 'guest')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_orgs), 0) not between 1 and 100 or not coalesce(p_write_orgs, '{}') <@ p_orgs
     or oauth_client_name(p_client, p_redirect) is null
     or p_challenge !~ '^[A-Za-z0-9_-]{43}$' or p_code_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'This request is not valid' using errcode = 'P0001';
  end if;
  delete from oauth_codes where expires_at < now() - interval '1 day';
  insert into oauth_codes (code_hash, client_id, redirect_uri, challenge, orgs, write_orgs, user_id)
    values (p_code_hash, p_client, p_redirect, p_challenge, p_orgs, coalesce(p_write_orgs, '{}'), auth.uid());
end; $$;

create or replace function public.oauth_allow(p_client uuid, p_redirect text, p_challenge text, p_org uuid, p_write boolean, p_code_hash text)
returns void language sql security definer set search_path = public as $$
  select oauth_allow_many(p_client, p_redirect, p_challenge, array[p_org], case when p_write then array[p_org] else '{}' end, p_code_hash);
$$;

-- The first argument is now a connection.
drop function public.oauth_store(uuid, text, text);
create function public.oauth_store(p_connection uuid, p_access text, p_refresh text)
returns void language sql security definer set search_path = public as $$
  delete from oauth_tokens where connection_id = p_connection and expires_at < now();
  insert into oauth_tokens (token_hash, connection_id, kind, expires_at) values
    (p_access, p_connection, 'access', now() + interval '1 hour'),
    (p_refresh, p_connection, 'refresh', now() + interval '90 days');
$$;

/* A code for tokens. No row: the code is wrong, old, used, or someone else's. */
create or replace function public.oauth_exchange(p_code_hash text, p_client uuid, p_redirect text, p_verifier text, p_access text, p_refresh text)
returns table (can_write boolean) language plpgsql security definer set search_path = public as $$
declare c oauth_codes%rowtype; v_orgs uuid[]; v_connection uuid;
begin
  select * into c from oauth_codes o where o.code_hash = p_code_hash and o.client_id = p_client for update;
  if c.code_hash is null or c.redirect_uri is distinct from p_redirect
     or c.challenge is distinct from translate(encode(sha256(convert_to(coalesce(p_verifier, ''), 'UTF8')), 'base64'), '+/=', '-_') then
    return;
  end if;
  if c.used_at is not null then
    delete from oauth_connections n where n.id = c.connection_id;
    return;
  end if;
  select array_agg(m.org_id) into v_orgs from organization_members m
    where m.org_id = any(c.orgs) and m.user_id = c.user_id and m.role <> 'guest';
  if c.expires_at < now() or v_orgs is null then return; end if;
  -- Connecting again replaces the one before, so what was left out now ends.
  delete from oauth_connections n where n.client_id = c.client_id and n.user_id = c.user_id;
  insert into oauth_connections (client_id, user_id) values (c.client_id, c.user_id) returning id into v_connection;
  insert into api_keys (org_id, name, prefix, key_hash, can_write, created_by, client_id, connection_id)
    select o, a.name, 'sign-in', encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')), 'hex'),
        o = any(c.write_orgs), c.user_id, a.id, v_connection
      from oauth_clients a, (select distinct unnest(v_orgs) o) x where a.id = c.client_id;
  update oauth_codes o set used_at = now(), connection_id = v_connection where o.code_hash = c.code_hash;
  perform oauth_store(v_connection, p_access, p_refresh);
  return query select v_orgs && c.write_orgs;
end; $$;

/* New tokens for a refresh token, which then stops working. */
create or replace function public.oauth_refresh(p_hash text, p_client uuid, p_access text, p_refresh text)
returns table (can_write boolean) language plpgsql security definer set search_path = public as $$
declare t oauth_tokens%rowtype; v_write boolean;
begin
  select o.* into t from oauth_tokens o where o.token_hash = p_hash and o.kind = 'refresh' for update;
  -- Null when no workspace is left.
  select bool_or(k.can_write) into v_write from api_keys k
    join organization_members m on m.org_id = k.org_id and m.user_id = k.created_by and m.role <> 'guest'
    where k.connection_id = t.connection_id and k.client_id = p_client;
  if v_write is null or t.expires_at < now() then return; end if;
  -- Used before: someone else has it too. A lost answer or two requests at once get half a minute.
  if t.replaced_at < now() - interval '30 seconds' then
    delete from oauth_connections n where n.id = t.connection_id;
    return;
  end if;
  update oauth_tokens o set replaced_at = coalesce(o.replaced_at, now()) where o.token_hash = p_hash;
  perform oauth_store(t.connection_id, p_access, p_refresh);
  return query select v_write;
end; $$;

/* Who an access token acts as, in each of its workspaces. One ends with their membership of it. */
drop function public.oauth_resolve(text);
create function public.oauth_resolve(p_hash text)
returns table (key_id uuid, org_id uuid, user_id uuid, can_write boolean, org_slug text, org_name text)
language sql stable security definer set search_path = public as $$
  select k.id, k.org_id, k.created_by, k.can_write, o.slug::text, o.name::text
    from oauth_tokens t join api_keys k on k.connection_id = t.connection_id
    join organization_members m on m.org_id = k.org_id and m.user_id = k.created_by and m.role <> 'guest'
    join organizations o on o.id = k.org_id
    where t.token_hash = p_hash and t.kind = 'access' and t.expires_at > now()
    order by o.name, o.id;
$$;

/* Notes that the connection calling this was used, in the workspace it was used in. */
create function public.oauth_used()
returns void language sql security definer set search_path = public as $$
  update api_keys set last_used_at = now()
    where id::text = auth.jwt()->>'api_key' and created_by = auth.uid() and client_id is not null
      and (last_used_at is null or last_used_at < now() - interval '1 minute');
$$;

/* The app signs out: its connection ends, in every workspace. */
create or replace function public.oauth_revoke(p_hash text)
returns void language sql security definer set search_path = public as $$
  delete from oauth_connections where id = (select connection_id from oauth_tokens where token_hash = p_hash);
$$;

revoke execute on function public.oauth_connection_over(), public.oauth_store(uuid, text, text), public.oauth_resolve(text),
  public.oauth_used(), public.oauth_allow_many(uuid, text, text, uuid[], uuid[], text) from public, anon, authenticated;
grant execute on function public.oauth_allow_many(uuid, text, text, uuid[], uuid[], text), public.oauth_used() to authenticated;
-- Called without a session: knowing the hash means knowing the token.
grant execute on function public.oauth_resolve(text) to anon, authenticated;

commit;
