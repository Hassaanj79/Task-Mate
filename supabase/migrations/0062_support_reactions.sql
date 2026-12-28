-- The team can react to messages and notes in Support, and everyone has a list of
-- who mentioned them and who reacted to what they wrote, team chat included.
-- Visitors never see any of it.
begin;

create table public.support_reactions (
  message_id uuid not null references public.support_messages(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  org_id     uuid not null references public.organizations(id) on delete cascade,
  emoji      text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);
create index support_reactions_org_idx on public.support_reactions(org_id, created_at desc);
create index support_reactions_user_idx on public.support_reactions(user_id);
alter table public.support_reactions enable row level security;
create policy "support: read" on public.support_reactions for select to authenticated using (can_support(org_id));
revoke all on public.support_reactions from anon, authenticated;
grant select on public.support_reactions to authenticated;

create function public.react_to_support(p_message uuid, p_emoji text, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare m support_messages%rowtype; c support_conversations%rowtype;
begin
  select * into m from support_messages where id = p_message;
  if m.id is null or m.kind = 'event' or can_support(m.org_id) is not true then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
  if p_on then
    if (select count(distinct emoji) from support_reactions where message_id = p_message and emoji <> p_emoji) >= 30 then
      raise exception 'That message has enough reactions.' using errcode = 'P0001';
    end if;
    insert into support_reactions (message_id, user_id, org_id, emoji) values (p_message, auth.uid(), m.org_id, p_emoji) on conflict do nothing;
  else
    delete from support_reactions where message_id = p_message and user_id = auth.uid() and emoji = p_emoji;
  end if;
  select * into c from support_conversations where id = m.conversation_id;
  -- Only the team hears of it.
  perform support_tell(c, false);
end; $$;

-- When someone last looked at their list.
create table public.support_looked (
  org_id    uuid not null references public.organizations(id) on delete cascade,
  user_id   uuid not null references public.profiles(id) on delete cascade,
  looked_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index support_looked_user_idx on public.support_looked(user_id);
alter table public.support_looked enable row level security;
revoke all on public.support_looked from anon, authenticated;

create index support_messages_mentions_idx on public.support_messages using gin (mentions) where mentions <> '{}';
create index chat_messages_mentions_idx on public.chat_messages using gin (mentions) where mentions <> '{}';

-- What the one asking was mentioned in and got reactions to, the newest first.
-- source: "support" with the conversation as place, or "chat" with the channel.
create function public.support_mentions(p_org uuid, p_what text default 'all', p_before timestamptz default null)
returns table (kind text, at timestamptz, actor_id uuid, emoji text, source text, place_id uuid, place text, thread_id uuid, message_id uuid, note boolean, body text)
language plpgsql security definer stable set search_path = public as $$
declare me uuid := auth.uid();
begin
  if can_support(p_org) is not true then raise exception 'You don''t have access to do that.' using errcode = '42501'; end if;
  return query
  select x.kind, x.at, x.actor_id, x.emoji, x.source, x.place_id, x.place, x.thread_id, x.message_id, x.note, left(chat_plain(x.body), 300)
  from (
    select 'mention'::text as kind, m.created_at as at, m.author_id as actor_id, null::text as emoji, 'support'::text as source, c.id as place_id,
        support_called(v) as place, null::uuid as thread_id, m.id as message_id, m.kind = 'note' as note, m.body
      from support_messages m join support_conversations c on c.id = m.conversation_id join support_visitors v on v.id = c.visitor_id
      where p_what in ('all','mentions') and m.org_id = p_org and m.mentions <> '{}' and m.mentions @> array[me] and m.author_id is distinct from me
    union all
    select 'reaction', r.created_at, r.user_id, r.emoji, 'support', c.id, support_called(v), null, m.id, m.kind = 'note', m.body
      from support_reactions r join support_messages m on m.id = r.message_id
        join support_conversations c on c.id = m.conversation_id join support_visitors v on v.id = c.visitor_id
      where p_what in ('all','reactions') and r.org_id = p_org and m.author_id = me and r.user_id <> me
    union all
    select 'mention', m.created_at, m.author_id, null, 'chat', h.id, case when h.kind = 'channel' then h.name end, m.thread_id, m.id, false, m.body
      from chat_messages m join chat_channels h on h.id = m.channel_id
      where p_what in ('all','mentions') and h.org_id = p_org and m.mentions <> '{}' and m.mentions @> array[me] and m.author_id is distinct from me
        and m.deleted_at is null and chat_role(h.id) >= 1
    union all
    select 'reaction', r.created_at, r.user_id, r.emoji, 'chat', h.id, case when h.kind = 'channel' then h.name end, m.thread_id, m.id, false, m.body
      from chat_reactions r join chat_messages m on m.id = r.message_id join chat_channels h on h.id = m.channel_id
      where p_what in ('all','reactions') and h.org_id = p_org and m.author_id = me and r.user_id <> me
        and m.deleted_at is null and chat_role(h.id) >= 1
  ) x
  where p_before is null or x.at < p_before
  order by x.at desc limit 50;
end; $$;

-- How many of them are new, for the menu. Whoever never looked starts with the last week.
create function public.support_mentions_new(p_org uuid)
returns integer language sql security definer stable set search_path = public as $$
  select count(*)::int from support_mentions(p_org) x
    where x.at > coalesce((select looked_at from support_looked where org_id = p_org and user_id = auth.uid()), now() - interval '7 days');
$$;

-- Says when they looked before, to show what's new since.
create function public.look_at_support_mentions(p_org uuid)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare v timestamptz;
begin
  if can_support(p_org) is not true then raise exception 'You don''t have access to do that.' using errcode = '42501'; end if;
  select looked_at into v from support_looked where org_id = p_org and user_id = auth.uid();
  insert into support_looked (org_id, user_id, looked_at) values (p_org, auth.uid(), clock_timestamp())
    on conflict (org_id, user_id) do update set looked_at = excluded.looked_at;
  return coalesce(v, now() - interval '7 days');
end; $$;

revoke execute on function public.react_to_support(uuid, text, boolean), public.support_mentions(uuid, text, timestamptz),
  public.support_mentions_new(uuid), public.look_at_support_mentions(uuid) from public, anon;
grant execute on function public.react_to_support(uuid, text, boolean), public.support_mentions(uuid, text, timestamptz),
  public.support_mentions_new(uuid), public.look_at_support_mentions(uuid) to authenticated;

commit;
