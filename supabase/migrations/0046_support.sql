-- ============================================================
-- Support: a chat for the visitors of a website, answered from a shared inbox.
-- Also saved replies, help articles, messages that open by themselves, ratings
-- and emails about answers nobody saw. Requires 0045. Safe to apply before or
-- after deploying the matching app version; until then Support says it isn't
-- set up.
--
-- Who sees what:
--   * the inbox: everyone in the workspace but guests. Owners and admins set
--     up websites and delete conversations.
--   * a visitor: only their own conversations, without the team's notes. They
--     have no account. Their browser keeps a long random key; the database
--     keeps only its hash.
--   * API keys and connected apps (MCP): nothing at all.
-- ============================================================
begin;

create function public.can_support(p_org uuid)
returns boolean language sql security definer stable
set search_path = public as $$
  select auth.jwt()->>'via' is null and has_org_role(p_org, array['owner','admin','member']);
$$;
create function public.can_run_support(p_org uuid)
returns boolean language sql security definer stable
set search_path = public as $$
  select auth.jwt()->>'via' is null and has_org_role(p_org, array['owner','admin']);
$$;
revoke execute on function public.can_support(uuid), public.can_run_support(uuid) from public, anon;
grant  execute on function public.can_support(uuid), public.can_run_support(uuid) to authenticated;

