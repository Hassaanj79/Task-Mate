-- Everything notifies unless someone turns it off: every message in every channel,
-- and reactions to what you wrote, in team chat and in Support.
begin;

-- Channels. Whoever muted one keeps it muted.
alter table public.chat_members alter column notify set default 'all';
update public.chat_members set notify = 'all' where notify = 'mentions';

-- Reactions have their own switch, on for everyone.
do $$
declare v text;
begin
  for v in select conname from pg_constraint where conrelid = 'public.profiles'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%push_off%' loop
    execute format('alter table public.profiles drop constraint %I', v);
  end loop;
end $$;
alter table public.profiles add constraint profiles_push_off_check check (push_off <@ array['assigned','mentions','messages','reactions','updates']);

alter table public.notifications add column support_message_id uuid references public.support_messages(id) on delete cascade;
create index notifications_support_message_idx on public.notifications(support_message_id) where support_message_id is not null;

-- As in 0062, and tells the writer.
create or replace function public.react_to_support(p_message uuid, p_emoji text, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare m support_messages%rowtype; c support_conversations%rowtype; v_says text;
begin
  select * into m from support_messages where id = p_message;
  if m.id is null or m.kind = 'event' or can_support(m.org_id) is not true then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
  v_says := 'reacted ' || p_emoji || case m.kind when 'note' then ' to your note' else ' to your message' end || ' in the chat with';
  if p_on then
    if (select count(distinct emoji) from support_reactions where message_id = p_message and emoji <> p_emoji) >= 30 then
      raise exception 'That message has enough reactions.' using errcode = 'P0001';
    end if;
    insert into support_reactions (message_id, user_id, org_id, emoji) values (p_message, auth.uid(), m.org_id, p_emoji) on conflict do nothing;
    if found and m.author_id <> auth.uid() then
      insert into notifications (org_id, recipient_id, actor_id, type, body, support_conversation_id, support_message_id)
        select m.org_id, o.user_id, auth.uid(), 'reaction', v_says, m.conversation_id, m.id from organization_members o
          where o.org_id = m.org_id and o.user_id = m.author_id and o.role <> 'guest';
    end if;
  else
    delete from support_reactions where message_id = p_message and user_id = auth.uid() and emoji = p_emoji;
    delete from notifications where support_message_id = p_message and type = 'reaction' and actor_id = auth.uid() and not read and body = v_says;
  end if;
  select * into c from support_conversations where id = m.conversation_id;
  -- Only the team hears of it.
  perform support_tell(c, false);
end; $$;

-- As in 0044, and tells the writer, unless they muted the channel.
create or replace function public.react_to_chat_message(p_message uuid, p_emoji text, p_on boolean)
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
    if found and m.author_id <> auth.uid() and chat_role_of(m.channel_id, m.author_id) >= 1
       and not exists (select 1 from chat_members x where x.channel_id = m.channel_id and x.user_id = m.author_id and x.notify = 'none') then
      insert into notifications (org_id, recipient_id, actor_id, type, body, chat_message_id)
        select h.org_id, m.author_id, auth.uid(), 'reaction', 'reacted ' || p_emoji || ' to your message in', m.id from chat_channels h where h.id = m.channel_id;
    end if;
  else
    delete from chat_reactions where message_id = p_message and user_id = auth.uid() and emoji = p_emoji;
    delete from notifications where chat_message_id = p_message and type = 'reaction' and actor_id = auth.uid() and not read
      and body = 'reacted ' || p_emoji || ' to your message in';
  end if;
  perform chat_announce('chat:' || m.channel_id, 'change', jsonb_build_object('id', p_message, 'thread', m.thread_id));
end; $$;

-- As in 0044. What a notification says about a reaction stays.
create or replace function public.edit_chat_message(p_message uuid, p_body text)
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
  update notifications set body = left(chat_plain(v_body), 140) where chat_message_id = p_message and type <> 'reaction';
  perform chat_announce('chat:' || m.channel_id, 'change', jsonb_build_object('id', p_message, 'thread', m.thread_id));
end; $$;

-- As in 0062. Reactions seen in the list are read in the bell too.
create or replace function public.look_at_support_mentions(p_org uuid)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare v timestamptz;
begin
  if can_support(p_org) is not true then raise exception 'You don''t have access to do that.' using errcode = '42501'; end if;
  select looked_at into v from support_looked where org_id = p_org and user_id = auth.uid();
  insert into support_looked (org_id, user_id, looked_at) values (p_org, auth.uid(), clock_timestamp())
    on conflict (org_id, user_id) do update set looked_at = excluded.looked_at;
  update notifications set read = true where recipient_id = auth.uid() and org_id = p_org and type = 'reaction' and not read;
  return coalesce(v, now() - interval '7 days');
end; $$;

-- As in 0046, with reactions. Those in chat come from here, its messages don't.
create or replace function public.push_notification()
returns trigger language plpgsql security definer
set search_path = public as $$
begin
  if (new.chat_message_id is null or new.type = 'reaction') and wants_push(new.recipient_id,
       case new.type when 'assigned' then 'assigned' when 'mention' then 'mentions' when 'support' then 'messages' when 'reaction' then 'reactions' else 'updates' end) then
    insert into push_outbox (user_id, org_id, notification_id, why) values (new.recipient_id, new.org_id, new.id, new.type);
  end if;
  return null;
end; $$;

-- As in 0045. Also says which chat message a reaction is about.
create or replace function public.take_push_outbox(p_app_url text default null)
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
    left join chat_messages m on m.id = coalesce(t.message_id, n.chat_message_id)
    left join chat_channels c on c.id = m.channel_id
    left join profiles a on a.id = coalesce(n.actor_id, m.author_id)
    order by t.id;
end; $$;

commit;
