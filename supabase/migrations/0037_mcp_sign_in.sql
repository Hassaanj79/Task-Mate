-- ============================================================
-- Sign-in for the MCP server (OAuth 2.1), so that Claude and other assistants
-- can be added as a connector without a key. Requires 0022. Safe to apply
-- before or after deploying the matching app version. Run it once, as a whole.
--
-- A connection is a row in api_keys with a client: it acts as the person who
-- allowed it, in one workspace, and the CRM's log names it like a key.
-- Codes and tokens are stored as SHA-256 hashes only.
-- ============================================================
begin;

-- Apps that introduced themselves. Anyone can: it gives them nothing until a
-- person allows it.
create table public.oauth_clients (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(btrim(name)) between 1 and 60),
  redirect_uris text[] not null check (cardinality(redirect_uris) between 1 and 10),
  created_at    timestamptz not null default now()
);

alter table public.api_keys add column client_id uuid references public.oauth_clients(id) on delete cascade;
create index api_keys_client_idx on public.api_keys(client_id) where client_id is not null;
grant select (client_id) on public.api_keys to authenticated;
-- Admins see and end all connections of the workspace, others their own.
create policy "api_keys: own connections" on public.api_keys
  for select using (client_id is not null and created_by = auth.uid());
create policy "api_keys: end own connections" on public.api_keys
  for delete using (client_id is not null and created_by = auth.uid());

create table public.oauth_codes (
  code_hash    text primary key,
  client_id    uuid not null references public.oauth_clients(id) on delete cascade,
  redirect_uri text not null,
  challenge    text not null,
  org_id       uuid not null references public.organizations(id) on delete cascade,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  can_write    boolean not null,
  expires_at   timestamptz not null default now() + interval '5 minutes',
  -- What it was exchanged for. A code used twice ends that connection.
  key_id       uuid references public.api_keys(id) on delete set null,
  used_at      timestamptz
);
create table public.oauth_tokens (
  token_hash  text primary key,
  key_id      uuid not null references public.api_keys(id) on delete cascade,
  kind        text not null check (kind in ('access','refresh')),
  expires_at  timestamptz not null,
  -- Refresh tokens work once.
  replaced_at timestamptz
);
create index oauth_tokens_key_idx on public.oauth_tokens(key_id);

-- Only the functions below use these.
alter table public.oauth_clients enable row level security;
alter table public.oauth_codes   enable row level security;
alter table public.oauth_tokens  enable row level security;
revoke all on public.oauth_clients, public.oauth_codes, public.oauth_tokens from anon, authenticated;

-- https, or an app on the person's own computer, whose port may differ each time.
create function public.oauth_uri_ok(p_uri text)
returns boolean language sql immutable set search_path = public as $$
  select coalesce(char_length(p_uri) <= 500 and (
    p_uri ~ '^https://[^][:space:]/?#@\\<>"[]+(/[^][:space:]#\\<>"[]*)?$'
    or p_uri ~ '^http://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]{1,5})?(/[^][:space:]#\\<>"[]*)?$'), false);
$$;
create function public.oauth_uri_known(p_known text[], p_uri text)
returns boolean language sql immutable set search_path = public as $$
  select oauth_uri_ok(p_uri) and exists (select 1 from unnest(p_known) k
    where k = p_uri or (p_uri like 'http://%' and
      regexp_replace(k, '^(http://(localhost|127\.0\.0\.1|\[::1\])):[0-9]+', '\1')
      = regexp_replace(p_uri, '^(http://(localhost|127\.0\.0\.1|\[::1\])):[0-9]+', '\1')));
$$;

