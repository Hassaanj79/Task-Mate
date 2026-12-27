-- ============================================================
-- Chat: polls, pinned messages, messages sent later, voice messages.
-- Everywhere: push notifications, and emails about chat messages that were
-- missed. Requires 0044. Safe to apply before or after deploying the matching
-- app version; until then the app leaves these things out.
--
-- Every minute the database sends the messages whose time has come, and has the
-- app deliver notifications that still wait. For that second part the app needs
-- a public https address, which it notes here by itself once it is deployed.
-- ============================================================
begin;

-- ------------------------------------------------------------
-- Pinned messages
-- ------------------------------------------------------------
alter table public.chat_messages
  add column pinned_at timestamptz,
  add column pinned_by uuid references public.profiles(id) on delete set null;
create index chat_messages_pinned_idx on public.chat_messages(channel_id, pinned_at desc) where pinned_at is not null;

create function public.pin_chat_message(p_message uuid, p_on boolean)
returns void language plpgsql security definer
set search_path = public as $$
declare m chat_messages%rowtype;
begin
  select * into m from chat_messages where id = p_message for update;
  if m.id is null or m.deleted_at is not null or m.kind <> 'text' or chat_role(m.channel_id) < 2 then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
  if exists (select 1 from chat_channels where id = m.channel_id and archived_at is not null) then
    raise exception 'This channel is archived.' using errcode = 'P0001';
  end if;
  if p_on and m.pinned_at is null and (select count(*) from chat_messages where channel_id = m.channel_id and pinned_at is not null) >= 50 then
    raise exception 'There are 50 pinned messages here already. Unpin one first.' using errcode = 'P0001';
  end if;
  update chat_messages set pinned_at = case when p_on then coalesce(pinned_at, now()) end,
      pinned_by = case when p_on then coalesce(pinned_by, auth.uid()) end where id = p_message;
  perform chat_announce('chat:' || m.channel_id, 'change', jsonb_build_object('id', p_message, 'thread', m.thread_id, 'pins', true));
end; $$;

-- ------------------------------------------------------------
-- Polls. The question is the message's text.
-- ------------------------------------------------------------
create table public.chat_polls (
  message_id uuid primary key references public.chat_messages(id) on delete cascade,
  channel_id uuid not null references public.chat_channels(id) on delete cascade,
  options    text[] not null check (cardinality(options) between 2 and 10),
  multiple   boolean not null default false,
  closed_at  timestamptz
);
create table public.chat_poll_votes (
  message_id uuid not null references public.chat_polls(message_id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  -- Counted from 0.
  option     smallint not null check (option between 0 and 9),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, option)
);
alter table public.chat_polls      enable row level security;
alter table public.chat_poll_votes enable row level security;
create policy "chat polls: read" on public.chat_polls for select to authenticated using (chat_role(channel_id) >= 1);
create policy "chat votes: read" on public.chat_poll_votes for select to authenticated using (chat_message_role(message_id) >= 1);
revoke all on public.chat_polls, public.chat_poll_votes from anon, authenticated;
grant select on public.chat_polls, public.chat_poll_votes to authenticated;

create function public.chat_poll_options(p_poll jsonb)
returns text[] language plpgsql immutable
set search_path = public as $$
declare v text[];
begin
  if jsonb_typeof(p_poll->'options') = 'array' then
    select array_agg(o order by n) into v from (
      select left(btrim(x), 200) as o, min(n) as n from jsonb_array_elements_text(p_poll->'options') with ordinality t(x, n)
        where btrim(x) <> '' group by 1) t;
  end if;
  if coalesce(cardinality(v), 0) < 2 then raise exception 'Give at least two different answers to choose from.' using errcode = 'P0001'; end if;
  if cardinality(v) > 10 then raise exception 'A poll holds up to 10 answers.' using errcode = 'P0001'; end if;
  return v;
end; $$;
revoke execute on function public.chat_poll_options(jsonb) from public, anon, authenticated;

