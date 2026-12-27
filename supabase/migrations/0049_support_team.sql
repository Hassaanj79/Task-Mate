-- Support: who is online, a team inbox to pick from, and how each person does.
--   * New conversations go to someone online; with nobody there they wait in the
--     team's inbox until someone takes or answers them.
--   * How long people work on a conversation, measured while it's in front of them.
--   * Numbers per person. Owners and admins see everyone's, others their own.
begin;

-- ------------------------------------------------------------
-- 1. Who is there, and what they work on
-- ------------------------------------------------------------
create table public.support_online (
  org_id          uuid not null references public.organizations(id) on delete cascade,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  seen_at         timestamptz not null default now(),
  -- The conversation in front of them, and since when that isn't counted yet.
  conversation_id uuid references public.support_conversations(id) on delete set null,
  counted_at      timestamptz,
  primary key (org_id, user_id)
);
create index support_online_user_idx on public.support_online(user_id);
create index support_online_conversation_idx on public.support_online(conversation_id);

-- Seconds of work, by the hour.
create table public.support_handling (
  conversation_id uuid not null references public.support_conversations(id) on delete cascade,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  hour            timestamptz not null,
  seconds         real not null default 0,
  primary key (conversation_id, user_id, hour)
);
create index support_handling_user_idx on public.support_handling(user_id);

alter table public.support_online enable row level security;
alter table public.support_handling enable row level security;
revoke all on public.support_online, public.support_handling from anon, authenticated;

-- Said once a minute by the app wherever it's open. p_working: they are looking at
-- p_conversation right now (said twice a minute), or just stopped (null).
create function public.support_here(p_org uuid, p_working boolean default false, p_conversation uuid default null)
returns void language plpgsql security definer
set search_path = public as $$
declare o support_online%rowtype; v_seconds real;
begin
  if not can_support(p_org) then raise exception 'You don''t have access to do that.' using errcode = '42501'; end if;
  insert into support_online (org_id, user_id) values (p_org, auth.uid()) on conflict do nothing;
  select * into o from support_online where org_id = p_org and user_id = auth.uid() for update;
  if not p_working then
    update support_online set seen_at = now() where org_id = p_org and user_id = auth.uid();
    return;
  end if;
  -- By the clock here, so it can't be made up. After a longer silence nobody knows.
  v_seconds := extract(epoch from now() - o.counted_at);
  if o.conversation_id is not null and v_seconds > 0 and v_seconds <= 45 then
    insert into support_handling as h values (o.conversation_id, auth.uid(), date_trunc('hour', now()), v_seconds)
      on conflict (conversation_id, user_id, hour) do update set seconds = h.seconds + excluded.seconds;
  end if;
  update support_online set seen_at = now(), counted_at = now(),
      conversation_id = (select id from support_conversations where id = p_conversation and org_id = p_org)
    where org_id = p_org and user_id = auth.uid();
end; $$;

create function public.support_is_on(p_org uuid, p_user uuid)
returns boolean language sql stable
set search_path = public as $$
  select exists (select 1 from support_online o where o.org_id = p_org and o.user_id = p_user and o.seen_at > now() - interval '3 minutes')
     and not exists (select 1 from support_away a where a.org_id = p_org and a.user_id = p_user);
$$;
revoke execute on function public.support_is_on(uuid, uuid) from public, anon, authenticated;

