-- ============================================================
-- Team chat: channels, direct messages, threads, reactions, files, unread
-- counts and search. Requires 0041. Safe to apply before or after deploying
-- the matching app version; until then the Chat page says it isn't set up.
--
-- Who sees what:
--   * a public channel: everyone in the workspace but guests, and its members
--   * a private channel or a direct message: its members only. Owners and
--     admins of the workspace get no exception.
--   * API keys and connected apps (MCP): nothing at all.
-- ============================================================
begin;

create table public.chat_channels (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id) on delete cascade,
  kind            text not null default 'channel' check (kind in ('channel','dm')),
  -- Empty for a direct message, which is called after the people in it.
  name            text not null default '' check (char_length(name) <= 80),
  topic           text not null default '' check (char_length(topic) <= 250),
  is_private      boolean not null default false,
  project_id      uuid references public.projects(id) on delete set null,
  -- The people of a direct message, so the same group always gets the same one.
  dm_key          text,
  created_by      uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  archived_at     timestamptz,
  last_seq        bigint not null default 0,
  last_message_at timestamptz,
  check ((kind = 'dm') = (dm_key is not null)),
  check (kind = 'dm' or name <> ''),
  check (kind = 'channel' or is_private)
);
create unique index chat_channels_name_idx on public.chat_channels(org_id, lower(name)) where kind = 'channel' and archived_at is null;
create unique index chat_channels_dm_idx on public.chat_channels(org_id, dm_key) where kind = 'dm';
create index chat_channels_project_idx on public.chat_channels(project_id) where project_id is not null;