-- Replaces what this person chose before; none takes the vote back.
create function public.vote_chat_poll(p_message uuid, p_options integer[])
returns void language plpgsql security definer
set search_path = public as $$
declare p chat_polls%rowtype; v integer[];
begin
  -- Shared: people voting at once don't wait for each other, closing does.
  select * into p from chat_polls where message_id = p_message for share;
  if p.message_id is null or chat_role(p.channel_id) < 2 then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
  if p.closed_at is not null or exists (select 1 from chat_channels where id = p.channel_id and archived_at is not null) then
    raise exception 'This poll is closed.' using errcode = 'P0001';
  end if;
  select coalesce(array_agg(distinct o), '{}') into v from unnest(p_options) o where o between 0 and cardinality(p.options) - 1;
  if cardinality(v) > 1 and not p.multiple then
    raise exception 'Choose one answer.' using errcode = 'P0001';
  end if;
  delete from chat_poll_votes where message_id = p_message and user_id = auth.uid() and not (option = any(v));
  insert into chat_poll_votes (message_id, user_id, option) select p_message, auth.uid(), o from unnest(v) o on conflict do nothing;
  perform chat_announce('chat:' || p.channel_id, 'change',
    jsonb_build_object('id', p_message, 'thread', (select thread_id from chat_messages where id = p_message)));
end; $$;

create function public.close_chat_poll(p_message uuid)
returns void language plpgsql security definer
set search_path = public as $$
declare m chat_messages%rowtype;
begin
  select * into m from chat_messages where id = p_message;
  if m.id is null or chat_role(m.channel_id) < 2 or not (m.author_id is not distinct from auth.uid() or chat_manages(m.channel_id)) then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
  update chat_polls set closed_at = now() where message_id = p_message and closed_at is null;
  perform chat_announce('chat:' || m.channel_id, 'change', jsonb_build_object('id', p_message, 'thread', m.thread_id));
end; $$;

-- A deleted message leaves no pin or poll behind, and a question isn't changed
-- under the votes it got.
create function public.chat_message_changes()
returns trigger language plpgsql security definer
set search_path = public as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    new.pinned_at := null;
    new.pinned_by := null;
    delete from chat_polls where message_id = new.id;
  elsif new.body is distinct from old.body and exists (select 1 from chat_polls where message_id = new.id) then
    raise exception 'A poll can''t be changed. Make a new one.' using errcode = 'P0001';
  end if;
  return new;
end; $$;
revoke execute on function public.chat_message_changes() from public, anon, authenticated;
create trigger trg_chat_message_changes before update of body, deleted_at on public.chat_messages
  for each row execute function public.chat_message_changes();

-- ------------------------------------------------------------
-- Voice messages are files with a length and the shape of the sound. Pictures
-- know their size, so that nothing jumps while they load.
-- ------------------------------------------------------------
alter table public.chat_files
  add column seconds numeric,
  add column peaks   smallint[],
  add column width   integer,
  add column height  integer;

-- ------------------------------------------------------------
-- What to tell people about, and on which devices
-- ------------------------------------------------------------
alter table public.profiles
  add column push_off text[] not null default '{}'
    check (push_off <@ array['assigned','mentions','messages','updates']);
alter table public.profiles drop constraint if exists profiles_email_off_check;
alter table public.profiles add constraint profiles_email_off_check
  check (email_off <@ array['assigned','mentions','comments','updates','messages']);

alter table public.app_config add column app_url text;

-- A browser that shows notifications, also with the app closed.
create table public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  endpoint   text not null unique check (char_length(endpoint) <= 2000),
  p256dh     text not null check (char_length(p256dh) <= 200),
  auth       text not null check (char_length(auth) <= 100),
  agent      text not null default '',
  -- Signing out ends the notifications there too.
  session_id uuid,
  created_at timestamptz not null default now(),
  seen_at    timestamptz not null default now()
);
create index push_subscriptions_user_idx on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;

-- An address belongs to one browser: whoever is signed in there now has it.
-- Only the notification services of the browser makers, as the app calls it.
create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_agent text default '')
returns void language plpgsql security definer
set search_path = public as $$
begin
  if auth.uid() is null or auth.jwt()->>'via' is not null then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
  if p_endpoint !~ '^https://([a-z0-9-]+\.)*(googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)/' then
    raise exception 'This browser''s notifications aren''t supported.' using errcode = 'P0001';
  end if;
  insert into push_subscriptions (user_id, endpoint, p256dh, auth, agent, session_id)
    values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(coalesce(p_agent, ''), 300), (auth.jwt()->>'session_id')::uuid)
    on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
      agent = excluded.agent, session_id = excluded.session_id, seen_at = now();
  delete from push_subscriptions where id in (
    select id from push_subscriptions where user_id = auth.uid() order by seen_at desc offset 20);
end; $$;

create function public.remove_push_subscription(p_endpoint text)
returns void language sql security definer
set search_path = public as $$
  delete from push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
$$;

create function public.session_open(p_session uuid)
returns boolean language plpgsql stable security definer
set search_path = public as $$
declare v boolean;
begin
  if p_session is null or to_regclass('auth.sessions') is null then return true; end if;
  execute 'select exists (select 1 from auth.sessions where id = $1)' into v using p_session;
  return v;