-- ------------------------------------------------------------
-- 1. Websites and what is set up for them
-- ------------------------------------------------------------
create table public.support_sites (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  -- In the website's code, for all to see. It lets people write in, nothing more.
  key         text not null unique default replace(gen_random_uuid()::text, '-', ''),
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  enabled     boolean not null default true,
  -- Where it may be shown, such as example.com (and what's below it). Empty: anywhere.
  domains     text[] not null default '{}' check (cardinality(domains) <= 50),
  color       text not null default '#c94229' check (color ~ '^#[0-9a-f]{6}$'),
  side        text not null default 'right' check (side in ('right','left')),
  greeting    text not null default 'Hi there' check (char_length(greeting) <= 80),
  intro       text not null default 'Ask us anything, or tell us what you need.' check (char_length(intro) <= 200),
  -- What people can expect: "a few minutes", "a few hours", "a day". Empty says nothing.
  reply_time  text not null default 'hours' check (reply_time in ('','minutes','hours','day')),
  -- {"tz": "Europe/London", "days": {"1": ["09:00","17:00"]}}, 0 is Sunday. null: always open.
  hours       jsonb check (hours is null or (jsonb_typeof(hours->'days') = 'object' and octet_length(hours::text) <= 2000)),
  away        text not null default 'We''re away right now. Leave your email and we''ll get back to you.' check (char_length(away) <= 300),
  -- Whether to ask for an email address: before the first message, after it, or never.
  ask_email   text not null default 'after' check (ask_email in ('before','after','never')),
  ask_rating  boolean not null default true,
  show_team   boolean not null default true,
  -- Only take someone's word for who they are with a signature.
  signed_only boolean not null default false,
  -- Who hears about new conversations. Empty: everyone who can answer.
  team        uuid[] not null default '{}' check (cardinality(team) <= 100),
  assign      text not null default 'nobody' check (assign in ('nobody','turns')),
  -- Someone who leaves an email address becomes a lead in the CRM.
  make_leads  boolean not null default false,
  created_by  uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (org_id, id)
);
create index support_sites_org_idx on public.support_sites(org_id, created_at);

-- Signs who is signed in on the website. For its server only.
create table public.support_secrets (
  site_id uuid primary key references public.support_sites(id) on delete cascade,
  secret  text not null
);

-- Someone who isn't at work isn't given new conversations.
create table public.support_away (
  org_id  uuid not null,
  user_id uuid not null,
  since   timestamptz not null default now(),
  primary key (org_id, user_id),
  foreign key (org_id, user_id) references public.organization_members(org_id, user_id) on delete cascade
);

create table public.support_replies (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  -- Found by it when typing "/".
  title      text not null check (char_length(btrim(title)) between 1 and 80),
  body       text not null check (char_length(btrim(body)) between 1 and 5000),
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index support_replies_org_idx on public.support_replies(org_id, title);

create table public.support_articles (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  -- null: for all websites.
  site_id    uuid,
  title      text not null default '' check (char_length(title) <= 200),
  summary    text not null default '' check (char_length(summary) <= 300),
  topic      text not null default '' check (char_length(topic) <= 80),
  body       jsonb check (body is null or (jsonb_typeof(body) = 'object' and octet_length(body::text) <= 500000)),
  published  boolean not null default false,
  views      integer not null default 0,
  helped     integer not null default 0,
  not_helped integer not null default 0,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search     tsvector,
  check (not published or btrim(title) <> ''),
  foreign key (org_id, site_id) references public.support_sites(org_id, id) on delete cascade
);
create index support_articles_org_idx on public.support_articles(org_id, topic, title);
create index support_articles_site_idx on public.support_articles(org_id, site_id);
create index support_articles_search_idx on public.support_articles using gin (search);

create function public.support_article_changed()
returns trigger language plpgsql
set search_path = public as $$
begin
  new.search := setweight(to_tsvector('simple', new.title), 'A') || setweight(to_tsvector('simple', new.topic || ' ' || new.summary), 'B')
    || to_tsvector('simple', left(coalesce((select string_agg(t #>> '{}', ' ') from jsonb_path_query(new.body, 'strict $.**.text') t
         where jsonb_typeof(t) = 'string'), ''), 200000));
  if tg_op = 'UPDATE' and (new.title, new.summary, new.topic, new.body, new.published)
       is distinct from (old.title, old.summary, old.topic, old.body, old.published) then
    new.updated_at := now();
  end if;
  return new;
end; $$;
create trigger trg_support_article before insert or update on public.support_articles
  for each row execute function public.support_article_changed();

-- Messages that show by themselves on some pages.
create table public.support_prompts (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  site_id    uuid not null,
  body       text not null check (char_length(btrim(body)) between 1 and 500),
  -- Whose name and picture it comes with.
  sender_id  uuid references public.profiles(id) on delete set null,
  -- Part of the page's address, such as /pricing. Empty: every page.
  page       text not null default '' check (char_length(page) <= 200),
  seconds    integer not null default 10 check (seconds between 0 and 600),
  enabled    boolean not null default true,
  answers    integer not null default 0,
  created_at timestamptz not null default now(),
  foreign key (org_id, site_id) references public.support_sites(org_id, id) on delete cascade
);
create index support_prompts_site_idx on public.support_prompts(org_id, site_id);

-- ------------------------------------------------------------
-- 2. Visitors and conversations
-- ------------------------------------------------------------
create table public.support_visitors (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  site_id     uuid not null,
  -- The topic their browser listens to. Nothing but "look again" is said there.
  live        uuid not null unique default gen_random_uuid(),
  -- Who they are on the website, once its server signed for it.
  external_id text check (char_length(external_id) between 1 and 200),
  name        text check (char_length(name) <= 120),
  email       text check (char_length(email) <= 320 and email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  -- Signed for by the website, or they opened a link we sent there.
  email_ok    boolean not null default false,
  -- What the website tells about them, such as their plan.
  data        jsonb not null default '{}' check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 8000),
  -- Where they are: page, title, referrer, browser, country, city, tz, lang.
  about       jsonb not null default '{}' check (jsonb_typeof(about) = 'object' and octet_length(about::text) <= 8000),
  contact_id  uuid,
  blocked_at  timestamptz,
  ip_hash     text,
  first_seen  timestamptz not null default now(),
  last_seen   timestamptz not null default now(),
  foreign key (org_id, site_id) references public.support_sites(org_id, id) on delete cascade,
  foreign key (org_id, contact_id) references public.crm_contacts(org_id, id) on delete set null (contact_id),
  unique (org_id, id)
);
create unique index support_visitors_external_idx on public.support_visitors(site_id, external_id);
create index support_visitors_site_idx on public.support_visitors(org_id, site_id);
create index support_visitors_contact_idx on public.support_visitors(org_id, contact_id) where contact_id is not null;
create index support_visitors_ip_idx on public.support_visitors(site_id, ip_hash, first_seen);

create table public.support_keys (
  hash       text primary key,
  visitor_id uuid not null references public.support_visitors(id) on delete cascade,
  -- The address a link was sent to; opening it shows it's theirs.
  email      text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '1 year'
);
create index support_keys_visitor_idx on public.support_keys(visitor_id);

create table public.support_conversations (
  id              uuid primary key,
  org_id          uuid not null references public.organizations(id) on delete cascade,
  site_id         uuid not null,
  visitor_id      uuid not null,
  status          text not null default 'open' check (status in ('open','snoozed','closed')),
  snoozed_until   timestamptz,
  assignee_id     uuid,
  tags            text[] not null default '{}' check (cardinality(tags) <= 20),
  last_seq        bigint not null default 0,
  -- For the list: the last thing either side said. Notes don't count.
  last_message_at timestamptz not null default now(),
  last_text       text not null default '',
  last_from       text not null default 'visitor' check (last_from in ('visitor','team','auto')),
  -- Since when they wait for an answer.
  waiting_since   timestamptz,
  first_reply_at  timestamptz,
  first_reply_by  uuid references public.profiles(id) on delete set null,
  closed_at       timestamptz,
  closed_by       uuid references public.profiles(id) on delete set null,
  visitor_read    bigint not null default 0,
  rating          smallint check (rating between 1 and 5),
  rating_text     text check (char_length(rating_text) <= 1000),
  -- The last message emailed to the visitor, and tries that are under way.
  emailed_seq     bigint not null default 0,
  email_taken_at  timestamptz,
  email_tries     integer not null default 0,
  team_emailed_at timestamptz,
  created_at      timestamptz not null default now(),
  foreign key (org_id, site_id) references public.support_sites(org_id, id) on delete cascade,
  foreign key (org_id, visitor_id) references public.support_visitors(org_id, id) on delete cascade,
  foreign key (org_id, assignee_id) references public.organization_members(org_id, user_id) on delete set null (assignee_id)
);
create index support_conversations_list_idx on public.support_conversations(org_id, status, last_message_at desc);
create index support_conversations_mine_idx on public.support_conversations(org_id, assignee_id, status);
create index support_conversations_visitor_idx on public.support_conversations(org_id, visitor_id, last_message_at desc);
create index support_conversations_site_idx on public.support_conversations(org_id, site_id);
create index support_conversations_snoozed_idx on public.support_conversations(snoozed_until) where status = 'snoozed';
create index support_conversations_waiting_idx on public.support_conversations(waiting_since) where waiting_since is not null;
create index support_conversations_created_idx on public.support_conversations(org_id, created_at);

create table public.support_messages (
  id              uuid primary key,
  -- Counts up within the conversation.
  seq             bigint not null,
  conversation_id uuid not null references public.support_conversations(id) on delete cascade,
  org_id          uuid not null references public.organizations(id) on delete cascade,
  -- auto: a message that opened by itself. note and event are for the team only.
  kind            text not null check (kind in ('visitor','team','auto','note','event')),
  author_id       uuid references public.profiles(id) on delete set null,
  body            text not null default '' check (char_length(body) <= 12000),
  mentions        uuid[] not null default '{}',
  -- [{"path","name","size","mime","width","height"}]
  files           jsonb not null default '[]',
  created_at      timestamptz not null default now(),
  unique (conversation_id, seq)
);
create index support_messages_org_idx on public.support_messages(org_id, created_at);
create index support_messages_search_idx on public.support_messages using gin (to_tsvector('simple', body));

create table public.support_reads (
  conversation_id uuid not null references public.support_conversations(id) on delete cascade,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  last_read       bigint not null default 0,
  primary key (conversation_id, user_id)
);
create index support_reads_user_idx on public.support_reads(user_id);

-- Places for files of visitors, each good for one upload.
create table public.support_uploads (
  path       text primary key,
  visitor_id uuid not null references public.support_visitors(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index support_uploads_visitor_idx on public.support_uploads(visitor_id, created_at);

alter table public.notifications add column support_conversation_id uuid references public.support_conversations(id) on delete cascade;
create index notifications_support_idx on public.notifications(support_conversation_id) where support_conversation_id is not null;

-- ------------------------------------------------------------
-- 3. Access
-- ------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['support_sites','support_secrets','support_away','support_replies','support_articles','support_prompts',
      'support_visitors','support_keys','support_conversations','support_messages','support_reads','support_uploads'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
  foreach t in array array['support_sites','support_away','support_replies','support_articles','support_prompts',
      'support_visitors','support_conversations','support_messages'] loop
    execute format('create policy "support: read" on public.%I for select to authenticated using (can_support(org_id))', t);
  end loop;
  foreach t in array array['support_sites','support_prompts'] loop
    execute format('create policy "support: admins add" on public.%I for insert to authenticated with check (can_run_support(org_id))', t);
    execute format('create policy "support: admins change" on public.%I for update to authenticated using (can_run_support(org_id))', t);
    execute format('create policy "support: admins remove" on public.%I for delete to authenticated using (can_run_support(org_id))', t);
  end loop;
  foreach t in array array['support_replies','support_articles'] loop
    execute format('create policy "support: add" on public.%I for insert to authenticated with check (can_support(org_id))', t);
    execute format('create policy "support: change" on public.%I for update to authenticated using (can_support(org_id))', t);
    execute format('create policy "support: remove" on public.%I for delete to authenticated using (can_support(org_id))', t);
  end loop;
end $$;
create policy "support: admins read" on public.support_secrets for select to authenticated
  using (exists (select 1 from public.support_sites s where s.id = site_id and can_run_support(s.org_id)));
create policy "support: own away" on public.support_away for insert to authenticated with check (can_support(org_id) and user_id = auth.uid());
create policy "support: back" on public.support_away for delete to authenticated using (can_support(org_id) and user_id = auth.uid());

grant select, delete on public.support_sites, public.support_prompts, public.support_replies, public.support_articles, public.support_away to authenticated;
grant select on public.support_secrets, public.support_conversations, public.support_messages to authenticated;
grant select (id, org_id, site_id, live, external_id, name, email, email_ok, data, about, contact_id, blocked_at, first_seen, last_seen)
  on public.support_visitors to authenticated;
grant insert (org_id, user_id) on public.support_away to authenticated;
grant insert (org_id, name, color, domains) on public.support_sites to authenticated;
grant update (name, enabled, domains, color, side, greeting, intro, reply_time, hours, away, ask_email, ask_rating, show_team,
              signed_only, team, assign, make_leads) on public.support_sites to authenticated;
grant insert (org_id, title, body), update (title, body) on public.support_replies to authenticated;
grant insert (id, org_id, site_id, title, summary, topic, body, published), update (site_id, title, summary, topic, body, published)
  on public.support_articles to authenticated;
grant insert (org_id, site_id, body, sender_id, page, seconds, enabled), update (body, sender_id, page, seconds, enabled)
  on public.support_prompts to authenticated;

create function public.support_new_secret()
returns text language sql volatile
set search_path = public as $$
  select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
$$;
revoke execute on function public.support_new_secret() from public, anon, authenticated;

create function public.support_site_added()
returns trigger language plpgsql security definer
set search_path = public as $$
begin
  insert into support_secrets (site_id, secret) values (new.id, support_new_secret());
  return null;
end; $$;
revoke execute on function public.support_site_added() from public, anon, authenticated;
create trigger trg_support_site after insert on public.support_sites
  for each row execute function public.support_site_added();

create function public.renew_support_secret(p_site uuid)
returns text language plpgsql security definer
set search_path = public as $$
declare v text := support_new_secret();
begin
  if not coalesce((select can_run_support(org_id) from support_sites where id = p_site), false) then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
  update support_secrets set secret = v where site_id = p_site;
  return v;
end; $$;

-- ------------------------------------------------------------
-- 4. Live updates. As in team chat, only that something changed is said.
-- support-org:{workspace} and support:{conversation} are for the team.
-- support-live:{live} is open to whoever knows it: the visitor, and the team.
-- ------------------------------------------------------------
create function public.support_announce(p_topic text, p_event text, p_payload jsonb, p_private boolean)
returns void language plpgsql security definer
set search_path = public as $$
begin
  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is null then return; end if;
  execute 'select realtime.send($1, $2, $3, $4)' using p_payload, p_event, p_topic, p_private;
exception when others then
  raise warning 'support_announce: %', sqlerrm;
end; $$;
revoke execute on function public.support_announce(text, text, jsonb, boolean) from public, anon, authenticated;

create function public.support_topic_ok(p_topic text, p_extension text, p_sending boolean)
returns boolean language plpgsql stable security definer
set search_path = public as $$
declare v_id uuid;
begin
  if p_topic !~ '^support(-org)?:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then return false; end if;
  v_id := split_part(p_topic, ':', 2)::uuid;
  if p_topic like 'support-org:%' then return not p_sending and can_support(v_id); end if;
  -- Who else has the conversation open.
  return p_extension = 'presence' and coalesce((select can_support(org_id) from support_conversations where id = v_id), false);
end; $$;
revoke execute on function public.support_topic_ok(text, text, boolean) from public, anon;
grant  execute on function public.support_topic_ok(text, text, boolean) to authenticated;
do $$
begin
  if to_regclass('realtime.messages') is not null then
    execute $p$create policy "support: listen" on realtime.messages for select to authenticated
      using (public.support_topic_ok(realtime.topic(), extension, false))$p$;
    execute $p$create policy "support: send" on realtime.messages for insert to authenticated
      with check (public.support_topic_ok(realtime.topic(), extension, true))$p$;
  end if;
end $$;

-- p_visitor: they have something to see as well.
create function public.support_tell(c public.support_conversations, p_visitor boolean)
returns void language plpgsql
set search_path = public as $$
begin
  perform support_announce('support-org:' || c.org_id, 'change', jsonb_build_object('conversation', c.id), true);
  if p_visitor then
    perform support_announce('support-live:' || (select live from support_visitors where id = c.visitor_id), 'change',
      jsonb_build_object('conversation', c.id), false);
  end if;
end; $$;
revoke execute on function public.support_tell(public.support_conversations, boolean) from public, anon, authenticated;

-- ------------------------------------------------------------
-- 5. Helpers
-- ------------------------------------------------------------
create function public.support_hash(p_key text)
returns text language sql immutable
set search_path = public as $$ select encode(sha256(convert_to(p_key, 'UTF8')), 'hex'); $$;

-- HMAC-SHA256 in hex, for secrets of up to 64 bytes.
create function public.support_sign(p_secret text, p_text text)
returns text language plpgsql immutable
set search_path = public as $$
declare
  k     bytea := convert_to(p_secret, 'UTF8');
  inner_pad bytea;
  outer_pad bytea;
begin
  k := k || decode(repeat('00', 64 - octet_length(k)), 'hex');
  inner_pad := k; outer_pad := k;
  for i in 0..63 loop
    inner_pad := set_byte(inner_pad, i, get_byte(k, i) # 54);
    outer_pad := set_byte(outer_pad, i, get_byte(k, i) # 92);
  end loop;
  return encode(sha256(outer_pad || sha256(inner_pad || convert_to(p_text, 'UTF8'))), 'hex');
end; $$;
revoke execute on function public.support_hash(text), public.support_sign(text, text) from public, anon, authenticated;

create function public.support_visitor_of(p_key text)
returns public.support_visitors language sql stable
set search_path = public as $$
  select v.* from support_keys k join support_visitors v on v.id = k.visitor_id join support_sites s on s.id = v.site_id
    where k.hash = support_hash(p_key) and k.expires_at > now() and s.enabled;
$$;
revoke execute on function public.support_visitor_of(text) from public, anon, authenticated;

create function public.need_support(p_conversation uuid)
returns public.support_conversations language plpgsql
set search_path = public as $$
declare c support_conversations%rowtype;
begin
  select * into c from support_conversations where id = p_conversation for update;
  if c.id is null or not can_support(c.org_id) then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
  return c;
end; $$;
revoke execute on function public.need_support(uuid) from public, anon, authenticated;

-- Those who hear about a website's conversations.
create function public.support_team(p_site uuid)
returns setof uuid language sql stable
set search_path = public as $$
  select m.user_id from support_sites s join organization_members m on m.org_id = s.org_id and m.role <> 'guest'
    where s.id = p_site and (m.user_id = any(s.team) or not exists (
      select 1 from organization_members x where x.org_id = s.org_id and x.role <> 'guest' and x.user_id = any(s.team)));
$$;
revoke execute on function public.support_team(uuid) from public, anon, authenticated;

create function public.support_face(p_user uuid)
returns jsonb language sql stable
set search_path = public as $$
  select jsonb_build_object('name', coalesce(split_part(nullif(btrim(full_name), ''), ' ', 1), 'Team'), 'avatar', avatar_url)
    from profiles where id = p_user;
$$;
revoke execute on function public.support_face(uuid) from public, anon, authenticated;

create function public.support_called(v public.support_visitors)
returns text language sql stable
set search_path = public as $$ select coalesce(nullif(btrim(v.name), ''), v.email, 'A visitor'); $$;
revoke execute on function public.support_called(public.support_visitors) from public, anon, authenticated;

create function public.support_snippet(p_body text, p_files jsonb)
returns text language sql immutable
set search_path = public as $$
  select coalesce(nullif(left(btrim(regexp_replace(p_body, '\s+', ' ', 'g')), 200), ''),
    case when p_files->0->>'mime' like 'image/%' then 'Sent a picture' else 'Sent a file' end);
$$;
revoke execute on function public.support_snippet(text, jsonb) from public, anon, authenticated;

create function public.support_add(p_conversation uuid, p_id uuid, p_kind text, p_author uuid, p_body text,
  p_mentions uuid[] default '{}', p_files jsonb default '[]')
returns bigint language plpgsql
set search_path = public as $$
declare v bigint; v_org uuid;
begin
  update support_conversations set last_seq = last_seq + 1 where id = p_conversation returning last_seq, org_id into v, v_org;
  insert into support_messages (id, seq, conversation_id, org_id, kind, author_id, body, mentions, files, created_at)
    values (p_id, v, p_conversation, v_org, p_kind, p_author, p_body, p_mentions, p_files, clock_timestamp());
  return v;
end; $$;
revoke execute on function public.support_add(uuid, uuid, text, uuid, text, uuid[], jsonb) from public, anon, authenticated;

create function public.support_event(p_conversation uuid, p_body text)
returns void language sql
set search_path = public as $$
  select support_add(p_conversation, gen_random_uuid(), 'event', auth.uid(), p_body);
$$;
revoke execute on function public.support_event(uuid, text) from public, anon, authenticated;

-- Only files that are really there, in a folder of whoever sends them.
create function public.support_files(p_files jsonb, p_folder text)
returns jsonb language plpgsql stable security definer
set search_path = public as $$
declare f jsonb; v jsonb := '[]';
begin
  if p_files is null then return v; end if;
  if jsonb_typeof(p_files) <> 'array' or jsonb_array_length(p_files) > 5 then
    raise exception 'A message holds up to 5 files.' using errcode = 'P0001';
  end if;
  for f in select * from jsonb_array_elements(p_files) loop
    if coalesce(strpos(f->>'path', p_folder), 0) <> 1
       or not exists (select 1 from storage.objects o where o.bucket_id = 'support-files' and o.name = f->>'path') then
      raise exception 'A file didn''t arrive. Attach it again.' using errcode = 'P0001';
    end if;
    v := v || jsonb_strip_nulls(jsonb_build_object(
      'path', f->>'path', 'name', coalesce(nullif(left(f->>'name', 255), ''), 'file'), 'mime', left(coalesce(f->>'mime', ''), 150),
      'size', case when jsonb_typeof(f->'size') = 'number' then greatest((f->>'size')::numeric, 0)::bigint else 0 end,
      'width', case when jsonb_typeof(f->'width') = 'number' then least(greatest((f->>'width')::numeric, 1), 50000)::int end,
      'height', case when jsonb_typeof(f->'height') = 'number' then least(greatest((f->>'height')::numeric, 1), 50000)::int end));
  end loop;
  return v;
end; $$;
revoke execute on function public.support_files(jsonb, text) from public, anon, authenticated;

-- One notification per person and conversation: a new message replaces what
-- they haven't read. The first line is who, the rest what.
create function public.support_notify(c public.support_conversations, p_users uuid[], p_type text, p_actor uuid, p_body text)
returns void language plpgsql
set search_path = public as $$
begin
  if p_type = 'support' then
    delete from notifications where support_conversation_id = c.id and type = 'support' and not read and recipient_id = any(p_users);
  end if;
  insert into notifications (org_id, recipient_id, actor_id, type, body, support_conversation_id)
    select c.org_id, m.user_id, p_actor, p_type, p_body, c.id from organization_members m
      where m.org_id = c.org_id and m.role <> 'guest' and m.user_id = any(p_users) and m.user_id is distinct from p_actor;
end; $$;
revoke execute on function public.support_notify(public.support_conversations, uuid[], text, uuid, text) from public, anon, authenticated;

-- The visitor's record in the CRM. An existing one is found by its address.
create function public.support_to_crm(v public.support_visitors)
returns uuid language plpgsql
set search_path = public as $$
declare v_id uuid; v_name text := nullif(btrim(v.name), '');
begin
  if v.contact_id is not null then return v.contact_id; end if;
  if v.email is null and v_name is null then return null; end if;
  if v.email is not null then
    select id into v_id from crm_contacts where org_id = v.org_id and lower(email) = lower(v.email);
  end if;
  if v_id is null then
    insert into crm_contacts (org_id, first_name, last_name, email, created_by, properties)
      values (v.org_id, split_part(v_name, ' ', 1), nullif(btrim(substr(v_name, strpos(v_name || ' ', ' '))), ''), v.email, auth.uid(),
              jsonb_build_object('source', 'Website chat'))
      on conflict (org_id, lower(email)) do nothing returning id into v_id;
    if v_id is null then select id into v_id from crm_contacts where org_id = v.org_id and lower(email) = lower(v.email); end if;
  end if;
  update support_visitors set contact_id = v_id where id = v.id;
  return v_id;
end; $$;
revoke execute on function public.support_to_crm(public.support_visitors) from public, anon, authenticated;

-- An address was given: known in the CRM, or a new lead if that's wanted.
create function public.support_match(p_visitor uuid)
returns void language plpgsql
set search_path = public as $$
declare v support_visitors%rowtype;
begin
  select * into v from support_visitors where id = p_visitor;
  if v.email is null or v.contact_id is not null then return; end if;
  update support_visitors set contact_id = (select id from crm_contacts where org_id = v.org_id and lower(email) = lower(v.email))
    where id = v.id returning * into v;
  if v.contact_id is null and (select make_leads from support_sites where id = v.site_id)
     and exists (select 1 from support_conversations where visitor_id = v.id) then
    -- A lead that can't be made is no reason to lose the message.
    begin perform support_to_crm(v);
    exception when others then raise warning 'support_match: %', sqlerrm; end;
  end if;
end; $$;
revoke execute on function public.support_match(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------
-- 6. What the website's chat calls. Anyone may, so nothing in it is trusted.
-- ------------------------------------------------------------
-- How the chat looks and what's in it. {"state"} is on or off.
create function public.support_site(p_site text)
returns jsonb language sql security definer stable
set search_path = public as $$
  select coalesce((select jsonb_build_object(
      'state', 'on', 'name', s.name, 'domains', s.domains, 'color', s.color, 'side', s.side, 'greeting', s.greeting, 'intro', s.intro,
      'reply_time', s.reply_time, 'hours', s.hours, 'away', s.away, 'ask_email', s.ask_email, 'ask_rating', s.ask_rating,
      'team', case when s.show_team then (select coalesce(jsonb_agg(support_face(u)), '[]') from (
          select u from support_team(s.id) u where not exists (select 1 from support_away a where a.org_id = s.org_id and a.user_id = u)
            order by u limit 4) t) else '[]' end,
      'prompts', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'body', p.body, 'page', p.page, 'seconds', p.seconds,
            'sender', support_face(p.sender_id)) order by p.page = '', p.created_at), '[]')
          from support_prompts p where p.site_id = s.id and p.enabled),
      'articles', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'summary', a.summary, 'topic', a.topic)
            order by a.topic, a.title), '[]')
          from (select * from support_articles where org_id = s.org_id and published and (site_id is null or site_id = s.id)
                order by topic, title limit 300) a))
    from support_sites s where s.key = p_site and s.enabled), '{"state":"off"}');
$$;

create function public.support_my_list(v public.support_visitors)
returns jsonb language sql stable
set search_path = public as $$
  select jsonb_build_object(
    'visitor', jsonb_build_object('name', v.name, 'email', v.email, 'live', v.live, 'known', v.external_id is not null),
    'conversations', (select coalesce(jsonb_agg(jsonb_build_object(
          'id', c.id, 'status', case when c.status = 'closed' then 'closed' else 'open' end, 'last_message_at', c.last_message_at,
          'last_text', c.last_text, 'last_from', c.last_from, 'rating', c.rating,
          'author', (select support_face(m.author_id) from support_messages m where m.conversation_id = c.id and m.kind = 'team' order by m.seq desc limit 1),
          'unread', (select count(*) from support_messages m where m.conversation_id = c.id and m.kind = 'team' and m.seq > c.visitor_read)
        ) order by c.last_message_at desc), '[]')
      from (select * from support_conversations where visitor_id = v.id order by last_message_at desc limit 50) c));
$$;
revoke execute on function public.support_my_list(public.support_visitors) from public, anon, authenticated;

create function public.support_about(p jsonb)
returns jsonb language sql immutable
set search_path = public as $$
  select coalesce(jsonb_object_agg(k, left(x #>> '{}', 500)), '{}') from jsonb_each(case when jsonb_typeof(p) = 'object' then p else '{}' end) e(k, x)
    where k in ('page','title','referrer','browser','country','city','tz','lang') and jsonb_typeof(x) = 'string' and x #>> '{}' <> '';
$$;
create function public.support_data(p jsonb)
returns jsonb language sql immutable
set search_path = public as $$
  select coalesce(jsonb_object_agg(left(k, 60), case when jsonb_typeof(x) = 'string' then to_jsonb(left(x #>> '{}', 300)) else x end), '{}')
    from (select * from jsonb_each(case when jsonb_typeof(p) = 'object' then p else '{}' end) limit 20) e(k, x)
    where jsonb_typeof(x) in ('string','number','boolean');
$$;
revoke execute on function public.support_about(jsonb), public.support_data(jsonb) from public, anon, authenticated;

create function public.support_email_of(p text)
returns text language sql immutable
set search_path = public as $$
  select case when char_length(btrim(p)) <= 320 and btrim(p) ~ '^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$' then btrim(p) end;
$$;
revoke execute on function public.support_email_of(text) from public, anon, authenticated;

-- Who has this key; makes them when p_make. p_who is what the website says:
-- {"id","email","name","data","hash"}. With a right hash it's believed, and all
-- of that person's devices share their conversations. Without, it's only noted.
create function public.support_enter(p_site text, p_key text, p_who jsonb, p_about jsonb, p_make boolean)
returns public.support_visitors language plpgsql
set search_path = public as $$
declare
  s       support_sites%rowtype;
  v       support_visitors%rowtype;
  known   support_visitors%rowtype;
  v_who   jsonb := case when jsonb_typeof(p_who) = 'object' then p_who else '{}' end;
  v_id    text := nullif(v_who->>'id', '');
  v_email text := support_email_of(v_who->>'email');
  v_name  text := nullif(left(btrim(v_who->>'name'), 120), '');
  v_ok    boolean := false;
  v_ip    text;
  v_head  text := nullif(current_setting('request.headers', true), '');
begin
  if coalesce(p_key, '') !~ '^[A-Za-z0-9_-]{40,100}$' then raise exception 'Something is wrong with this chat. Reload the page.' using errcode = 'P0001'; end if;
  select * into s from support_sites where key = p_site and enabled;
  if s.id is null then raise exception 'This chat isn''t available.' using errcode = 'P0001'; end if;
  if v_id is not null and v_who->>'hash' is not null then
    v_ok := char_length(v_id) <= 200 and support_hash(lower(v_who->>'hash')) =
      support_hash(support_sign((select secret from support_secrets where site_id = s.id), v_id || E'\n' || coalesce(v_who->>'email', '')));
    if not v_ok then raise exception 'The signature of this person isn''t right.' using errcode = 'P0001'; end if;
  end if;

  select x.* into v from support_visitor_of(p_key) x;
  -- A key of another website's chat.
  if v.id is not null and v.site_id <> s.id then raise exception 'Something is wrong with this chat. Reload the page.' using errcode = 'P0001'; end if;

  if v_ok then
    -- One device at a time: two at once would make the same person twice.
    perform pg_advisory_xact_lock(hashtextextended(s.id || v_id, 0));
    if v.external_id is not null and v.external_id <> v_id then
      raise exception 'Someone else is signed in now.' using errcode = 'P0001', hint = 'other';
    end if;
    select * into known from support_visitors where site_id = s.id and external_id = v_id;
    if known.id is not null and v.id is not null and known.id <> v.id then
      -- They wrote before signing in: that goes with them.
      update support_conversations set visitor_id = known.id where visitor_id = v.id;
      update support_keys set visitor_id = known.id where visitor_id = v.id;
      update support_uploads set visitor_id = known.id where visitor_id = v.id;
      if v.blocked_at is not null then update support_visitors set blocked_at = coalesce(blocked_at, v.blocked_at) where id = known.id; end if;
      delete from support_visitors where id = v.id;
      v := known;
    elsif known.id is not null then
      v := known;
      insert into support_keys (hash, visitor_id) values (support_hash(p_key), v.id) on conflict (hash) do nothing;
    end if;
  end if;

  if v.id is null then
    if not p_make and not v_ok then return v; end if;
    v_ip := case when v_head is not null then coalesce(v_head::jsonb->>'cf-connecting-ip', split_part(v_head::jsonb->>'x-forwarded-for', ',', 1)) end;
    -- Kept only to notice floods, and not as an address.
    v_ip := case when v_ip <> '' then left(support_hash(s.id || v_ip), 32) end;
    if not v_ok and ((v_ip is not null and (select count(*) from support_visitors where site_id = s.id and ip_hash = v_ip and first_seen > now() - interval '1 hour') >= 20)
       or (select count(*) from support_visitors where org_id = s.org_id and site_id = s.id and first_seen > now() - interval '1 minute' and external_id is null) >= 60) then
      raise exception 'A lot of people are writing right now. Try again in a few minutes.' using errcode = 'P0001';
    end if;
    insert into support_visitors (org_id, site_id, external_id, ip_hash) values (s.org_id, s.id, case when v_ok then v_id end, v_ip) returning * into v;
    insert into support_keys (hash, visitor_id) values (support_hash(p_key), v.id);
  end if;

  -- What's signed for replaces what was typed, never the other way round.
  update support_visitors set
      external_id = case when v_ok then v_id else external_id end,
      name = case when v_ok or external_id is null then coalesce(v_name, name) else name end,
      email = case when v_ok then coalesce(v_email, email) when external_id is null and not email_ok and not s.signed_only then coalesce(v_email, email) else email end,
      email_ok = case when v_ok and v_email is not null then true else email_ok end,
      data = case when v_ok or (external_id is null and not s.signed_only) then
          case when v_who ? 'data' or v_id is not null then support_data(v_who->'data' ) || case when v_ok or v_id is null then '{}' else jsonb_build_object('id', left(v_id, 200)) end
               else data end
        else data end,
      about = about || support_about(p_about),
      last_seen = now()
    where id = v.id returning * into v;
  perform support_match(v.id);
  return v;
end; $$;
revoke execute on function public.support_enter(text, text, jsonb, jsonb, boolean) from public, anon, authenticated;

-- The conversations of whoever has the key. Someone new isn't noted down
-- until they write, unless the website signed for them.
create function public.support_hello(p_site text, p_key text, p_who jsonb default null, p_about jsonb default null)
returns jsonb language plpgsql security definer
set search_path = public as $$
declare v support_visitors%rowtype; v_sent text;
begin
  v := support_enter(p_site, p_key, p_who, p_about, false);
  if v.id is null then return '{"visitor":null,"conversations":[]}'; end if;
  -- They opened the link in an email: the address is theirs.
  select email into v_sent from support_keys where hash = support_hash(p_key);
  if v_sent is not null and lower(v_sent) = lower(v.email) and not v.email_ok then
    update support_visitors set email_ok = true where id = v.id;
  end if;
  return support_my_list(v);
end; $$;

create function public.support_send(
  p_site text, p_key text, p_conversation uuid, p_id uuid, p_body text, p_files jsonb default '[]',
  p_who jsonb default null, p_about jsonb default null, p_prompt uuid default null
)
returns jsonb language plpgsql security definer
set search_path = public as $$
declare
  v       support_visitors%rowtype;
  s       support_sites%rowtype;
  c       support_conversations%rowtype;
  p       support_prompts%rowtype;
  v_body  text := btrim(coalesce(p_body, ''), E' \n\r\t');
  v_files jsonb;
  v_who   uuid;
  v_new   boolean := false;
begin
  if p_id is null or p_conversation is null then raise exception 'Something is wrong with this chat. Reload the page.' using errcode = 'P0001'; end if;
  if char_length(v_body) > 5000 then raise exception 'That message is too long. Send it in parts.' using errcode = 'P0001'; end if;
  v := support_enter(p_site, p_key, p_who, p_about, true);
  -- One message of theirs at a time: keeps the limits below exact.
  perform 1 from support_visitors where id = v.id for update;
  if v.blocked_at is not null then raise exception 'You can''t send messages here.' using errcode = 'P0001'; end if;
  select * into s from support_sites where id = v.site_id;
  select * into c from support_conversations where id = p_conversation for update;
  if c.id is not null and c.visitor_id <> v.id then raise exception 'That conversation isn''t here.' using errcode = 'P0001'; end if;
  -- Sent twice, after a lost answer.
  if exists (select 1 from support_messages where id = p_id) then
    if exists (select 1 from support_messages where id = p_id and conversation_id = c.id) then return support_my_list(v); end if;
    raise exception 'That didn''t work. Try again.' using errcode = 'P0001';
  end if;
  v_files := support_files(p_files, v.org_id || '/visitor/' || v.id || '/');
  if v_body = '' and v_files = '[]' then raise exception 'Write something first.' using errcode = 'P0001'; end if;
  if (select count(*) from support_messages m join support_conversations x on x.id = m.conversation_id
        where x.visitor_id = v.id and m.kind = 'visitor' and m.created_at > now() - interval '1 minute') >= 20
     or (select count(*) from support_messages m join support_conversations x on x.id = m.conversation_id
        where x.visitor_id = v.id and m.kind = 'visitor' and m.created_at > now() - interval '1 day') >= 500 then
    raise exception 'That''s a lot of messages at once. Wait a minute and go on.' using errcode = 'P0001';
  end if;

  if c.id is null then
    if (select count(*) from support_conversations where visitor_id = v.id and created_at > now() - interval '1 day') >= 20 then
      raise exception 'Go on in one of the conversations you have.' using errcode = 'P0001';
    end if;
    v_new := true;
    insert into support_conversations (id, org_id, site_id, visitor_id) values (p_conversation, v.org_id, v.site_id, v.id) returning * into c;
    select * into p from support_prompts where id = p_prompt and site_id = s.id;
    if p.id is not null then
      perform support_add(c.id, gen_random_uuid(), 'auto', p.sender_id, p.body);
      update support_prompts set answers = answers + 1 where id = p.id;
    end if;
    if s.assign = 'turns' then
      -- Whoever has the fewest open ones, and then whoever got one longest ago.
      select u into v_who from support_team(s.id) u
        where not exists (select 1 from support_away a where a.org_id = s.org_id and a.user_id = u)
        order by (select count(*) from support_conversations x where x.org_id = s.org_id and x.assignee_id = u and x.status = 'open'),
                 (select max(x.created_at) from support_conversations x where x.org_id = s.org_id and x.assignee_id = u) nulls first, u limit 1;
    end if;
  elsif c.status = 'closed' then
    perform support_event(c.id, 'reopened');
  end if;

  perform support_add(c.id, p_id, 'visitor', null, v_body, '{}', v_files);
  update support_conversations set status = 'open', snoozed_until = null, closed_at = null, closed_by = null,
      assignee_id = coalesce(assignee_id, v_who), last_message_at = clock_timestamp(), last_from = 'visitor', last_text = support_snippet(v_body, v_files),
      waiting_since = coalesce(waiting_since, clock_timestamp()), visitor_read = last_seq
    where id = c.id returning * into c;
  delete from support_uploads where path in (select f->>'path' from jsonb_array_elements(v_files) f);
  if v_new then perform support_match(v.id); end if;
  perform support_notify(c, case when c.assignee_id is not null then array[c.assignee_id] else array(select support_team(s.id)) end,
    'support', null, left(support_called(v), 100) || E'\n' || c.last_text);
  perform support_tell(c, true);
  return support_my_list(v);
end; $$;

create function public.support_read_mine(p_key text, p_conversation uuid, p_after bigint default 0)
returns jsonb language plpgsql security definer
set search_path = public as $$
declare v support_visitors%rowtype; c support_conversations%rowtype;
begin
  v := support_visitor_of(p_key);
  select * into c from support_conversations where id = p_conversation and visitor_id = v.id;
  if c.id is null then return null; end if;
  if v.last_seen < now() - interval '1 minute' then update support_visitors set last_seen = now() where id = v.id; end if;
  return jsonb_build_object(
    'status', case when c.status = 'closed' then 'closed' else 'open' end, 'rating', c.rating,
    -- How far the team has read.
    'seen', coalesce((select max(last_read) from support_reads where conversation_id = c.id), 0),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'seq', m.seq, 'kind', m.kind, 'body', m.body, 'files', m.files,
          'created_at', m.created_at, 'author', case when m.kind <> 'visitor' then support_face(m.author_id) end) order by m.seq), '[]')
      from (select * from support_messages where conversation_id = c.id and kind in ('visitor','team','auto') and seq > p_after
            order by seq desc limit 300) m));
end; $$;

create function public.support_seen(p_key text, p_conversation uuid, p_seq bigint)
returns void language plpgsql security definer
set search_path = public as $$
declare v support_visitors%rowtype; c support_conversations%rowtype;
begin
  v := support_visitor_of(p_key);
  update support_conversations set visitor_read = least(p_seq, last_seq) where id = p_conversation and visitor_id = v.id and visitor_read < p_seq
    returning * into c;
  if c.id is not null then perform support_tell(c, false); end if;
end; $$;

-- What the visitor says about themselves.
create function public.support_i_am(p_site text, p_key text, p_name text default null, p_email text default null)
returns jsonb language plpgsql security definer
set search_path = public as $$
declare v support_visitors%rowtype; v_email text := support_email_of(p_email);
begin
  if nullif(btrim(p_email), '') is not null and v_email is null then
    raise exception 'That doesn''t look like an email address.' using errcode = 'P0001';
  end if;
  v := support_visitor_of(p_key);
  if v.id is null then raise exception 'Write to us first.' using errcode = 'P0001'; end if;
  if v.external_id is null then
    update support_visitors set name = coalesce(nullif(left(btrim(p_name), 120), ''), name), email = coalesce(v_email, email),
        email_ok = email_ok and (v_email is null or lower(v_email) = lower(email)),
        -- Another address may be another person.
        contact_id = case when v_email is null or lower(v_email) = lower(email) then contact_id end
      where id = v.id returning * into v;
    perform support_match(v.id);
    perform support_announce('support-org:' || v.org_id, 'change', '{}', true);
  end if;
  return support_my_list(v);
end; $$;

create function public.support_rate(p_key text, p_conversation uuid, p_rating integer, p_text text default null)
returns void language plpgsql security definer
set search_path = public as $$
declare v support_visitors%rowtype; c support_conversations%rowtype;
begin
  v := support_visitor_of(p_key);
  select * into c from support_conversations where id = p_conversation and visitor_id = v.id for update;
  if c.id is null or c.first_reply_at is null or p_rating not between 1 and 5 then
    raise exception 'This conversation can''t be rated.' using errcode = 'P0001';
  end if;
  update support_conversations set rating = p_rating, rating_text = coalesce(nullif(left(btrim(p_text), 1000), ''), rating_text) where id = c.id returning * into c;
  perform support_tell(c, false);
end; $$;

-- A place to put one file, open for an hour.
create function public.support_upload(p_site text, p_key text, p_name text, p_who jsonb default null, p_about jsonb default null)
returns text language plpgsql security definer
set search_path = public as $$
declare v support_visitors%rowtype; v_path text;
begin
  v := support_enter(p_site, p_key, p_who, p_about, true);
  perform 1 from support_visitors where id = v.id for update;
  if v.blocked_at is not null then raise exception 'You can''t send messages here.' using errcode = 'P0001'; end if;
  if (select count(*) from storage.objects where bucket_id = 'support-files' and name like v.org_id || '/visitor/' || v.id || '/%'
        and created_at > now() - interval '1 day') >= 50
     or (select count(*) from support_uploads where visitor_id = v.id and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'That''s a lot of files. Try again later.' using errcode = 'P0001';
  end if;
  v_path := v.org_id || '/visitor/' || v.id || '/' || gen_random_uuid() || '/'
    || coalesce(nullif(right(regexp_replace(p_name, '[^A-Za-z0-9._-]+', '_', 'g'), 80), ''), 'file');
  insert into support_uploads (path, visitor_id) values (v_path, v.id);
  return v_path;
end; $$;

-- Whether this file is in one of their conversations. The app's server asks
-- before it hands out an address for it.
create function public.support_file_ok(p_key text, p_path text)
returns boolean language sql security definer stable
set search_path = public as $$
  select exists (select 1 from support_visitor_of(p_key) v join support_conversations c on c.visitor_id = v.id
    join support_messages m on m.conversation_id = c.id
    where m.kind in ('visitor','team') and m.files @> jsonb_build_array(jsonb_build_object('path', p_path)));
$$;

create function public.support_article(p_site text, p_id uuid)
returns jsonb language plpgsql security definer
set search_path = public as $$
declare a support_articles%rowtype;
begin
  update support_articles x set views = views + 1 from support_sites s
    where s.key = p_site and s.enabled and x.id = p_id and x.published and x.org_id = s.org_id and (x.site_id is null or x.site_id = s.id)
    returning x.* into a;
  if a.id is null then return null; end if;
  return jsonb_build_object('id', a.id, 'title', a.title, 'summary', a.summary, 'topic', a.topic, 'body', a.body, 'updated_at', a.updated_at);
end; $$;

create function public.support_find(p_site text, p_query text)
returns jsonb language plpgsql security definer stable
set search_path = public as $$
declare v_words text[]; q tsquery;
begin
  select array_agg(w) into v_words from (select w from regexp_split_to_table(lower(left(p_query, 300)), '[^[:alnum:]]+') w where char_length(w) > 1 limit 20) t;
  if v_words is null then return '[]'; end if;
  -- Any of the words, best match first: people write questions, not keywords.
  q := to_tsquery('simple', array_to_string(array(select w || ':*' from unnest(v_words) w), ' | '));
  return (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'summary', summary, 'topic', topic) order by hits desc, rank desc), '[]') from (
    select a.id, a.title, a.summary, a.topic, ts_rank(a.search, q) as rank,
      (select count(*) from unnest(v_words) w where char_length(w) > 3 and a.search @@ to_tsquery('simple', w || ':*')) as hits
    from support_articles a join support_sites s on s.key = p_site and s.enabled and s.org_id = a.org_id and (a.site_id is null or a.site_id = s.id)
    where a.published and a.search @@ q order by hits desc, rank desc limit 8) t where hits > 0 or cardinality(v_words) = 1);
end; $$;

create function public.support_article_helped(p_site text, p_id uuid, p_helped boolean)
returns void language sql security definer
set search_path = public as $$
  update support_articles a set helped = helped + (p_helped)::int, not_helped = not_helped + (not p_helped)::int from support_sites s
    where s.key = p_site and s.enabled and a.id = p_id and a.published and a.org_id = s.org_id and (a.site_id is null or a.site_id = s.id);
$$;

-- ------------------------------------------------------------
-- 7. What the team does
-- ------------------------------------------------------------
create function public.reply_support(p_conversation uuid, p_id uuid, p_body text, p_note boolean default false,
  p_mentions uuid[] default '{}', p_files jsonb default '[]', p_then text default null)
returns bigint language plpgsql security definer
set search_path = public as $$
declare
  c        support_conversations%rowtype;
  v_body   text := btrim(coalesce(p_body, ''), E' \n\r\t');
  v_files  jsonb;
  v_people uuid[] := '{}';
  v_seq    bigint;
begin
  c := need_support(p_conversation);
  select seq into v_seq from support_messages where id = p_id and conversation_id = c.id and author_id = auth.uid();
  if v_seq is not null then return v_seq; end if;
  v_files := support_files(p_files, c.org_id || '/team/' || auth.uid() || '/');
  if v_body = '' and v_files = '[]' then raise exception 'Write something first.' using errcode = 'P0001'; end if;
  if char_length(v_body) > 12000 then raise exception 'That message is too long. Send it in parts.' using errcode = 'P0001'; end if;
  if p_note then
    select coalesce(array_agg(m.user_id), '{}') into v_people from organization_members m
      where m.org_id = c.org_id and m.role <> 'guest' and m.user_id = any(p_mentions[1:50]) and m.user_id <> auth.uid();
  end if;
  v_seq := support_add(c.id, p_id, case when p_note then 'note' else 'team' end, auth.uid(), v_body, v_people, v_files);
  if not p_note then
    update support_conversations set last_message_at = clock_timestamp(), last_from = 'team', last_text = support_snippet(v_body, v_files),
        waiting_since = null, first_reply_at = coalesce(first_reply_at, clock_timestamp()), first_reply_by = coalesce(first_reply_by, auth.uid()),
        assignee_id = coalesce(assignee_id, auth.uid()), status = 'open', snoozed_until = null, closed_at = null, closed_by = null,
        email_tries = 0
      where id = c.id;
  end if;
  insert into support_reads values (c.id, auth.uid(), v_seq)
    on conflict (conversation_id, user_id) do update set last_read = excluded.last_read;
  if cardinality(v_people) > 0 then
    perform support_notify(c, v_people, 'mention', auth.uid(), left(chat_plain(v_body), 140));
  end if;
  if p_then = 'close' then perform set_support_status(c.id, 'closed'); end if;
  select * into c from support_conversations where id = c.id;
  perform support_tell(c, not p_note);
  return v_seq;
end; $$;

create function public.set_support_status(p_conversation uuid, p_status text, p_until timestamptz default null)
returns void language plpgsql security definer
set search_path = public as $$
declare c support_conversations%rowtype;
begin
  c := need_support(p_conversation);
  if p_status = 'snoozed' and (p_until is null or p_until <= now() or p_until > now() + interval '1 year') then
    raise exception 'Choose a time that is still to come.' using errcode = 'P0001';
  end if;
  if c.status = p_status and p_status <> 'snoozed' then return; end if;
  update support_conversations set status = p_status, snoozed_until = case when p_status = 'snoozed' then p_until end,
      closed_at = case when p_status = 'closed' then now() end, closed_by = case when p_status = 'closed' then auth.uid() end,
      waiting_since = case when p_status = 'closed' then null else waiting_since end
    where id = c.id returning * into c;
  perform support_event(c.id, case p_status when 'closed' then 'closed' when 'snoozed' then 'snoozed' else 'reopened' end);
  perform support_tell(c, true);
end; $$;

create function public.assign_support(p_conversation uuid, p_user uuid)
returns void language plpgsql security definer
set search_path = public as $$
declare c support_conversations%rowtype;
begin
  c := need_support(p_conversation);
  if c.assignee_id is not distinct from p_user then return; end if;
  if p_user is not null and not exists (select 1 from organization_members m where m.org_id = c.org_id and m.user_id = p_user and m.role <> 'guest') then
    raise exception 'They can''t answer conversations here.' using errcode = 'P0001';
  end if;
  update support_conversations set assignee_id = p_user where id = c.id returning * into c;
  perform support_event(c.id, case when p_user is null then 'unassigned' when p_user = auth.uid() then 'took' else 'assigned <@' || p_user || '>' end);
  if p_user is not null then perform support_notify(c, array[p_user], 'assigned', auth.uid(), 'gave you the conversation with'); end if;
  perform support_tell(c, false);
end; $$;

create function public.tag_support(p_conversation uuid, p_tags text[])
returns void language plpgsql security definer
set search_path = public as $$
declare c support_conversations%rowtype;
begin
  c := need_support(p_conversation);
  update support_conversations set tags = array(select distinct left(lower(btrim(t)), 40) from unnest(p_tags) t where btrim(t) <> '' order by 1 limit 20)
    where id = c.id returning * into c;
  perform support_tell(c, false);
end; $$;

create function public.read_support(p_conversation uuid, p_seq bigint, p_back boolean default false)
returns void language plpgsql security definer
set search_path = public as $$
declare c support_conversations%rowtype;
begin
  select * into c from support_conversations where id = p_conversation;
  if c.id is null or not can_support(c.org_id) then raise exception 'You don''t have access to do that.' using errcode = '42501'; end if;
  insert into support_reads as r values (c.id, auth.uid(), least(p_seq, c.last_seq))
    on conflict (conversation_id, user_id) do update set last_read = excluded.last_read where p_back or r.last_read < excluded.last_read;
  if found then
    if not p_back then
      update notifications set read = true where recipient_id = auth.uid() and support_conversation_id = c.id and not read;
    end if;
    perform support_tell(c, true);
  end if;
end; $$;

create function public.block_support_visitor(p_visitor uuid, p_block boolean)
returns void language plpgsql security definer
set search_path = public as $$
declare v_org uuid;
begin
  select org_id into v_org from support_visitors where id = p_visitor;
  if not coalesce(can_support(v_org), false) then raise exception 'You don''t have access to do that.' using errcode = '42501'; end if;
  update support_visitors set blocked_at = case when p_block then now() end where id = p_visitor;
  perform support_announce('support-org:' || v_org, 'change', '{}', true);
end; $$;

-- To a contact that's there, or null to find or make one.
create function public.link_support_visitor(p_visitor uuid, p_contact uuid default null, p_unlink boolean default false)
returns uuid language plpgsql security definer
set search_path = public as $$
declare v support_visitors%rowtype;
begin
  select * into v from support_visitors where id = p_visitor for update;
  if v.id is null or not can_support(v.org_id) then raise exception 'You don''t have access to do that.' using errcode = '42501'; end if;
  if p_unlink then update support_visitors set contact_id = null where id = v.id; return null; end if;
  if p_contact is not null then
    if not exists (select 1 from crm_contacts where id = p_contact and org_id = v.org_id) then
      raise exception 'That contact isn''t there anymore.' using errcode = 'P0001';
    end if;
    update support_visitors set contact_id = p_contact where id = v.id;
    return p_contact;
  end if;
  v.contact_id := support_to_crm(v);
  if v.contact_id is null then raise exception 'There is no name or email address to go by yet.' using errcode = 'P0001'; end if;
  return v.contact_id;
end; $$;

-- Someone in the team who learned a name or address, on the phone for instance.
create function public.name_support_visitor(p_visitor uuid, p_name text, p_email text)
returns void language plpgsql security definer
set search_path = public as $$
declare v support_visitors%rowtype; v_email text := support_email_of(p_email);
begin
  select * into v from support_visitors where id = p_visitor for update;
  if v.id is null or not can_support(v.org_id) then raise exception 'You don''t have access to do that.' using errcode = '42501'; end if;
  if v.external_id is not null then raise exception 'The website says who this is. Change it there.' using errcode = 'P0001'; end if;
  if nullif(btrim(p_email), '') is not null and v_email is null then
    raise exception 'That doesn''t look like an email address.' using errcode = 'P0001';
  end if;
  update support_visitors set name = nullif(left(btrim(p_name), 120), ''), email = v_email,
      email_ok = email_ok and lower(v_email) is not distinct from lower(email) where id = v.id;
  perform support_match(v.id);
  perform support_announce('support-org:' || v.org_id, 'change', '{}', true);
end; $$;

-- Everything about a visitor, or one conversation, for good. Returns the files
-- to remove from storage.
create function public.delete_support(p_conversation uuid, p_whole_visitor boolean default false)
returns text[] language plpgsql security definer
set search_path = public as $$
declare c support_conversations%rowtype; v_paths text[];
begin
  c := need_support(p_conversation);
  if not can_run_support(c.org_id) then raise exception 'Only owners and admins can delete conversations.' using errcode = '42501'; end if;
  select coalesce(array_agg(f->>'path'), '{}') into v_paths from support_messages m, jsonb_array_elements(m.files) f
    where m.conversation_id = c.id or (p_whole_visitor and m.conversation_id in (select id from support_conversations where visitor_id = c.visitor_id));
  if p_whole_visitor then
    perform support_announce('support-live:' || (select live from support_visitors where id = c.visitor_id), 'change', '{}', false);
    delete from support_visitors where id = c.visitor_id;
  else
    delete from support_conversations where id = c.id;
    perform support_tell(c, true);
  end if;
  perform support_announce('support-org:' || c.org_id, 'change', '{}', true);
  return v_paths;
end; $$;

-- The list. p_view: mine, unassigned, open, snoozed, closed, all.
create function public.support_inbox(p_org uuid, p_view text, p_query text default null, p_site uuid default null,
  p_tag text default null, p_before timestamptz default null)
returns table (
  id uuid, site_id uuid, visitor_id uuid, status text, snoozed_until timestamptz, assignee_id uuid, tags text[], last_seq bigint,
  last_message_at timestamptz, last_text text, last_from text, waiting_since timestamptz, rating smallint, created_at timestamptz,
  name text, email text, last_seen timestamptz, country text, unread boolean
) language plpgsql security definer stable
set search_path = public as $$
declare v_words text[]; q tsquery;
begin
  if not can_support(p_org) then return; end if;
  select array_agg(w) into v_words from regexp_split_to_table(lower(p_query), '[^[:alnum:]]+') w where w <> '';
  if v_words is not null then q := to_tsquery('simple', array_to_string(v_words[1:12], ' & ') || ':*'); end if;
  return query
    select c.id, c.site_id, c.visitor_id, c.status, c.snoozed_until, c.assignee_id, c.tags, c.last_seq, c.last_message_at, c.last_text,
      c.last_from, c.waiting_since, c.rating, c.created_at, v.name, v.email, v.last_seen, v.about->>'country',
      -- Notes and events don't make something new; what they wrote does.
      exists (select 1 from support_messages m where m.conversation_id = c.id and m.kind = 'visitor'
              and m.seq > coalesce((select r.last_read from support_reads r where r.conversation_id = c.id and r.user_id = auth.uid()), 0))
    from support_conversations c join support_visitors v on v.id = c.visitor_id
    where c.org_id = p_org
      and case p_view when 'mine' then c.status = 'open' and c.assignee_id = auth.uid()
                      when 'unassigned' then c.status = 'open' and c.assignee_id is null
                      when 'all' then true else c.status = p_view end
      and (p_site is null or c.site_id = p_site)
      and (p_tag is null or p_tag = any(c.tags))
      and (p_before is null or c.last_message_at < p_before)
      and (nullif(btrim(p_query), '') is null
           or strpos(lower(coalesce(v.name, '') || ' ' || coalesce(v.email, '')), lower(btrim(p_query))) > 0
           or (q is not null and exists (select 1 from support_messages m where m.conversation_id = c.id and m.kind <> 'event' and to_tsvector('simple', m.body) @@ q)))
    order by c.last_message_at desc limit 50;
end; $$;

create function public.support_counts(p_org uuid)
returns table (mine integer, unassigned integer, open integer, snoozed integer, waiting integer) language sql security definer stable
set search_path = public as $$
  select (count(*) filter (where c.status = 'open' and c.assignee_id = auth.uid()))::int,
         (count(*) filter (where c.status = 'open' and c.assignee_id is null))::int,
         (count(*) filter (where c.status = 'open'))::int,
         (count(*) filter (where c.status = 'snoozed'))::int,
         -- For the menu: theirs, or nobody's, and the visitor waits.
         (count(*) filter (where c.status = 'open' and c.waiting_since is not null and (c.assignee_id = auth.uid() or c.assignee_id is null)))::int
  from support_conversations c where c.org_id = p_org and c.status <> 'closed' and can_support(p_org);
$$;

create function public.support_report(p_org uuid, p_from date, p_to date, p_zone text default 'UTC', p_site uuid default null)
returns jsonb language plpgsql security definer stable
set search_path = public as $$
declare v_from timestamptz; v_to timestamptz;
begin
  if not can_support(p_org) then raise exception 'You don''t have access to do that.' using errcode = '42501'; end if;
  if p_to < p_from or p_to - p_from > 400 then raise exception 'Choose up to a year.' using errcode = 'P0001'; end if;
  v_from := p_from::timestamp at time zone p_zone;
  v_to := (p_to + 1)::timestamp at time zone p_zone;
  return (with x as (
      select c.*, extract(epoch from c.first_reply_at - c.created_at) as wait from support_conversations c
        where c.org_id = p_org and c.created_at >= v_from and c.created_at < v_to and (p_site is null or c.site_id = p_site))
    select jsonb_build_object(
      'started', (select count(*) from x), 'answered', (select count(*) from x where first_reply_at is not null),
      'closed', (select count(*) from x where status = 'closed'),
      'first_reply', (select percentile_cont(0.5) within group (order by wait) from x where wait is not null),
      'rating', (select round(avg(rating), 2) from x where rating is not null), 'rated', (select count(*) from x where rating is not null),
      'days', (select jsonb_agg(jsonb_build_object('day', d::date, 'started', (select count(*) from x where (x.created_at at time zone p_zone)::date = d::date)) order by d)
               from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d),
      'people', (select coalesce(jsonb_agg(to_jsonb(t) order by t.replies desc), '[]') from (
          select m.author_id as id, count(*)::int as replies, count(distinct m.conversation_id)::int as conversations,
            (select percentile_cont(0.5) within group (order by x.wait) from x where x.first_reply_by = m.author_id) as first_reply,
            (select round(avg(x.rating), 2) from x where x.assignee_id = m.author_id and x.rating is not null) as rating
          from support_messages m join support_conversations c on c.id = m.conversation_id
          where m.org_id = p_org and m.kind = 'team' and m.created_at >= v_from and m.created_at < v_to and m.author_id is not null
            and (p_site is null or c.site_id = p_site) group by m.author_id) t),
      'comments', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'rating', t.rating, 'text', t.rating_text) order by t.last_message_at desc), '[]')
          from (select * from x where rating_text is not null order by last_message_at desc limit 20) t)));