create table public.chat_members (
  channel_id uuid not null references public.chat_channels(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  -- The last message this person has read.
  last_read  bigint not null default 0,
  -- What makes a sound: everything, only direct messages and mentions, nothing.
  notify     text not null default 'mentions' check (notify in ('all','mentions','none')),
  starred    boolean not null default false,
  -- A direct message closed by this person; a new message opens it again.
  hidden     boolean not null default false,
  joined_at  timestamptz not null default now(),
  primary key (channel_id, user_id)
);
create index chat_members_user_idx on public.chat_members(user_id);

create table public.chat_messages (
  id            uuid primary key,
  -- Counts up within the channel, without gaps.
  seq           bigint not null,
  channel_id    uuid not null references public.chat_channels(id) on delete cascade,
  thread_id     uuid references public.chat_messages(id) on delete cascade,
  author_id     uuid references public.profiles(id) on delete set null,
  -- 'system' says that someone joined, renamed the channel and so on.
  kind          text not null default 'text' check (kind in ('text','system')),
  -- People are tagged as <@id>, everyone as <!all>.
  body          text not null default '' check (char_length(body) <= 12000),
  mentions      uuid[] not null default '{}',
  mentions_all  boolean not null default false,
  reply_count   integer not null default 0,
  last_reply_at timestamptz,
  created_at    timestamptz not null default now(),
  edited_at     timestamptz,
  deleted_at    timestamptz,
  unique (channel_id, seq)
);
create index chat_messages_thread_idx on public.chat_messages(thread_id, seq) where thread_id is not null;
create index chat_messages_search_idx on public.chat_messages using gin (to_tsvector('simple', body)) where deleted_at is null;

create table public.chat_reactions (
  message_id uuid not null references public.chat_messages(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  emoji      text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);

create table public.chat_files (
  id         uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.chat_messages(id) on delete cascade,
  channel_id uuid not null references public.chat_channels(id) on delete cascade,
  path       text not null unique,
  name       text not null check (char_length(name) between 1 and 255),
  size       bigint not null check (size >= 0),
  mime       text not null default '' check (char_length(mime) <= 150)
);
create index chat_files_message_idx on public.chat_files(message_id);

-- The threads someone takes part in.
create table public.chat_thread_members (
  thread_id uuid not null references public.chat_messages(id) on delete cascade,
  user_id   uuid not null references public.profiles(id) on delete cascade,
  last_read bigint not null default 0,
  primary key (thread_id, user_id)
);
create index chat_thread_members_user_idx on public.chat_thread_members(user_id);

alter table public.notifications add column chat_message_id uuid references public.chat_messages(id) on delete cascade;
create index notifications_chat_idx on public.notifications(chat_message_id) where chat_message_id is not null;

-- ------------------------------------------------------------
-- What someone may do in a channel: 0 nothing, 1 read and join, 2 write.
-- ------------------------------------------------------------
create function public.chat_role_of(p_channel uuid, p_user uuid)
returns integer language sql security definer stable
set search_path = public as $$
  select case
    when cm.user_id is not null then 2
    when c.kind = 'channel' and not c.is_private and m.role <> 'guest' then 1
    else 0 end
  from chat_channels c
  join organization_members m on m.org_id = c.org_id and m.user_id = p_user
  left join chat_members cm on cm.channel_id = c.id and cm.user_id = p_user
  where c.id = p_channel;
$$;
revoke execute on function public.chat_role_of(uuid, uuid) from public, anon, authenticated;

-- The app's API and MCP server act as a person, with "via" in the token.
create function public.chat_role(p_channel uuid)
returns integer language sql security definer stable
set search_path = public as $$
  select case when auth.jwt()->>'via' is not null then 0 else coalesce(chat_role_of(p_channel, auth.uid()), 0) end;
$$;
revoke execute on function public.chat_role(uuid) from public, anon;
grant  execute on function public.chat_role(uuid) to authenticated;

create function public.chat_message_role(p_message uuid)
returns integer language sql security definer stable
set search_path = public as $$
  select coalesce((select chat_role(channel_id) from chat_messages where id = p_message), 0);
$$;
revoke execute on function public.chat_message_role(uuid) from public, anon;
grant  execute on function public.chat_message_role(uuid) to authenticated;

alter table public.chat_channels       enable row level security;
alter table public.chat_members        enable row level security;
alter table public.chat_messages       enable row level security;
alter table public.chat_reactions      enable row level security;
alter table public.chat_files          enable row level security;
alter table public.chat_thread_members enable row level security;
create policy "chat channels: read" on public.chat_channels for select to authenticated using (chat_role(id) >= 1);
create policy "chat members: read" on public.chat_members for select to authenticated using (chat_role(channel_id) >= 1);
create policy "chat messages: read" on public.chat_messages for select to authenticated using (chat_role(channel_id) >= 1);
create policy "chat reactions: read" on public.chat_reactions for select to authenticated using (chat_message_role(message_id) >= 1);
create policy "chat files: read" on public.chat_files for select to authenticated using (chat_role(channel_id) >= 1);
create policy "chat threads: own" on public.chat_thread_members for select to authenticated
  using (user_id = auth.uid() and chat_message_role(thread_id) >= 1);
-- Everything is changed through the functions below.
revoke all on public.chat_channels, public.chat_members, public.chat_messages, public.chat_reactions,
              public.chat_files, public.chat_thread_members from anon, authenticated;
-- How far others have read, and what they muted or starred, is theirs to know.
grant select (channel_id, user_id, joined_at) on public.chat_members to authenticated;
grant select on public.chat_channels, public.chat_messages, public.chat_reactions,
                public.chat_files, public.chat_thread_members to authenticated;

-- ------------------------------------------------------------
-- Live updates. Only the number of what changed is announced; each browser
-- then reads it under the rules above, so someone just removed learns nothing.
-- Topics: chat:{channel}, chat-user:{person}, chat-org:{workspace}.
-- ------------------------------------------------------------
create function public.chat_announce(p_topic text, p_event text, p_payload jsonb)
returns void language plpgsql security definer
set search_path = public as $$
begin
  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is null then return; end if;
  execute 'select realtime.send($1, $2, $3, true)' using p_payload, p_event, p_topic;
exception when others then
  -- A message is worth more than its announcement; browsers also check now and then.
  raise warning 'chat_announce: %', sqlerrm;
end; $$;
revoke execute on function public.chat_announce(text, text, jsonb) from public, anon, authenticated;

create function public.chat_topic_ok(p_topic text, p_extension text, p_sending boolean)
returns boolean language plpgsql stable security definer
set search_path = public as $$
declare
  v_kind text := split_part(p_topic, ':', 1);
  v_id   uuid;
begin
  if p_topic !~ '^chat(-user|-org)?:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or auth.jwt()->>'via' is not null then
    return false;
  end if;
  v_id := split_part(p_topic, ':', 2)::uuid;
  if v_kind = 'chat' then
    -- Browsers only send who is typing.
    return chat_role(v_id) >= case when p_sending then 2 else 1 end and (not p_sending or p_extension = 'broadcast');
  elsif v_kind = 'chat-user' then
    return v_id = auth.uid() and not p_sending;
  end if;
  -- Who is online.
  return p_extension = 'presence' and is_org_member(v_id);
end; $$;
revoke execute on function public.chat_topic_ok(text, text, boolean) from public, anon;
grant  execute on function public.chat_topic_ok(text, text, boolean) to authenticated;

do $$
begin
  if to_regclass('realtime.messages') is not null then
    execute $p$create policy "chat: listen" on realtime.messages for select to authenticated
      using (public.chat_topic_ok(realtime.topic(), extension, false))$p$;
    execute $p$create policy "chat: send" on realtime.messages for insert to authenticated
      with check (public.chat_topic_ok(realtime.topic(), extension, true))$p$;
  end if;
end $$;

-- ------------------------------------------------------------
-- Helpers
-- ------------------------------------------------------------
create function public.need_chat_role(p_channel uuid, p_role integer)
returns void language plpgsql stable
set search_path = public as $$
begin
  if chat_role(p_channel) < p_role then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
end; $$;
revoke execute on function public.need_chat_role(uuid, integer) from public, anon, authenticated;

-- Tells everyone in a channel that their list of channels changed.
create function public.chat_tell_members(p_channel uuid, p_also uuid[] default '{}')
returns void language plpgsql
set search_path = public as $$
declare v uuid;
begin
  for v in select user_id from chat_members where channel_id = p_channel union select unnest(p_also) loop
    perform chat_announce('chat-user:' || v, 'channels', jsonb_build_object('channel', p_channel));
  end loop;
  perform chat_announce('chat:' || p_channel, 'channel', '{}');
end; $$;
revoke execute on function public.chat_tell_members(uuid, uuid[]) from public, anon, authenticated;

-- Adds a message and returns its number. The lock on the channel keeps the
-- numbers in the order people see.
create function public.chat_add(p_channel uuid, p_id uuid, p_kind text, p_body text, p_thread uuid, p_mentions uuid[], p_all boolean)
returns bigint language plpgsql
set search_path = public as $$
declare v bigint;
begin
  update chat_channels set last_seq = last_seq + 1,
      last_message_at = case when p_kind = 'text' then now() else last_message_at end
    where id = p_channel returning last_seq into v;
  insert into chat_messages (id, seq, channel_id, thread_id, author_id, kind, body, mentions, mentions_all)
    values (p_id, v, p_channel, p_thread, auth.uid(), p_kind, p_body, p_mentions, p_all);
  return v;
end; $$;
revoke execute on function public.chat_add(uuid, uuid, text, text, uuid, uuid[], boolean) from public, anon, authenticated;

create function public.chat_note(p_channel uuid, p_body text)
returns void language plpgsql
set search_path = public as $$
declare v bigint; v_id uuid := gen_random_uuid();
begin
  v := chat_add(p_channel, v_id, 'system', p_body, null, '{}', false);
  perform chat_announce('chat:' || p_channel, 'message', jsonb_build_object('id', v_id, 'seq', v));
end; $$;
revoke execute on function public.chat_note(uuid, text) from public, anon, authenticated;

-- Puts people of the workspace in a channel, with what was said before as read.
create function public.chat_put_in(p_channel uuid, p_users uuid[])
returns uuid[] language sql
set search_path = public as $$
  with added as (
    insert into chat_members (channel_id, user_id, last_read)
      select c.id, m.user_id, c.last_seq
      from chat_channels c join organization_members m on m.org_id = c.org_id
      where c.id = p_channel and m.user_id = any(p_users)
      on conflict do nothing returning user_id)
  select coalesce(array_agg(user_id), '{}') from added;
$$;
revoke execute on function public.chat_put_in(uuid, uuid[]) from public, anon, authenticated;

create function public.chat_names(p_users uuid[])
returns text language sql stable
set search_path = public as $$ select string_agg('<@' || u || '>', ', ') from unnest(p_users) u; $$;
revoke execute on function public.chat_names(uuid[]) from public, anon, authenticated;

-- ------------------------------------------------------------
-- Channels
-- ------------------------------------------------------------
create function public.chat_clean_name(p_name text)
returns text language plpgsql immutable
set search_path = public as $$
declare v text := left(btrim(regexp_replace(lower(btrim(coalesce(p_name, ''))), '[\s#@<>/]+', '-', 'g'), '-'), 80);
begin
  if v = '' then raise exception 'Give the channel a name.' using errcode = 'P0001'; end if;
  return v;
end; $$;
revoke execute on function public.chat_clean_name(text) from public, anon, authenticated;

create function public.create_chat_channel(
  p_org uuid, p_name text, p_topic text default '', p_private boolean default false, p_project uuid default null, p_members uuid[] default '{}'
)
returns uuid language plpgsql security definer
set search_path = public as $$
declare v_id uuid;
begin
  if auth.jwt()->>'via' is not null or not has_org_role(p_org, array['owner','admin','member'])
     or (p_project is not null and not (can_write_project(p_project) and project_in_org(p_project, p_org))) then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
  insert into chat_channels (org_id, name, topic, is_private, project_id, created_by)
    values (p_org, chat_clean_name(p_name), left(btrim(coalesce(p_topic, '')), 250), coalesce(p_private, false), p_project, auth.uid())
    returning id into v_id;
  perform chat_put_in(v_id, array_append(p_members[1:500], auth.uid()));
  perform chat_note(v_id, 'created the channel');
  update chat_members set last_read = 1 where channel_id = v_id;
  perform chat_tell_members(v_id);
  return v_id;
exception when unique_violation then
  raise exception 'There is already a channel with that name.' using errcode = 'P0001';
end; $$;

create function public.open_chat_dm(p_org uuid, p_users uuid[])
returns uuid language plpgsql security definer
set search_path = public as $$
declare
  v_id     uuid;
  v_people uuid[];
begin
  if auth.jwt()->>'via' is not null or not is_org_member(p_org) then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
  select array_agg(distinct u order by u) into v_people from unnest(array_append(p_users, auth.uid())) u where u is not null;
  if cardinality(v_people) > 9 then
    raise exception 'A direct message holds up to 9 people. Make a private channel instead.' using errcode = 'P0001';
  end if;
  if exists (select 1 from unnest(v_people) u where not exists (
               select 1 from organization_members m where m.org_id = p_org and m.user_id = u)) then
    raise exception 'They aren''t in this workspace.' using errcode = 'P0001';
  end if;
  insert into chat_channels (org_id, kind, is_private, dm_key, created_by)
    values (p_org, 'dm', true, array_to_string(v_people, ','), auth.uid())
    on conflict (org_id, dm_key) where kind = 'dm' do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from chat_channels where org_id = p_org and kind = 'dm' and dm_key = array_to_string(v_people, ',');
  end if;
  -- Also puts back whoever left the workspace and returned.
  perform chat_put_in(v_id, v_people);
  update chat_members set hidden = false where channel_id = v_id and user_id = auth.uid();
  return v_id;
end; $$;

create function public.join_chat_channel(p_channel uuid)
returns void language plpgsql security definer
set search_path = public as $$
begin
  perform need_chat_role(p_channel, 1);
  if exists (select 1 from chat_channels where id = p_channel and archived_at is not null) then
    raise exception 'This channel is archived.' using errcode = 'P0001';
  end if;
  if cardinality(chat_put_in(p_channel, array[auth.uid()])) > 0 then
    perform chat_note(p_channel, 'joined');
    update chat_members set last_read = (select last_seq from chat_channels where id = p_channel)
      where channel_id = p_channel and user_id = auth.uid();
    perform chat_tell_members(p_channel);
  end if;
end; $$;

create function public.add_chat_members(p_channel uuid, p_users uuid[])
returns void language plpgsql security definer
set search_path = public as $$
declare v_added uuid[];
begin
  perform need_chat_role(p_channel, 2);
  if (select kind from chat_channels where id = p_channel) = 'dm' then
    raise exception 'Start a new direct message to include more people.' using errcode = 'P0001';
  end if;
  -- Guests write only where they were invited, and don't invite others.
  if not has_org_role((select org_id from chat_channels where id = p_channel), array['owner','admin','member']) then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
  v_added := chat_put_in(p_channel, p_users[1:500]);
  if cardinality(v_added) > 0 then
    perform chat_note(p_channel, 'added ' || chat_names(v_added));
    perform chat_tell_members(p_channel);
  end if;
end; $$;

-- Whether the caller looks after the channel: its maker, or an owner or admin
-- of the workspace who is in it.
create function public.chat_manages(p_channel uuid)
returns boolean language sql stable security definer
set search_path = public as $$
  select coalesce((select chat_role(c.id) = 2 and c.kind = 'channel'
      and (c.created_by = auth.uid() or has_org_role(c.org_id, array['owner','admin']))
    from chat_channels c where c.id = p_channel), false);
$$;
revoke execute on function public.chat_manages(uuid) from public, anon;
grant  execute on function public.chat_manages(uuid) to authenticated;

-- Oneself, or anyone for those who look after the channel.
create function public.remove_chat_member(p_channel uuid, p_user uuid)
returns void language plpgsql security definer
set search_path = public as $$
begin
  perform need_chat_role(p_channel, 2);
  if (select kind from chat_channels where id = p_channel) = 'dm' then
    raise exception 'You can close a direct message, but not leave it.' using errcode = 'P0001';
  end if;
  if p_user <> auth.uid() and not chat_manages(p_channel) then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
  delete from chat_members where channel_id = p_channel and user_id = p_user;
  if not found then return; end if;
  delete from chat_thread_members t using chat_messages m
    where t.thread_id = m.id and m.channel_id = p_channel and t.user_id = p_user;
  perform chat_note(p_channel, case when p_user = auth.uid() then 'left' else 'removed ' || chat_names(array[p_user]) end);
  perform chat_tell_members(p_channel, array[p_user]);
end; $$;

create function public.update_chat_channel(p_channel uuid, p_name text, p_topic text, p_private boolean)
returns void language plpgsql security definer
set search_path = public as $$
declare
  c      chat_channels%rowtype;
  v_name text := chat_clean_name(p_name);
begin
  if not chat_manages(p_channel) then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
  select * into c from chat_channels where id = p_channel for update;
  -- What was said in private stays private.
  if c.is_private and not p_private then
    raise exception 'A private channel can''t be made public.' using errcode = 'P0001';
  end if;
  update chat_channels set name = v_name, topic = left(btrim(coalesce(p_topic, '')), 250), is_private = p_private where id = p_channel;
  if c.name <> v_name then perform chat_note(p_channel, 'renamed the channel to #' || v_name); end if;
  if p_private and not c.is_private then perform chat_note(p_channel, 'made the channel private'); end if;
  perform chat_tell_members(p_channel);
exception when unique_violation then
  raise exception 'There is already a channel with that name.' using errcode = 'P0001';
end; $$;

create function public.archive_chat_channel(p_channel uuid, p_archive boolean)
returns void language plpgsql security definer
set search_path = public as $$
begin
  if not chat_manages(p_channel) then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
  update chat_channels set archived_at = case when p_archive then now() end
    where id = p_channel and (archived_at is null) = p_archive;
  if not found then return; end if;
  perform chat_note(p_channel, case when p_archive then 'archived the channel' else 'restored the channel' end);
  perform chat_tell_members(p_channel);
exception when unique_violation then
  raise exception 'Another channel has that name now. Rename it first.' using errcode = 'P0001';
end; $$;

-- One's own choices for a channel; null leaves one as it is.
create function public.set_chat_prefs(p_channel uuid, p_notify text default null, p_starred boolean default null, p_hidden boolean default null)
returns void language plpgsql security definer
set search_path = public as $$
begin
  perform need_chat_role(p_channel, 2);
  update chat_members m set notify = coalesce(p_notify, notify), starred = coalesce(p_starred, starred),
      hidden = coalesce(p_hidden and (select kind = 'dm' from chat_channels where id = p_channel), hidden)
    where channel_id = p_channel and user_id = auth.uid();
end; $$;

-- ------------------------------------------------------------
-- Messages
-- ------------------------------------------------------------
-- p_id is made by the browser: sending the same message twice, after a lost
-- answer, saves it once.
create function public.send_chat_message(
  p_channel uuid, p_id uuid, p_body text, p_thread uuid default null, p_mentions uuid[] default '{}',
  p_all boolean default false, p_files jsonb default '[]'
)
returns bigint language plpgsql security definer
set search_path = public as $$
declare
  c        chat_channels%rowtype;
  old      chat_messages%rowtype;
  v_seq    bigint;
  v_body   text := btrim(coalesce(p_body, ''), E' \n\r\t');
  v_people uuid[];
  v_files  jsonb := coalesce(p_files, '[]');
  v_kind   text;
  f        jsonb;
  m        record;
begin
  perform need_chat_role(p_channel, 2);
  select * into c from chat_channels where id = p_channel for update;
  select * into old from chat_messages where id = p_id;
  if old.id is not null then
    if old.channel_id = p_channel and old.author_id = auth.uid() then return old.seq; end if;
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
  if c.archived_at is not null then raise exception 'This channel is archived.' using errcode = 'P0001'; end if;
  if v_body = '' and jsonb_array_length(v_files) = 0 then raise exception 'Write something first.' using errcode = 'P0001'; end if;
  if char_length(v_body) > 12000 then raise exception 'That message is too long. Send it as a file or a document.' using errcode = 'P0001'; end if;
  if jsonb_array_length(v_files) > 10 then raise exception 'A message holds up to 10 files.' using errcode = 'P0001'; end if;
  if p_thread is not null and not exists (
      select 1 from chat_messages t where t.id = p_thread and t.channel_id = p_channel and t.thread_id is null and t.kind = 'text') then
    raise exception 'That message can''t be replied to.' using errcode = 'P0001';
  end if;

  -- Only people who can read it are told about it.
  select coalesce(array_agg(distinct u), '{}') into v_people from unnest(p_mentions[1:50]) u
    where u <> auth.uid() and chat_role_of(p_channel, u) >= 1;
  v_seq := chat_add(p_channel, p_id, 'text', v_body, p_thread, v_people, coalesce(p_all, false));

  for f in select * from jsonb_array_elements(v_files) loop
    -- Only what this person put in this channel's folder.
    if not exists (select 1 from storage.objects o where o.bucket_id = 'chat-files' and o.name = f->>'path')
       or (f->>'path') not like c.org_id || '/' || p_channel || '/' || auth.uid() || '/%' then
      raise exception 'A file didn''t arrive. Attach it again.' using errcode = 'P0001';
    end if;
    insert into chat_files (message_id, channel_id, path, name, size, mime)
      values (p_id, p_channel, f->>'path', left(f->>'name', 255), coalesce((f->>'size')::bigint, 0), left(coalesce(f->>'mime', ''), 150));
  end loop;

  if p_thread is not null then
    update chat_messages set reply_count = reply_count + 1, last_reply_at = now() where id = p_thread returning * into old;
    insert into chat_thread_members (thread_id, user_id, last_read)
      select p_thread, u, case when u = auth.uid() then v_seq else 0 end
      from (select old.author_id union select auth.uid() union select unnest(v_people)) x(u)
      where u is not null and chat_role_of(p_channel, u) = 2
      on conflict (thread_id, user_id) do update set last_read = greatest(chat_thread_members.last_read, excluded.last_read);
  end if;
  -- Having written something, one has seen what came before. A reply says
  -- nothing about the rest of the channel.
  if p_thread is null then
    update chat_members set last_read = v_seq where channel_id = p_channel and user_id = auth.uid();
  end if;
  update chat_members set hidden = false where channel_id = p_channel and hidden;

  perform chat_announce('chat:' || p_channel, 'message', jsonb_build_object('id', p_id, 'seq', v_seq, 'thread', p_thread));
  for m in
    select cm.user_id, cm.notify, t.user_id is not null as in_thread
    from chat_members cm left join chat_thread_members t on t.thread_id = p_thread and t.user_id = cm.user_id
    where cm.channel_id = p_channel and cm.user_id <> auth.uid()
  loop
    v_kind := case
      when m.notify = 'none' then null
      when m.user_id = any(v_people) then 'mention'
      when p_all and p_thread is null then 'mention'
      when c.kind = 'dm' then 'dm'
      when p_thread is not null then case when m.in_thread then 'thread' end
      when m.notify = 'all' then 'all' end;
    perform chat_announce('chat-user:' || m.user_id, 'message',
      jsonb_build_object('channel', p_channel, 'id', p_id, 'thread', p_thread, 'why', v_kind));
  end loop;

  -- Being tagged also goes to the bell and the inbox.
  insert into notifications (org_id, recipient_id, actor_id, type, body, chat_message_id)
    select c.org_id, u, auth.uid(), 'mention', left(chat_plain(v_body), 140), p_id from unnest(v_people) u
    where not exists (select 1 from chat_members x where x.channel_id = p_channel and x.user_id = u and x.notify = 'none');
  return v_seq;
end; $$;

-- The text with names instead of ids, for places that show only text.
create function public.chat_plain(p_body text)
returns text language plpgsql stable security definer
set search_path = public as $$
declare v text := replace(p_body, '<!all>', '@everyone'); r record;
begin
  for r in select distinct (regexp_matches(p_body, '<@([0-9a-f-]{36})>', 'g'))[1] as id loop
    v := replace(v, '<@' || r.id || '>', '@' || coalesce(
      (select coalesce(nullif(btrim(full_name), ''), split_part(email, '@', 1)) from profiles where id::text = r.id), 'someone'));
  end loop;
  return v;
end; $$;
revoke execute on function public.chat_plain(text) from public, anon, authenticated;

create function public.edit_chat_message(p_message uuid, p_body text)
returns void language plpgsql security definer
set search_path = public as $$
declare m chat_messages%rowtype; v_body text := btrim(coalesce(p_body, ''), E' \n\r\t');
begin
  select * into m from chat_messages where id = p_message for update;
  if m.id is null or m.author_id is distinct from auth.uid() or m.kind <> 'text' or m.deleted_at is not null or chat_role(m.channel_id) < 2 then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
  if exists (select 1 from chat_channels where id = m.channel_id and archived_at is not null) then
    raise exception 'This channel is archived.' using errcode = 'P0001';
  end if;
  if v_body = '' and not exists (select 1 from chat_files where message_id = p_message) then
    raise exception 'Write something first.' using errcode = 'P0001';
  end if;
  if char_length(v_body) > 12000 then raise exception 'That message is too long. Send it as a file or a document.' using errcode = 'P0001'; end if;
  update chat_messages set body = v_body, edited_at = now() where id = p_message and body <> v_body;
  update notifications set body = left(chat_plain(v_body), 140) where chat_message_id = p_message;
  perform chat_announce('chat:' || m.channel_id, 'change', jsonb_build_object('id', p_message, 'thread', m.thread_id));
end; $$;

-- The text, files and reactions are gone for good; the place stays, so that
-- replies keep their thread. Returns the files to remove from storage.
create function public.delete_chat_message(p_message uuid)
returns text[] language plpgsql security definer
set search_path = public as $$
declare m chat_messages%rowtype; v_paths text[];
begin
  select * into m from chat_messages where id = p_message for update;
  if m.id is null or m.kind <> 'text' or chat_role(m.channel_id) < 2
     or not (m.author_id is not distinct from auth.uid() or chat_manages(m.channel_id)) then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
  if m.deleted_at is not null then return '{}'; end if;
  with gone as (delete from chat_files where message_id = p_message returning path)
    select coalesce(array_agg(path), '{}') into v_paths from gone;
  delete from chat_reactions where message_id = p_message;
  delete from notifications where chat_message_id = p_message;
  update chat_messages set body = '', mentions = '{}', mentions_all = false, deleted_at = now() where id = p_message;
  if m.thread_id is not null then
    update chat_messages set reply_count = greatest(reply_count - 1, 0) where id = m.thread_id;
  end if;
  perform chat_announce('chat:' || m.channel_id, 'change', jsonb_build_object('id', p_message, 'thread', m.thread_id));
  return v_paths;
end; $$;

create function public.react_to_chat_message(p_message uuid, p_emoji text, p_on boolean)
returns void language plpgsql security definer
set search_path = public as $$
declare m chat_messages%rowtype;
begin
  select * into m from chat_messages where id = p_message;
  if m.id is null or m.deleted_at is not null or m.kind <> 'text' or chat_role(m.channel_id) < 2 then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
  if p_on then
    if (select count(distinct emoji) from chat_reactions where message_id = p_message and emoji <> p_emoji) >= 30 then
      raise exception 'That message has enough reactions.' using errcode = 'P0001';
    end if;
    insert into chat_reactions (message_id, user_id, emoji) values (p_message, auth.uid(), p_emoji) on conflict do nothing;
  else
    delete from chat_reactions where message_id = p_message and user_id = auth.uid() and emoji = p_emoji;
  end if;
  perform chat_announce('chat:' || m.channel_id, 'change', jsonb_build_object('id', p_message, 'thread', m.thread_id));
end; $$;

-- Read up to a message. p_back also allows going back: "mark as unread".
create function public.read_chat(p_channel uuid, p_seq bigint, p_thread uuid default null, p_back boolean default false)
returns void language plpgsql security definer
set search_path = public as $$
begin
  perform need_chat_role(p_channel, 1);
  if p_thread is null then
    update chat_members set last_read = least(p_seq, (select last_seq from chat_channels where id = p_channel))
      where channel_id = p_channel and user_id = auth.uid() and (p_back or last_read < p_seq);
  else
    update chat_thread_members t set last_read = p_seq
      where thread_id = p_thread and user_id = auth.uid() and last_read < p_seq
        and exists (select 1 from chat_messages m where m.id = p_thread and m.channel_id = p_channel);
  end if;
  if found then
    if not p_back then
      update notifications n set read = true from chat_messages m
        where n.recipient_id = auth.uid() and not n.read and m.id = n.chat_message_id and m.channel_id = p_channel
          and m.thread_id is not distinct from p_thread and m.seq <= p_seq;
    end if;
    -- This person's other windows.
    perform chat_announce('chat-user:' || auth.uid(), 'read', jsonb_build_object('channel', p_channel));
  end if;
end; $$;

-- ------------------------------------------------------------
-- The left panel: the channels one is in, and what is new in each.
-- ------------------------------------------------------------
create function public.my_chat(p_org uuid)
returns table (
  id uuid, kind text, name text, topic text, is_private boolean, project_id uuid, created_by uuid, archived_at timestamptz,
  last_message_at timestamptz, last_seq bigint, last_read bigint, notify text, starred boolean, hidden boolean,
  people uuid[], unread integer, mentions integer
) language sql security definer stable
set search_path = public as $$
  select c.id, c.kind, c.name, c.topic, c.is_private, c.project_id, c.created_by, c.archived_at,
    c.last_message_at, c.last_seq, cm.last_read, cm.notify, cm.starred, cm.hidden,
    case when c.kind = 'dm' then string_to_array(c.dm_key, ',')::uuid[] end,
    n.unread, n.mentions
  from chat_members cm
  join chat_channels c on c.id = cm.channel_id
  -- Counting stops at 100, shown as 99+.
  cross join lateral (
    select count(*)::int as unread,
           (count(*) filter (where c.kind = 'dm' or x.mentions_all or auth.uid() = any(x.mentions)))::int as mentions
    from (select m.mentions, m.mentions_all from chat_messages m
          where m.channel_id = c.id and m.seq > cm.last_read and m.thread_id is null and m.kind = 'text'
            and m.deleted_at is null and m.author_id is distinct from auth.uid()
          limit 100) x
  ) n
  where cm.user_id = auth.uid() and c.org_id = p_org and is_org_member(p_org) and auth.jwt()->>'via' is null
    and (c.archived_at is null);
$$;

-- The threads one takes part in, newest first.
create function public.my_chat_threads(p_org uuid)
returns table (thread_id uuid, channel_id uuid, last_reply_at timestamptz, unread integer)
language sql security definer stable
set search_path = public as $$
  select t.thread_id, r.channel_id, r.last_reply_at,
    (select count(*)::int from (select 1 from chat_messages m where m.thread_id = t.thread_id and m.seq > t.last_read
       and m.deleted_at is null and m.author_id is distinct from auth.uid() limit 100) x)
  from chat_thread_members t
  join chat_messages r on r.id = t.thread_id
  join chat_channels c on c.id = r.channel_id and c.org_id = p_org and c.archived_at is null
  where t.user_id = auth.uid() and r.reply_count > 0 and chat_role(c.id) = 2
  order by r.last_reply_at desc limit 50;
$$;

-- Words in any order, the last one also as the start of a word.
create function public.search_chat(p_org uuid, p_query text, p_channel uuid default null)
returns setof public.chat_messages language plpgsql security definer stable
set search_path = public as $$
declare v_words text[]; q tsquery;
begin
  if not is_org_member(p_org) or auth.jwt()->>'via' is not null then return; end if;
  select array_agg(w) into v_words from regexp_split_to_table(lower(p_query), '[^[:alnum:]]+') w where w <> '';
  if v_words is null then return; end if;
  q := to_tsquery('simple', array_to_string(v_words[1:12], ' & ') || ':*');
  return query
    select m.* from chat_messages m
    join chat_channels c on c.id = m.channel_id and c.org_id = p_org
    where m.deleted_at is null and m.kind = 'text' and to_tsvector('simple', m.body) @@ q
      and (p_channel is null or m.channel_id = p_channel) and chat_role(m.channel_id) >= 1
    order by m.created_at desc limit 50;
end; $$;

-- Leaving the workspace means leaving its channels. Direct messages stay for
-- the others; chat_role() keeps the one who left out.
create function public.leave_chat_with_org()
returns trigger language plpgsql security definer
set search_path = public as $$
begin
  delete from chat_members m using chat_channels c
    where c.id = m.channel_id and c.org_id = old.org_id and m.user_id = old.user_id and c.kind = 'channel';
  return null;
end; $$;
revoke execute on function public.leave_chat_with_org() from public, anon, authenticated;
create trigger trg_leave_chat after delete on public.organization_members
  for each row execute function public.leave_chat_with_org();

do $$
declare f text;
begin
  foreach f in array array[
    'create_chat_channel(uuid, text, text, boolean, uuid, uuid[])', 'open_chat_dm(uuid, uuid[])', 'join_chat_channel(uuid)',
    'add_chat_members(uuid, uuid[])', 'remove_chat_member(uuid, uuid)', 'update_chat_channel(uuid, text, text, boolean)',
    'archive_chat_channel(uuid, boolean)', 'set_chat_prefs(uuid, text, boolean, boolean)',
    'send_chat_message(uuid, uuid, text, uuid, uuid[], boolean, jsonb)', 'edit_chat_message(uuid, text)',
    'delete_chat_message(uuid)', 'react_to_chat_message(uuid, text, boolean)', 'read_chat(uuid, bigint, uuid, boolean)',
    'my_chat(uuid)', 'my_chat_threads(uuid)', 'search_chat(uuid, text, uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ------------------------------------------------------------
-- Files: chat-files/{org}/{channel}/{person}/{id}/{name}, up to 25 MB.
-- ------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit) values ('chat-files', 'chat-files', false, 26214400)
  on conflict (id) do nothing;

create function public.chat_file_role(p_name text)
returns integer language plpgsql stable security definer
set search_path = public as $$
begin
  if p_name !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}/' then return 0; end if;
  return chat_role(split_part(p_name, '/', 2)::uuid);
exception when invalid_text_representation then return 0;
end; $$;
revoke execute on function public.chat_file_role(text) from public, anon;
grant  execute on function public.chat_file_role(text) to authenticated;

create policy "chat-files read" on storage.objects for select to authenticated
  using (bucket_id = 'chat-files' and public.chat_file_role(name) >= 1);
create policy "chat-files write" on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-files' and public.chat_file_role(name) >= 2 and split_part(name, '/', 3) = auth.uid()::text);
-- One's own, or those of a channel one looks after.
create policy "chat-files delete" on storage.objects for delete to authenticated
  using (bucket_id = 'chat-files' and public.chat_file_role(name) >= 2
         and (split_part(name, '/', 3) = auth.uid()::text or public.chat_manages(split_part(name, '/', 2)::uuid)));

commit;