exception when insufficient_privilege then return true;
end; $$;
revoke execute on function public.session_open(uuid) from public, anon, authenticated;

-- Waiting to be pushed: about a notification or a chat message.
create table public.push_outbox (
  id              bigint generated always as identity primary key,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  org_id          uuid not null references public.organizations(id) on delete cascade,
  notification_id uuid references public.notifications(id) on delete cascade,
  message_id      uuid references public.chat_messages(id) on delete cascade,
  why             text not null,
  created_at      timestamptz not null default now(),
  taken_at        timestamptz,
  tries           integer not null default 0,
  check (num_nonnulls(notification_id, message_id) = 1),
  unique (user_id, message_id)
);
create index push_outbox_notification_idx on public.push_outbox(notification_id);
create index push_outbox_message_idx on public.push_outbox(message_id);
create index push_outbox_org_idx on public.push_outbox(org_id);

-- Mentions and direct messages, for an email if they stay unread.
create table public.chat_email_outbox (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  org_id     uuid not null references public.organizations(id) on delete cascade,
  message_id uuid not null references public.chat_messages(id) on delete cascade,
  why        text not null check (why in ('mention','dm')),
  created_at timestamptz not null default now(),
  -- Outside the hours someone wants emails in.
  not_before timestamptz,
  taken_at   timestamptz,
  tries      integer not null default 0,
  unique (user_id, message_id)
);
create index chat_email_outbox_message_idx on public.chat_email_outbox(message_id);
create index chat_email_outbox_org_idx on public.chat_email_outbox(org_id);
create table public.chat_email_sent (
  user_id uuid not null references public.profiles(id) on delete cascade,
  org_id  uuid not null references public.organizations(id) on delete cascade,
  sent_at timestamptz not null,
  primary key (user_id, org_id)
);
create index chat_email_sent_org_idx on public.chat_email_sent(org_id);
alter table public.push_outbox       enable row level security;
alter table public.chat_email_outbox enable row level security;
alter table public.chat_email_sent   enable row level security;
revoke all on public.push_outbox, public.chat_email_outbox, public.chat_email_sent from anon, authenticated;

create function public.wants_push(p_user uuid, p_kind text)
returns boolean language sql stable security definer
set search_path = public as $$
  select exists (select 1 from push_subscriptions where user_id = p_user)
     and exists (select 1 from profiles where id = p_user and not (p_kind = any(push_off)));
$$;
revoke execute on function public.wants_push(uuid, text) from public, anon, authenticated;

-- Everything that reaches the bell. Chat says it itself, as it knows more.
create function public.push_notification()
returns trigger language plpgsql security definer
set search_path = public as $$
begin
  if new.chat_message_id is null and wants_push(new.recipient_id,
       case new.type when 'assigned' then 'assigned' when 'mention' then 'mentions' else 'updates' end) then
    insert into push_outbox (user_id, org_id, notification_id, why) values (new.recipient_id, new.org_id, new.id, new.type);
  end if;
  return null;
end; $$;
revoke execute on function public.push_notification() from public, anon, authenticated;
create trigger trg_push_notification after insert on public.notifications
  for each row execute function public.push_notification();

-- One message for one person. p_why: mention, dm, thread or all.
create function public.chat_alert(p_user uuid, p_org uuid, p_message uuid, p_why text)
returns void language plpgsql
set search_path = public as $$
begin
  if wants_push(p_user, case p_why when 'mention' then 'mentions' else 'messages' end) then
    insert into push_outbox (user_id, org_id, message_id, why) values (p_user, p_org, p_message, p_why) on conflict do nothing;
  end if;
  if p_why in ('mention','dm') and exists (select 1 from profiles p where p.id = p_user and p.email_notifications
       and not (case p_why when 'mention' then 'mentions' else 'messages' end = any(p.email_off))) then
    insert into chat_email_outbox (user_id, org_id, message_id, why) values (p_user, p_org, p_message, p_why) on conflict do nothing;
  end if;
end; $$;
revoke execute on function public.chat_alert(uuid, uuid, uuid, text) from public, anon, authenticated;

-- Being given a task shows in the bell. Imports, which nobody does by hand, don't.
create function public.tell_assignee()
returns trigger language plpgsql security definer
set search_path = public as $$
begin
  if auth.uid() is not null and new.user_id <> auth.uid() then
    insert into notifications (org_id, recipient_id, actor_id, type, task_id, body)
      values (new.org_id, new.user_id, auth.uid(), 'assigned', new.task_id, 'gave you a task:');
  end if;
  return null;