end; $$;

-- ------------------------------------------------------------
-- 8. Emails: to visitors about answers they didn't see, and to the team about
-- visitors nobody answered.
-- ------------------------------------------------------------
create function public.support_mail_due()
returns setof uuid language sql stable security definer
set search_path = public as $$
  select c.id from support_conversations c join support_visitors v on v.id = c.visitor_id
  where v.email is not null and v.blocked_at is null and c.last_from = 'team' and c.last_seq > greatest(c.visitor_read, c.emailed_seq)
    and c.email_tries < 5 and (c.email_taken_at is null or c.email_taken_at < now() - interval '5 minutes')
    and c.last_message_at between now() - interval '2 days' and now() - interval '2 minutes'
    and exists (select 1 from support_messages m where m.conversation_id = c.id and m.kind = 'team' and m.seq > greatest(c.visitor_read, c.emailed_seq));
$$;
create function public.support_waiting_due()
returns setof uuid language sql stable security definer
set search_path = public as $$
  select c.id from support_conversations c join support_visitors v on v.id = c.visitor_id
  where c.status = 'open' and v.blocked_at is null and c.waiting_since between now() - interval '1 day' and now() - interval '5 minutes'
    and (c.team_emailed_at is null or c.team_emailed_at < c.waiting_since);
$$;
revoke execute on function public.support_mail_due(), public.support_waiting_due() from public, anon, authenticated;