create function public.oauth_register(p_name text, p_redirects text[])
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if coalesce(cardinality(p_redirects), 0) not between 1 and 10
     or exists (select 1 from unnest(p_redirects) u where not oauth_uri_ok(u)) then
    raise exception 'Bad redirect address' using errcode = 'P0001';
  end if;
  -- Those nobody connected.
  delete from oauth_clients c where c.created_at < now() - interval '1 day'
    and not exists (select 1 from api_keys k where k.client_id = c.id);
  if (select count(*) from oauth_clients where created_at > now() - interval '1 hour') >= 300 then
    raise exception 'Too many new apps right now' using errcode = 'P0001';
  end if;
  insert into oauth_clients (name, redirect_uris)
    values (coalesce(nullif(btrim(left(btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', '', 'g')), 60)), ''), 'An app'), p_redirects)
    returning id into v_id;
  return v_id;
end; $$;

/* For the page where people allow it: the app's name, if the address is one of its own. */
create function public.oauth_client_name(p_client uuid, p_redirect text)
returns text language sql security definer stable set search_path = public as $$
  select name from oauth_clients where id = p_client and oauth_uri_known(redirect_uris, p_redirect);
$$;

create function public.oauth_allow(p_client uuid, p_redirect text, p_challenge text, p_org uuid, p_write boolean, p_code_hash text)
returns void language plpgsql security definer set search_path = public as $$
begin
  -- Only from the app itself: a key or connection can't make another one.
  if auth.uid() is null or auth.jwt()->>'via' is not null or not exists (
      select 1 from organization_members where org_id = p_org and user_id = auth.uid() and role <> 'guest') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if oauth_client_name(p_client, p_redirect) is null
     or p_challenge !~ '^[A-Za-z0-9_-]{43}$' or p_code_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'This request is not valid' using errcode = 'P0001';
  end if;
  delete from oauth_codes where expires_at < now() - interval '1 day';
  insert into oauth_codes (code_hash, client_id, redirect_uri, challenge, org_id, user_id, can_write)
    values (p_code_hash, p_client, p_redirect, p_challenge, p_org, auth.uid(), coalesce(p_write, false));
end; $$;

create function public.oauth_store(p_key uuid, p_access text, p_refresh text)
returns void language sql security definer set search_path = public as $$
  delete from oauth_tokens where key_id = p_key and expires_at < now();
  insert into oauth_tokens (token_hash, key_id, kind, expires_at) values
    (p_access, p_key, 'access', now() + interval '1 hour'),
    (p_refresh, p_key, 'refresh', now() + interval '90 days');
$$;

/* A code for tokens. No row: the code is wrong, old, used, or someone else's. */
create function public.oauth_exchange(p_code_hash text, p_client uuid, p_redirect text, p_verifier text, p_access text, p_refresh text)
returns table (can_write boolean) language plpgsql security definer set search_path = public as $$
declare c oauth_codes%rowtype; v_key uuid;
begin
  select * into c from oauth_codes o where o.code_hash = p_code_hash and o.client_id = p_client for update;
  if c.code_hash is null or c.redirect_uri is distinct from p_redirect
     or c.challenge is distinct from translate(encode(sha256(convert_to(coalesce(p_verifier, ''), 'UTF8')), 'base64'), '+/=', '-_') then
    return;
  end if;
  if c.used_at is not null then
    delete from api_keys k where k.id = c.key_id;
    return;
  end if;
  if c.expires_at < now() or not exists (select 1 from organization_members m
      where m.org_id = c.org_id and m.user_id = c.user_id and m.role <> 'guest') then
    return;
  end if;
  -- Connecting again replaces the one before.
  delete from api_keys k where k.client_id = c.client_id and k.org_id = c.org_id and k.created_by = c.user_id;
  insert into api_keys (org_id, name, prefix, key_hash, can_write, created_by, client_id)
    select c.org_id, a.name, 'sign-in', encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')), 'hex'), c.can_write, c.user_id, a.id
      from oauth_clients a where a.id = c.client_id
    returning id into v_key;
  update oauth_codes o set used_at = now(), key_id = v_key where o.code_hash = c.code_hash;
  perform oauth_store(v_key, p_access, p_refresh);
  return query select c.can_write;
end; $$;

/* New tokens for a refresh token, which then stops working. */
create function public.oauth_refresh(p_hash text, p_client uuid, p_access text, p_refresh text)
returns table (can_write boolean) language plpgsql security definer set search_path = public as $$
declare t oauth_tokens%rowtype; k api_keys%rowtype;
begin
  select o.* into t from oauth_tokens o where o.token_hash = p_hash and o.kind = 'refresh' for update;
  select a.* into k from api_keys a join organization_members m on m.org_id = a.org_id and m.user_id = a.created_by and m.role <> 'guest'
    where a.id = t.key_id and a.client_id = p_client;
  if k.id is null or t.expires_at < now() then return; end if;
  -- Used before: someone else has it too. A lost answer or two requests at once get half a minute.
  if t.replaced_at < now() - interval '30 seconds' then
    delete from api_keys a where a.id = k.id;
    return;
  end if;
  update oauth_tokens o set replaced_at = coalesce(o.replaced_at, now()) where o.token_hash = p_hash;
  perform oauth_store(k.id, p_access, p_refresh);
  return query select k.can_write;
end; $$;

/* Who an access token acts as. Ends with their membership. */
create function public.oauth_resolve(p_hash text)
returns table (key_id uuid, org_id uuid, user_id uuid, can_write boolean)
language plpgsql security definer volatile set search_path = public as $$
declare k api_keys%rowtype;
begin
  select a.* into k from oauth_tokens t join api_keys a on a.id = t.key_id
    join organization_members m on m.org_id = a.org_id and m.user_id = a.created_by
    where t.token_hash = p_hash and t.kind = 'access' and t.expires_at > now() and m.role <> 'guest';
  if k.id is null then return; end if;
  if k.last_used_at is null or k.last_used_at < now() - interval '1 minute' then
    update api_keys a set last_used_at = now() where a.id = k.id;
  end if;
  return query select k.id, k.org_id, k.created_by, k.can_write;
end; $$;

/* The app signs out: its connection ends. */
create function public.oauth_revoke(p_hash text)
returns void language sql security definer set search_path = public as $$
  delete from api_keys where id = (select key_id from oauth_tokens where token_hash = p_hash);
$$;

revoke execute on function public.oauth_uri_ok(text), public.oauth_uri_known(text[], text), public.oauth_register(text, text[]),
  public.oauth_client_name(uuid, text), public.oauth_allow(uuid, text, text, uuid, boolean, text), public.oauth_store(uuid, text, text),
  public.oauth_exchange(text, uuid, text, text, text, text), public.oauth_refresh(text, uuid, text, text),
  public.oauth_resolve(text), public.oauth_revoke(text) from public, anon, authenticated;
grant execute on function public.oauth_client_name(uuid, text), public.oauth_allow(uuid, text, text, uuid, boolean, text) to authenticated;
-- Called without a session: knowing the hash means knowing the code or token.
grant execute on function public.oauth_register(text, text[]), public.oauth_exchange(text, uuid, text, text, text, text),
  public.oauth_refresh(text, uuid, text, text), public.oauth_resolve(text), public.oauth_revoke(text) to anon, authenticated;

commit;