end; $$;
revoke execute on function public.tell_assignee() from public, anon, authenticated;
create trigger trg_tell_assignee after insert on public.task_assignees
  for each row execute function public.tell_assignee();

-- ------------------------------------------------------------
-- Sending a message: as in 0044, with polls, voice messages and alerts.
-- ------------------------------------------------------------
drop function public.send_chat_message(uuid, uuid, text, uuid, uuid[], boolean, jsonb);
create function public.send_chat_message(
  p_channel uuid, p_id uuid, p_body text, p_thread uuid default null, p_mentions uuid[] default '{}',
  p_all boolean default false, p_files jsonb default '[]', p_poll jsonb default null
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
  v_options text[];
begin
  perform need_chat_role(p_channel, 2);
  select * into c from chat_channels where id = p_channel for update;
  select * into old from chat_messages where id = p_id;
  if old.id is not null then
    if old.channel_id = p_channel and old.author_id = auth.uid() then return old.seq; end if;
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
  if c.archived_at is not null then raise exception 'This channel is archived.' using errcode = 'P0001'; end if;
  if p_poll is not null then
    v_options := chat_poll_options(p_poll);
    if v_body = '' then raise exception 'Ask something first.' using errcode = 'P0001'; end if;
  end if;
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
    insert into chat_files (message_id, channel_id, path, name, size, mime, seconds, peaks, width, height)
      values (p_id, p_channel, f->>'path', left(f->>'name', 255), coalesce((f->>'size')::bigint, 0), left(coalesce(f->>'mime', ''), 150),
        case when jsonb_typeof(f->'seconds') = 'number' then least(greatest((f->>'seconds')::numeric, 0), 3600) end,
        case when jsonb_typeof(f->'peaks') = 'array' then
          (select array_agg(least(greatest(round(x::numeric), 0), 100)::smallint order by n)
             from jsonb_array_elements_text(f->'peaks') with ordinality p(x, n) where n <= 100) end,
        case when jsonb_typeof(f->'width') = 'number' then least(greatest((f->>'width')::numeric, 1), 50000)::int end,
        case when jsonb_typeof(f->'height') = 'number' then least(greatest((f->>'height')::numeric, 1), 50000)::int end);
  end loop;
  if v_options is not null then
    insert into chat_polls (message_id, channel_id, options, multiple)
      values (p_id, p_channel, v_options, coalesce((p_poll->>'multiple')::boolean, false));
  end if;

  if p_thread is not null then
    update chat_messages set reply_count = reply_count + 1, last_reply_at = now() where id = p_thread returning * into old;
    insert into chat_thread_members (thread_id, user_id, last_read)
      select p_thread, u, case when u = auth.uid() then v_seq else 0 end
      from (select old.author_id union select auth.uid() union select unnest(v_people)
            -- In a direct message a reply is for everyone in it.
            union select user_id from chat_members where channel_id = p_channel and c.kind = 'dm') x(u)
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
    if v_kind is not null then perform chat_alert(m.user_id, c.org_id, p_id, v_kind); end if;
  end loop;
  -- Tagged in a public channel without being in it.
  perform chat_alert(u, c.org_id, p_id, 'mention') from unnest(v_people) u
    where not exists (select 1 from chat_members x where x.channel_id = p_channel and x.user_id = u);

  -- Being tagged also goes to the bell and the inbox.
  insert into notifications (org_id, recipient_id, actor_id, type, body, chat_message_id)
    select c.org_id, u, auth.uid(), 'mention', left(coalesce(nullif(chat_plain(v_body), ''), 'Sent a file'), 140), p_id from unnest(v_people) u
    where not exists (select 1 from chat_members x where x.channel_id = p_channel and x.user_id = u and x.notify = 'none');
  return v_seq;
end; $$;

-- ------------------------------------------------------------
-- Messages to send later. They are the writer's own until then.
-- ------------------------------------------------------------
create table public.chat_scheduled (
  -- Also the message's, once it's sent.
  id           uuid primary key,
  channel_id   uuid not null references public.chat_channels(id) on delete cascade,
  thread_id    uuid references public.chat_messages(id) on delete cascade,
  author_id    uuid not null references public.profiles(id) on delete cascade,
  body         text not null default '' check (char_length(body) <= 12000),
  mentions     uuid[] not null default '{}',
  mentions_all boolean not null default false,
  files        jsonb not null default '[]',
  poll         jsonb,
  send_at      timestamptz not null,
  created_at   timestamptz not null default now(),
  -- Why it couldn't be sent.
  problem      text
);
create index chat_scheduled_due_idx on public.chat_scheduled(send_at) where problem is null;
create index chat_scheduled_author_idx on public.chat_scheduled(author_id);
create index chat_scheduled_channel_idx on public.chat_scheduled(channel_id);
alter table public.chat_scheduled enable row level security;
create policy "chat scheduled: own" on public.chat_scheduled for select to authenticated
  using (author_id = auth.uid() and auth.jwt()->>'via' is null);
revoke all on public.chat_scheduled from anon, authenticated;
grant select on public.chat_scheduled to authenticated;

create function public.chat_check_time(p_at timestamptz)
returns void language plpgsql stable
set search_path = public as $$
begin
  if p_at is null or p_at <= now() then raise exception 'Choose a time that is still to come.' using errcode = 'P0001'; end if;
  if p_at > now() + interval '1 year' then raise exception 'Choose a time within a year.' using errcode = 'P0001'; end if;
end; $$;
revoke execute on function public.chat_check_time(timestamptz) from public, anon, authenticated;

create function public.schedule_chat_message(
  p_channel uuid, p_id uuid, p_body text, p_at timestamptz, p_thread uuid default null, p_mentions uuid[] default '{}',
  p_all boolean default false, p_files jsonb default '[]', p_poll jsonb default null
)
returns void language plpgsql security definer
set search_path = public as $$
declare v_body text := btrim(coalesce(p_body, ''), E' \n\r\t'); v_files jsonb := coalesce(p_files, '[]'); f jsonb;
begin
  perform need_chat_role(p_channel, 2);
  perform chat_check_time(p_at);
  if exists (select 1 from chat_channels where id = p_channel and archived_at is not null) then
    raise exception 'This channel is archived.' using errcode = 'P0001';
  end if;
  if p_poll is not null then perform chat_poll_options(p_poll); end if;
  if v_body = '' and (p_poll is not null or jsonb_array_length(v_files) = 0) then raise exception 'Write something first.' using errcode = 'P0001'; end if;
  if char_length(v_body) > 12000 then raise exception 'That message is too long. Send it as a file or a document.' using errcode = 'P0001'; end if;
  if jsonb_array_length(v_files) > 10 then raise exception 'A message holds up to 10 files.' using errcode = 'P0001'; end if;
  if p_thread is not null and not exists (
      select 1 from chat_messages t where t.id = p_thread and t.channel_id = p_channel and t.thread_id is null and t.kind = 'text') then
    raise exception 'That message can''t be replied to.' using errcode = 'P0001';
  end if;
  for f in select * from jsonb_array_elements(v_files) loop
    if (f->>'path') is null or (f->>'path') not like '%/' || p_channel || '/' || auth.uid() || '/%' then
      raise exception 'A file didn''t arrive. Attach it again.' using errcode = 'P0001';
    end if;
  end loop;
  if (select count(*) from chat_scheduled where author_id = auth.uid()) >= 100 then
    raise exception 'You have 100 messages waiting already.' using errcode = 'P0001';
  end if;
  insert into chat_scheduled (id, channel_id, thread_id, author_id, body, mentions, mentions_all, files, poll, send_at)
    values (p_id, p_channel, p_thread, auth.uid(), v_body, coalesce(p_mentions[1:50], '{}'), coalesce(p_all, false), v_files, p_poll, p_at)
    on conflict (id) do nothing;
  perform chat_announce('chat-user:' || auth.uid(), 'scheduled', '{}');
end; $$;

-- null leaves a part as it is.
create function public.change_scheduled_chat(
  p_id uuid, p_at timestamptz default null, p_body text default null, p_mentions uuid[] default null, p_all boolean default null
)
returns void language plpgsql security definer
set search_path = public as $$
declare v_body text := btrim(p_body, E' \n\r\t');
begin
  if auth.jwt()->>'via' is not null then raise exception 'You don''t have access to do that.' using errcode = '42501'; end if;
  if p_at is not null then perform chat_check_time(p_at); end if;
  if char_length(v_body) > 12000 then raise exception 'That message is too long. Send it as a file or a document.' using errcode = 'P0001'; end if;
  if v_body = '' and exists (select 1 from chat_scheduled where id = p_id and (files = '[]' or poll is not null)) then
    raise exception 'Write something first.' using errcode = 'P0001';
  end if;
  update chat_scheduled set send_at = coalesce(p_at, send_at), body = coalesce(v_body, body),
      mentions = coalesce(p_mentions[1:50], mentions), mentions_all = coalesce(p_all, mentions_all), problem = null
    where id = p_id and author_id = auth.uid();
  if not found then raise exception 'That message was sent already.' using errcode = 'P0001'; end if;
  perform chat_announce('chat-user:' || auth.uid(), 'scheduled', '{}');
end; $$;

-- Returns the files to remove from storage.
create function public.cancel_scheduled_chat(p_id uuid)
returns text[] language plpgsql security definer
set search_path = public as $$
declare v jsonb;
begin
  if auth.jwt()->>'via' is not null then raise exception 'You don''t have access to do that.' using errcode = '42501'; end if;
  delete from chat_scheduled where id = p_id and author_id = auth.uid() returning files into v;
  if v is null then raise exception 'That message was sent already.' using errcode = 'P0001'; end if;
  perform chat_announce('chat-user:' || auth.uid(), 'scheduled', '{}');
  return array(select x->>'path' from jsonb_array_elements(v) x);
end; $$;

create function public.chat_send_scheduled(s public.chat_scheduled)
returns void language plpgsql
set search_path = public as $$
begin
  perform send_chat_message(s.channel_id, s.id, s.body, s.thread_id, s.mentions, s.mentions_all, s.files, s.poll);
  delete from chat_scheduled where id = s.id;
  perform chat_announce('chat-user:' || s.author_id, 'scheduled', '{}');
end; $$;
revoke execute on function public.chat_send_scheduled(public.chat_scheduled) from public, anon, authenticated;

create function public.send_scheduled_chat_now(p_id uuid)
returns void language plpgsql security definer
set search_path = public as $$
declare s chat_scheduled%rowtype;
begin
  select * into s from chat_scheduled where id = p_id and author_id = auth.uid() for update;
  if s.id is null then raise exception 'That message was sent already.' using errcode = 'P0001'; end if;
  perform chat_send_scheduled(s);
end; $$;

-- Sends as the writer, so what they may no longer do isn't done.
create function public.chat_send_due()
returns void language plpgsql security definer
set search_path = public as $$
declare s chat_scheduled%rowtype;
begin
  for s in select * from chat_scheduled where send_at <= now() and problem is null order by send_at limit 200 for update skip locked loop
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', s.author_id, 'role', 'authenticated')::text, true);
      perform chat_send_scheduled(s);
    exception when others then
      update chat_scheduled set problem = case when sqlstate in ('P0001','42501') then sqlerrm else 'It couldn''t be sent.' end where id = s.id;
      perform chat_announce('chat-user:' || s.author_id, 'scheduled', '{}');
    end;
  end loop;
  perform set_config('request.jwt.claims', '', true);
end; $$;
revoke execute on function public.chat_send_due() from public, anon, authenticated;

-- ------------------------------------------------------------
-- What the app takes out of the outboxes. Only its own server may: see
-- workerClient() in lib/api/auth.ts.
-- ------------------------------------------------------------
create function public.need_worker()
returns void language plpgsql stable
set search_path = public as $$
begin
  if auth.jwt()->>'via' is distinct from 'worker' then raise exception 'Not allowed.' using errcode = '42501'; end if;
end; $$;
revoke execute on function public.need_worker() from public, anon, authenticated;

create function public.chat_summary(p_message uuid)
returns text language sql stable security definer
set search_path = public as $$
  select case
    when exists (select 1 from chat_polls where message_id = m.id) then 'Poll: ' || chat_plain(m.body)
    when m.body <> '' then left(chat_plain(m.body), 2000)
    else coalesce((select case when f.seconds is not null then 'Sent a voice message' when f.mime like 'image/%' then 'Sent a picture'
                     else 'Sent ' || f.name end from chat_files f where f.message_id = m.id limit 1), 'Sent a file') end
  from chat_messages m where m.id = p_message;
$$;
revoke execute on function public.chat_summary(uuid) from public, anon, authenticated;

-- Seen where it was said, or in the bell.
create function public.chat_was_read(p_message uuid, p_user uuid)
returns boolean language sql stable security definer
set search_path = public as $$
  select coalesce((select case when m.thread_id is null
        then (select cm.last_read >= m.seq from chat_members cm where cm.channel_id = m.channel_id and cm.user_id = p_user)
        else (select t.last_read >= m.seq from chat_thread_members t where t.thread_id = m.thread_id and t.user_id = p_user) end
      from chat_messages m where m.id = p_message), false)
    or exists (select 1 from notifications n where n.chat_message_id = p_message and n.recipient_id = p_user and n.read);
$$;
revoke execute on function public.chat_was_read(uuid, uuid) from public, anon, authenticated;

create function public.take_push_outbox(p_app_url text default null)
returns table (
  id bigint, user_id uuid, slug text, workspace text, type text, why text, actor text, body text,
  -- What it's about, as notificationTarget() in lib/links.ts takes it.
  about jsonb, devices jsonb
) language plpgsql security definer
set search_path = public as $$
begin
  perform need_worker();
  if p_app_url like 'https://%' then update app_config set app_url = p_app_url where app_url is distinct from p_app_url; end if;
  delete from push_subscriptions s where not session_open(s.session_id);
  -- News from yesterday is none.
  delete from push_outbox o where o.tries >= 3 or o.created_at < now() - interval '6 hours'
    or not exists (select 1 from organization_members m where m.org_id = o.org_id and m.user_id = o.user_id)
    or exists (select 1 from notifications n where n.id = o.notification_id and n.read)
    or (o.message_id is not null and (chat_was_read(o.message_id, o.user_id) or exists (
          select 1 from chat_messages m where m.id = o.message_id and (m.deleted_at is not null or chat_role_of(m.channel_id, o.user_id) = 0))));
  return query
    with taken as (
      update push_outbox o set taken_at = now(), tries = o.tries + 1
        where o.id in (select x.id from push_outbox x where x.taken_at is null or x.taken_at < now() - interval '5 minutes'
                       order by x.id limit 500 for update skip locked)
        returning o.*)
    select t.id, t.user_id, g.slug, g.name, coalesce(n.type, 'chat'), t.why,
      coalesce(nullif(btrim(a.full_name), ''), split_part(a.email, '@', 1)),
      case when t.message_id is null then n.body else chat_summary(t.message_id) end,
      jsonb_strip_nulls(jsonb_build_object(
        'task', (select jsonb_build_object('id', x.id, 'title', x.title, 'project_id', x.project_id) from tasks x where x.id = n.task_id),
        'deal', (select jsonb_build_object('id', x.id, 'name', x.name) from crm_deals x where x.id = n.deal_id),
        'contact', (select jsonb_build_object('id', x.id, 'name', x.name) from crm_contacts x where x.id = n.contact_id),
        'company', (select jsonb_build_object('id', x.id, 'name', x.name) from crm_companies x where x.id = n.company_id),
        'doc', (select jsonb_build_object('id', x.id, 'title', x.title) from docs x where x.id = n.doc_id),
        'form', (select jsonb_build_object('id', x.id, 'title', x.title, 'project_id', x.project_id) from forms x where x.id = n.form_id),
        'chat', case when m.id is not null then jsonb_build_object('id', m.id, 'thread_id', m.thread_id,
                   'channel', jsonb_build_object('id', c.id, 'name', c.name, 'kind', c.kind)) end,
        'chat_message_id', t.message_id)),
      coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth))
         from push_subscriptions s where s.user_id = t.user_id), '[]')
    from taken t
    join organizations g on g.id = t.org_id
    left join notifications n on n.id = t.notification_id
    left join chat_messages m on m.id = t.message_id
    left join chat_channels c on c.id = m.channel_id
    left join profiles a on a.id = coalesce(n.actor_id, m.author_id)
    order by t.id;