create function public.take_support_emails()
returns jsonb language plpgsql security definer
set search_path = public as $$
declare v_out jsonb := '[]'; v_key text; r record;
begin
  perform need_worker();
  for r in
    select c.*, v.email as to_email, s.name as site, s.key as site_key from support_conversations c
      join support_visitors v on v.id = c.visitor_id join support_sites s on s.id = c.site_id
      where c.id in (select support_mail_due()) limit 100 for update of c skip locked
  loop
    -- A key of its own, for the link in the email.
    v_key := support_new_secret();
    insert into support_keys (hash, visitor_id, email, expires_at) values (support_hash(v_key), r.visitor_id, r.to_email, now() + interval '30 days');
    update support_conversations set email_taken_at = now(), email_tries = email_tries + 1 where id = r.id;
    v_out := v_out || jsonb_build_object('for', 'visitor', 'id', r.id, 'upto', r.last_seq, 'to', r.to_email, 'site', r.site, 'site_key', r.site_key, 'key', v_key,
      -- Only what the team wrote: anyone can type someone else's address.
      'messages', (select jsonb_agg(jsonb_build_object('author', support_face(m.author_id)->>'name', 'body', support_snippet_long(m.body, m.files)) order by m.seq)
        from support_messages m where m.conversation_id = r.id and m.kind = 'team' and m.seq > greatest(r.visitor_read, r.emailed_seq)));
  end loop;
  for r in
    select c.*, support_called(v) as who, s.name as site, o.slug, o.name as workspace from support_conversations c
      join support_visitors v on v.id = c.visitor_id join support_sites s on s.id = c.site_id join organizations o on o.id = c.org_id
      where c.id in (select support_waiting_due()) limit 100 for update of c skip locked
  loop
    update support_conversations set team_emailed_at = now() where id = r.id;
    v_out := v_out || jsonb_build_object('for', 'team', 'id', r.id, 'site', r.site, 'slug', r.slug, 'workspace', r.workspace, 'who', left(r.who, 100), 'text', r.last_text,
      'app_url', (select app_url from app_config),
      'people', (select coalesce(jsonb_agg(jsonb_build_object('email', u.email, 'email_off', p.email_off, 'email_when', p.email_when, 'work_days', p.work_days,
            'work_start', p.work_start, 'work_end', p.work_end, 'timezone', p.timezone)), '[]')
        from (select r.assignee_id as id where r.assignee_id is not null union select t from support_team(r.site_id) t where r.assignee_id is null) w
        join profiles p on p.id = w.id and p.email_notifications and not ('messages' = any(p.email_off)) join auth.users u on u.id = p.id));
  end loop;
  return v_out;