-- ------------------------------------------------------------
-- 2. The team's inbox
-- ------------------------------------------------------------
create or replace function public.support_send(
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
  elsif c.status = 'closed' then
    perform support_event(c.id, 'reopened');
  end if;
  -- To whoever is online: the one with the fewest open ones, then the one who got
  -- one longest ago. With nobody there it waits in the team's inbox. So does one
  -- that is opened again when whoever had it isn't there.
  if s.assign = 'turns' and (v_new or (c.status = 'closed' and not coalesce(support_is_on(s.org_id, c.assignee_id), false))) then
    if not v_new then update support_conversations set assignee_id = null where id = c.id; end if;
    select u into v_who from support_team(s.id) u where support_is_on(s.org_id, u)
      order by (select count(*) from support_conversations x where x.org_id = s.org_id and x.assignee_id = u and x.status = 'open'),
               (select max(x.created_at) from support_conversations x where x.org_id = s.org_id and x.assignee_id = u) nulls first, u limit 1;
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

-- Two people can't take the same one.
create function public.take_support(p_conversation uuid)
returns void language plpgsql security definer
set search_path = public as $$
declare c support_conversations%rowtype;
begin
  c := need_support(p_conversation);
  if c.assignee_id = auth.uid() then return; end if;
  if c.assignee_id is not null then
    raise exception '% took it already.', coalesce((select nullif(btrim(full_name), '') from profiles where id = c.assignee_id), 'Someone') using errcode = 'P0001';
  end if;
  update support_conversations set assignee_id = auth.uid() where id = c.id returning * into c;
  perform support_event(c.id, 'took');
  perform support_tell(c, false);
end; $$;

-- ------------------------------------------------------------
-- 3. How each person does
-- ------------------------------------------------------------
-- Seconds between two moments that fall in the opening hours (support_sites.hours).
create function public.support_open_seconds(p_hours jsonb, p_from timestamptz, p_to timestamptz)
returns double precision language plpgsql stable
set search_path = public as $$
declare v_zone text := coalesce(p_hours->>'tz', 'UTC'); v double precision := 0; d date; h jsonb; a timestamptz; b timestamptz;
begin
  if p_to is null or p_from is null then return null; end if;
  if p_hours is null then return greatest(extract(epoch from p_to - p_from), 0); end if;
  -- From the day before: its hours may go past midnight.
  d := greatest((p_from at time zone v_zone)::date - 1, (p_to at time zone v_zone)::date - 400);
  while d <= (p_to at time zone v_zone)::date loop
    h := p_hours->'days'->(extract(dow from d)::int::text);
    if jsonb_typeof(h) = 'array' then
      a := (d + (h->>0)::time) at time zone v_zone;
      b := (d + (h->>1)::time + case when (h->>1)::time <= (h->>0)::time then interval '1 day' else interval '0' end) at time zone v_zone;
      v := v + greatest(extract(epoch from least(b, p_to) - greatest(a, p_from)), 0);
    end if;
    d := d + 1;
  end loop;
  return v;
exception when invalid_parameter_value or invalid_datetime_format or datetime_field_overflow then
  return greatest(extract(epoch from p_to - p_from), 0);
end; $$;
revoke execute on function public.support_open_seconds(jsonb, timestamptz, timestamptz) from public, anon, authenticated;

-- One row for everyone together (id null) and one per person. Everything counts on
-- the day it was done. p_hours: count only waiting within the opening hours.
create function public.support_performance(p_org uuid, p_from date, p_to date, p_zone text default 'UTC', p_site uuid default null,
  p_hours boolean default true, p_target integer default 300)
returns jsonb language plpgsql security definer stable
set search_path = public as $$
declare v_from timestamptz; v_to timestamptz; v_all boolean := can_run_support(p_org);
begin
  if not can_support(p_org) then raise exception 'You don''t have access to do that.' using errcode = '42501'; end if;
  if p_to < p_from or p_to - p_from > 400 then raise exception 'Choose up to a year.' using errcode = 'P0001'; end if;
  v_from := p_from::timestamp at time zone p_zone;
  v_to := (p_to + 1)::timestamp at time zone p_zone;
  return (with
    c as (
      select x.*, case when p_hours then s.hours end as open_hours from support_conversations x join support_sites s on s.id = x.site_id
        where x.org_id = p_org and (p_site is null or x.site_id = p_site)
          and (x.id in (select conversation_id from support_messages where org_id = p_org and created_at >= v_from and created_at < v_to)
               or x.id in (select h.conversation_id from support_handling h where h.hour >= v_from and h.hour < v_to))),
    m as (
      select x.conversation_id, x.kind, x.author_id, x.body, x.created_at, x.seq, c.open_hours,
             -- A turn ends with an answer, or when someone closes it.
             count(*) filter (where x.kind = 'team' or (x.kind = 'event' and x.body = 'closed'))
               over (partition by x.conversation_id order by x.seq rows between unbounded preceding and 1 preceding) as turn
        from support_messages x join c on c.id = x.conversation_id),
    asked as (select conversation_id, coalesce(turn, 0) as turn, min(created_at) as at from m where kind = 'visitor' group by 1, 2),
    replies as (
      select m.author_id as id, support_open_seconds(m.open_hours, a.at, m.created_at) as secs
        from m join asked a on a.conversation_id = m.conversation_id and a.turn = coalesce(m.turn, 0) and a.at <= m.created_at
        where m.kind = 'team' and m.author_id is not null and m.created_at >= v_from and m.created_at < v_to),
    firsts as (
      select first_reply_by as id, support_open_seconds(open_hours, created_at, first_reply_at) as secs
        from c where first_reply_by is not null and first_reply_at >= v_from and first_reply_at < v_to),
    closes as (
      select closed_by as id, support_open_seconds(open_hours, created_at, closed_at) as secs
        from c where status = 'closed' and closed_by is not null and closed_at >= v_from and closed_at < v_to),
    done as (
      select author_id as id, conversation_id, count(*) filter (where kind = 'team') as sent, count(*) filter (where kind = 'event' and body = 'took') as took
        from m where author_id is not null and created_at >= v_from and created_at < v_to and (kind in ('team','note') or body in ('took','closed'))
        group by 1, 2),
    -- Only of conversations they did something in: a look isn't work.
    worked as (
      select d.id, d.conversation_id, sum(h.seconds) as secs from done d
        join support_handling h on h.conversation_id = d.conversation_id and h.user_id = d.id and h.hour >= v_from and h.hour < v_to
        group by 1, 2),
    rated as (
      select assignee_id as id, rating from c
        where rating is not null and assignee_id is not null and coalesce(closed_at, last_message_at) >= v_from and coalesce(closed_at, last_message_at) < v_to),
    who as (select null::uuid as id union select id from done union select id from closes union select id from firsts union select id from rated)
    select coalesce(jsonb_agg(jsonb_build_object('id', w.id,
        'sent', (select coalesce(sum(sent), 0) from done x where w.id is null or x.id = w.id),
        'conversations', (select count(distinct conversation_id) from done x where w.id is null or x.id = w.id),
        'took', (select coalesce(sum(took), 0) from done x where w.id is null or x.id = w.id),
        'first', (select jsonb_build_object('n', count(*), 'avg', avg(secs), 'mid', percentile_cont(0.5) within group (order by secs)) from firsts x where w.id is null or x.id = w.id),
        'reply', (select jsonb_build_object('n', count(*), 'avg', avg(secs), 'mid', percentile_cont(0.5) within group (order by secs)) from replies x where w.id is null or x.id = w.id),
        'in_time', (select count(*) from replies x where (w.id is null or x.id = w.id) and secs <= p_target),
        'handling', (select jsonb_build_object('n', count(*), 'avg', avg(secs), 'mid', percentile_cont(0.5) within group (order by secs))
            from (select sum(secs) as secs from worked x where w.id is null or x.id = w.id group by conversation_id) t),
        'close', (select jsonb_build_object('n', count(*), 'avg', avg(secs), 'mid', percentile_cont(0.5) within group (order by secs)) from closes x where w.id is null or x.id = w.id),
        'rating', (select round(avg(rating), 2) from rated x where w.id is null or x.id = w.id),
        'rated', (select count(*) from rated x where w.id is null or x.id = w.id))), '[]')
      from who w where w.id is null or v_all or w.id = auth.uid());
end; $$;

do $$
declare f text;
begin
  foreach f in array array['support_here(uuid, boolean, uuid)', 'take_support(uuid)', 'support_performance(uuid, date, date, text, uuid, boolean, integer)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

commit;