end; $$;

-- p_gone: devices that don't take notifications anymore.
create function public.done_push_outbox(p_ids bigint[], p_gone uuid[] default '{}')
returns void language plpgsql security definer
set search_path = public as $$
begin
  perform need_worker();
  delete from push_outbox where id = any(p_ids);
  delete from push_subscriptions where id = any(p_gone);
end; $$;

-- People with something unread for ten minutes, who had no such email within
-- the hour. Everything unread goes in the one email.
create function public.chat_email_due()
returns table (user_id uuid, org_id uuid) language sql stable security definer
set search_path = public as $$
  select distinct o.user_id, o.org_id from chat_email_outbox o
  where o.created_at < now() - interval '10 minutes' and (o.not_before is null or o.not_before <= now())
    and (o.taken_at is null or o.taken_at < now() - interval '10 minutes')
    and not exists (select 1 from chat_email_sent s where s.user_id = o.user_id and s.org_id = o.org_id and s.sent_at > now() - interval '1 hour');
$$;
revoke execute on function public.chat_email_due() from public, anon, authenticated;

create function public.take_chat_emails()
returns table (
  id bigint, user_id uuid, org_id uuid, slug text, workspace text, app_url text, email text, email_off text[], email_when text,
  work_days smallint[], work_start time, work_end time, timezone text, why text, author text, body text,
  channel_id uuid, channel text, kind text, thread_id uuid, message_id uuid, created_at timestamptz
) language plpgsql security definer
set search_path = public as $$
begin
  perform need_worker();
  delete from chat_email_outbox o where o.tries >= 3 or o.created_at < now() - interval '4 days'
    or not exists (select 1 from organization_members m where m.org_id = o.org_id and m.user_id = o.user_id)
    or chat_was_read(o.message_id, o.user_id)
    or exists (select 1 from chat_messages m where m.id = o.message_id and (m.deleted_at is not null or chat_role_of(m.channel_id, o.user_id) = 0))
    or exists (select 1 from profiles p where p.id = o.user_id
               and (not p.email_notifications or case o.why when 'mention' then 'mentions' else 'messages' end = any(p.email_off)));
  return query
    with taken as (
      update chat_email_outbox o set taken_at = now(), tries = o.tries + 1
        where o.id in (select x.id from chat_email_outbox x join (select * from chat_email_due() limit 200) d on d.user_id = x.user_id and d.org_id = x.org_id
                       for update of x skip locked)
        returning o.*)
    select t.id, t.user_id, t.org_id, g.slug, g.name, (select x.app_url from app_config x), u.email::text, p.email_off, p.email_when,
      p.work_days, p.work_start, p.work_end, p.timezone, t.why,
      coalesce(nullif(btrim(a.full_name), ''), split_part(a.email, '@', 1), 'Someone'), chat_summary(m.id),
      c.id, c.name, c.kind, m.thread_id, m.id, m.created_at
    from taken t
    join organizations g on g.id = t.org_id
    join profiles p on p.id = t.user_id
    join auth.users u on u.id = t.user_id
    join chat_messages m on m.id = t.message_id
    join chat_channels c on c.id = m.channel_id
    left join profiles a on a.id = m.author_id
    order by m.created_at;