end; $$;

create function public.support_snippet_long(p_body text, p_files jsonb)
returns text language sql immutable
set search_path = public as $$
  select btrim(left(p_body, 4000) || coalesce(E'\n' || (select string_agg('[' || (f->>'name') || ']', ' ') from jsonb_array_elements(p_files) f), ''), E' \n');
$$;
revoke execute on function public.support_snippet_long(text, jsonb) from public, anon, authenticated;

-- p_sent: [{"id","upto"}] of visitors. p_failed: conversations whose email to the team didn't go out.
create function public.done_support_emails(p_sent jsonb, p_failed uuid[] default '{}')
returns void language plpgsql security definer
set search_path = public as $$
begin
  perform need_worker();
  update support_conversations c set emailed_seq = greatest(emailed_seq, (x->>'upto')::bigint), email_taken_at = null, email_tries = 0
    from jsonb_array_elements(p_sent) x where c.id = (x->>'id')::uuid;
  update support_conversations set team_emailed_at = null where id = any(p_failed);
end; $$;

create function public.support_tick()
returns void language plpgsql security definer
set search_path = public as $$
declare c support_conversations%rowtype; v_url text := (select app_url from app_config);
begin
  for c in update support_conversations set status = 'open', snoozed_until = null, last_message_at = now()
             where status = 'snoozed' and snoozed_until <= now() returning * loop
    perform support_event(c.id, 'woke');
    if c.assignee_id is not null then
      perform support_notify(c, array[c.assignee_id], 'support', null, (select left(support_called(v), 100) from support_visitors v where v.id = c.visitor_id)
        || E'\nBack from snooze: ' || c.last_text);
    end if;
    perform support_tell(c, false);
  end loop;
  delete from support_keys where expires_at < now();
  delete from support_uploads where created_at < now() - interval '1 day';
  if v_url like 'https://%' and to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is not null
     and (exists (select support_mail_due()) or exists (select support_waiting_due())) then
    begin execute 'select net.http_post($1)' using v_url || '/api/notify';
    exception when others then raise warning 'support_tick: %', sqlerrm; end;
  end if;
end; $$;
revoke execute on function public.support_tick() from public, anon, authenticated;
select cron.schedule('support', '* * * * *', $$select public.support_tick()$$);

-- ------------------------------------------------------------
-- 9. Notifications: a visitor's message counts as a message (0045).
-- ------------------------------------------------------------
create or replace function public.push_notification()
returns trigger language plpgsql security definer
set search_path = public as $$
begin
  if new.chat_message_id is null and wants_push(new.recipient_id,
       case new.type when 'assigned' then 'assigned' when 'mention' then 'mentions' when 'support' then 'messages' else 'updates' end) then
    insert into push_outbox (user_id, org_id, notification_id, why) values (new.recipient_id, new.org_id, new.id, new.type);
  end if;
  return null;
end; $$;

-- The app's server asks this for the notifications it took out of the outbox.
create function public.support_of_pushes(p_ids bigint[])
returns table (id bigint, conversation_id uuid, name text) language plpgsql security definer stable
set search_path = public as $$
begin
  perform need_worker();
  return query select o.id, c.id, support_called(v) from push_outbox o join notifications n on n.id = o.notification_id
    join support_conversations c on c.id = n.support_conversation_id join support_visitors v on v.id = c.visitor_id where o.id = any(p_ids);
end; $$;

-- ------------------------------------------------------------
-- 10. Files: support-files/{org}/visitor/{visitor}/{id}/{name} and
-- support-files/{org}/team/{person}/{id}/{name}, up to 10 MB. Pictures in help
-- articles are for everyone to see: support-public/{org}/{id}.
-- ------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('support-files', 'support-files', false, 10485760, array['image/png','image/jpeg','image/gif','image/webp','image/heic','application/pdf',
     'text/plain','text/csv','application/zip','video/mp4','video/quicktime','video/webm','audio/mpeg','audio/mp4','audio/webm',
     'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
     'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']),
  ('support-public', 'support-public', true, 10485760, array['image/png','image/jpeg','image/gif','image/webp'])
  on conflict (id) do nothing;