end; $$;

create function public.done_chat_emails(p_ids bigint[])
returns void language plpgsql security definer
set search_path = public as $$
begin
  perform need_worker();
  insert into chat_email_sent (user_id, org_id, sent_at) select distinct user_id, org_id, now() from chat_email_outbox where id = any(p_ids)
    on conflict (user_id, org_id) do update set sent_at = excluded.sent_at;
  delete from chat_email_outbox where id = any(p_ids);
end; $$;

-- Someone's hours start later. What they read until then isn't sent.
create function public.hold_chat_emails(p_ids bigint[], p_until timestamptz)
returns void language plpgsql security definer
set search_path = public as $$
begin
  perform need_worker();
  update chat_email_outbox set taken_at = null, tries = greatest(tries - 1, 0), not_before = least(p_until, now() + interval '3 days')
    where id = any(p_ids);
end; $$;

-- ------------------------------------------------------------
-- Every minute
-- ------------------------------------------------------------
create function public.chat_tick()
returns void language plpgsql security definer
set search_path = public as $$
declare v_url text := (select app_url from app_config);
begin
  perform chat_send_due();
  if v_url like 'https://%' and to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is not null
     and (exists (select 1 from push_outbox where taken_at is null or taken_at < now() - interval '5 minutes')
          or exists (select 1 from chat_email_due())) then
    begin execute 'select net.http_post($1)' using v_url || '/api/notify';
    exception when others then raise warning 'chat_tick: %', sqlerrm; end;
  end if;
end; $$;
revoke execute on function public.chat_tick() from public, anon, authenticated;
select cron.schedule('chat', '* * * * *', $$select public.chat_tick()$$);

do $$
declare f text;
begin
  foreach f in array array[
    'send_chat_message(uuid, uuid, text, uuid, uuid[], boolean, jsonb, jsonb)', 'pin_chat_message(uuid, boolean)',
    'vote_chat_poll(uuid, integer[])', 'close_chat_poll(uuid)',
    'schedule_chat_message(uuid, uuid, text, timestamptz, uuid, uuid[], boolean, jsonb, jsonb)',
    'change_scheduled_chat(uuid, timestamptz, text, uuid[], boolean)', 'cancel_scheduled_chat(uuid)', 'send_scheduled_chat_now(uuid)',
    'save_push_subscription(text, text, text, text)', 'remove_push_subscription(text)',
    'take_push_outbox(text)', 'done_push_outbox(bigint[], uuid[])', 'take_chat_emails()', 'done_chat_emails(bigint[])',
    'hold_chat_emails(bigint[], timestamptz)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

commit;