create function public.support_upload_ok(p_name text)
returns boolean language sql stable security definer
set search_path = public as $$
  select exists (select 1 from support_uploads where path = p_name and created_at > now() - interval '1 hour');
$$;
create function public.support_file_role(p_name text)
returns integer language plpgsql stable security definer
set search_path = public as $$
declare v_org uuid := split_part(p_name, '/', 1)::uuid;
begin
  return case when can_run_support(v_org) then 2 when can_support(v_org) then 1 else 0 end;
exception when invalid_text_representation then return 0;
end; $$;
revoke execute on function public.support_upload_ok(text), public.support_file_role(text) from public;
grant  execute on function public.support_upload_ok(text) to anon;
grant  execute on function public.support_file_role(text) to authenticated;

create policy "support-files visitor write" on storage.objects for insert to anon
  with check (bucket_id = 'support-files' and public.support_upload_ok(name));
-- The app's own server, which hands visitors addresses of their files.
create policy "support-files read" on storage.objects for select to authenticated
  using (bucket_id = 'support-files' and (public.support_file_role(name) >= 1 or auth.jwt()->>'via' = 'worker'));
create policy "support-files write" on storage.objects for insert to authenticated
  with check (bucket_id = 'support-files' and public.support_file_role(name) >= 1
              and split_part(name, '/', 2) = 'team' and split_part(name, '/', 3) = auth.uid()::text);
create policy "support-files delete" on storage.objects for delete to authenticated
  using (bucket_id = 'support-files' and (public.support_file_role(name) = 2
         or (public.support_file_role(name) = 1 and split_part(name, '/', 2) = 'team' and split_part(name, '/', 3) = auth.uid()::text)));
create policy "support-public write" on storage.objects for insert to authenticated
  with check (bucket_id = 'support-public' and public.support_file_role(name) >= 1);

do $$
declare f text;
begin
  -- The website's chat.
  foreach f in array array[
    'support_site(text)', 'support_hello(text, text, jsonb, jsonb)', 'support_send(text, text, uuid, uuid, text, jsonb, jsonb, jsonb, uuid)',
    'support_read_mine(text, uuid, bigint)', 'support_seen(text, uuid, bigint)', 'support_i_am(text, text, text, text)',
    'support_rate(text, uuid, integer, text)', 'support_upload(text, text, text, jsonb, jsonb)', 'support_file_ok(text, text)',
    'support_article(text, uuid)', 'support_find(text, text)', 'support_article_helped(text, uuid, boolean)'] loop
    execute format('revoke execute on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
  -- The team, and the app's server.
  foreach f in array array[
    'renew_support_secret(uuid)', 'reply_support(uuid, uuid, text, boolean, uuid[], jsonb, text)', 'set_support_status(uuid, text, timestamptz)',
    'assign_support(uuid, uuid)', 'tag_support(uuid, text[])', 'read_support(uuid, bigint, boolean)', 'block_support_visitor(uuid, boolean)',
    'link_support_visitor(uuid, uuid, boolean)', 'name_support_visitor(uuid, text, text)', 'delete_support(uuid, boolean)',
    'support_inbox(uuid, text, text, uuid, text, timestamptz)', 'support_counts(uuid)', 'support_report(uuid, date, date, text, uuid)',
    'take_support_emails()', 'done_support_emails(jsonb, uuid[])', 'support_of_pushes(bigint[])'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

commit;
