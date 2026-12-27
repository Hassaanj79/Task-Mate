-- Merging: someone opened several chats about one thing, and the team makes one
-- of them. The messages come together in the order they were written.
begin;

-- What went into another one. Its old address, in emails, tasks and open
-- windows, leads to where it went.
create table public.support_merged (
  id        uuid primary key,
  into_id   uuid not null references public.support_conversations(id) on delete cascade,
  org_id    uuid not null references public.organizations(id) on delete cascade,
  merged_by uuid references public.profiles(id) on delete set null,
  merged_at timestamptz not null default now()
);
create index support_merged_into_idx on public.support_merged(into_id);
create index support_merged_org_idx on public.support_merged(org_id);
alter table public.support_merged enable row level security;
create policy "support: read" on public.support_merged for select to authenticated using (can_support(org_id));
revoke all on public.support_merged from anon, authenticated;
grant select on public.support_merged to authenticated;

create function public.support_now(p_conversation uuid)
returns uuid language sql stable
set search_path = public as $$
  select coalesce((select into_id from support_merged where id = p_conversation), p_conversation);
$$;
revoke execute on function public.support_now(uuid) from public, anon, authenticated;

-- Only chats of one visitor: the same browser, or the same signed-in customer.
-- They see all of those already. An address alone is typed by anyone, and
-- merging on the strength of it could show someone else's messages.
create function public.merge_support(p_conversation uuid, p_others uuid[])
returns uuid language plpgsql security definer
set search_path = public as $$
declare
  c        support_conversations%rowtype;
  a        record;
  l        support_conversations%rowtype;
  v_from   uuid[];
  v_all    uuid[];
  v_ids    uuid[];
  v_base   bigint;
  v_n      bigint;
  v_read   bigint;
  v_mailed bigint;
begin
  select * into c from support_conversations where id = support_now(p_conversation);
  if c.id is null or can_support(c.org_id) is not true then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
  -- As when they write: first the visitor, then the conversations.
  perform 1 from support_visitors where id = c.visitor_id for update;
  c := need_support(p_conversation);
  v_from := array(select distinct support_now(x) from unnest(p_others) x where support_now(x) <> c.id);
  if cardinality(v_from) = 0 then return c.id; end if;
  if cardinality(v_from) > 50 then raise exception 'Merge up to 50 chats at once.' using errcode = 'P0001'; end if;
  perform 1 from support_conversations where id = any(v_from) order by id for update;
  if (select count(*) from support_conversations where id = any(v_from) and org_id = c.org_id and visitor_id = c.visitor_id) <> cardinality(v_from) then
    raise exception 'Only chats from the same browser, or of the same signed-in customer, can be merged.' using errcode = 'P0001';
  end if;
  v_all := v_from || c.id;

  -- Numbered anew, after all numbers in use, in the order they were written.
  v_ids := array(select id from support_messages where conversation_id = any(v_all) order by created_at, conversation_id, seq);
  v_n := cardinality(v_ids);
  select max(last_seq) into v_base from support_conversations where id = any(v_all);
  -- Read, or emailed, up to the first that wasn't: rather twice than never.
  select coalesce(min(o.n) filter (where m.kind in ('team','auto') and m.seq > x.visitor_read) - 1, v_n) + v_base,
         coalesce(min(o.n) filter (where m.kind = 'team' and m.seq > greatest(x.visitor_read, x.emailed_seq)) - 1, v_n) + v_base
    into v_read, v_mailed
    from unnest(v_ids) with ordinality o(id, n) join support_messages m on m.id = o.id join support_conversations x on x.id = m.conversation_id;
  insert into support_reads (conversation_id, user_id, last_read)
    select c.id, u.user_id, v_base + coalesce(min(o.n) filter (where m.kind = 'visitor' and m.seq > coalesce(r.last_read, 0)) - 1, v_n)
      from (select distinct user_id from support_reads where conversation_id = any(v_all)) u
        cross join unnest(v_ids) with ordinality o(id, n) join support_messages m on m.id = o.id
        left join support_reads r on r.conversation_id = m.conversation_id and r.user_id = u.user_id
      group by u.user_id
    on conflict (conversation_id, user_id) do update set last_read = excluded.last_read;
  update support_messages m set conversation_id = c.id, seq = v_base + o.n from unnest(v_ids) with ordinality o(id, n) where m.id = o.id;

  select bool_or(status = 'open') as open, bool_or(status = 'snoozed') as snoozed, min(snoozed_until) as until, min(waiting_since) as waiting,
      min(created_at) as created, min(first_reply_at) as replied, max(team_emailed_at) as emailed,
      (array_agg(first_reply_by order by first_reply_at) filter (where first_reply_at is not null))[1] as replied_by,
      (array_agg(assignee_id order by last_message_at desc) filter (where assignee_id is not null))[1] as who,
      (array_agg(priority order by array_position(array['urgent','high','normal','low'], priority)))[1] as priority,
      (array_agg(rating order by last_message_at desc) filter (where rating is not null))[1] as rating,
      (array_agg(rating_text order by last_message_at desc) filter (where rating is not null))[1] as rating_text
    into a from support_conversations where id = any(v_all);
  select * into l from support_conversations where id = any(v_all) order by last_message_at desc, id limit 1;
  -- Workflows aren't set off by it.
  perform set_config('app.support_flow', 'on', true);
  update support_conversations set
      status = case when a.open then 'open' when a.snoozed then 'snoozed' else 'closed' end,
      snoozed_until = case when not a.open and a.snoozed then a.until end,
      closed_at = case when not a.open and not a.snoozed then closed_at end, closed_by = case when not a.open and not a.snoozed then closed_by end,
      waiting_since = case when a.open or a.snoozed then a.waiting end,
      assignee_id = coalesce(assignee_id, a.who), priority = a.priority,
      tags = array(select distinct t from support_conversations x, unnest(x.tags) t where x.id = any(v_all) order by 1 limit 20),
      created_at = a.created, first_reply_at = a.replied, first_reply_by = a.replied_by, team_emailed_at = a.emailed,
      rating_text = case when rating is null then a.rating_text else rating_text end, rating = coalesce(rating, a.rating),
      last_message_at = l.last_message_at, last_text = l.last_text, last_from = l.last_from,
      last_seq = v_base + v_n, visitor_read = v_read, emailed_seq = v_mailed
    where id = c.id;
  perform set_config('app.support_flow', '', true);

  -- What else is about them comes along. What workflows still wait for in the
  -- others doesn't: the customer would get it twice.
  insert into support_handling as h (conversation_id, user_id, hour, seconds)
    select c.id, user_id, hour, sum(seconds) from support_handling where conversation_id = any(v_from) group by user_id, hour
    on conflict (conversation_id, user_id, hour) do update set seconds = h.seconds + excluded.seconds;
  update support_online set conversation_id = c.id where conversation_id = any(v_from);
  update support_workflow_runs set conversation_id = c.id where conversation_id = any(v_from);
  update notifications set support_conversation_id = c.id where support_conversation_id = any(v_from);
  insert into support_tasks (conversation_id, task_id, org_id, created_by, created_at)
    select distinct on (task_id) c.id, task_id, org_id, created_by, created_at from support_tasks where conversation_id = any(v_from) order by task_id, created_at
    on conflict do nothing;
  update support_merged set into_id = c.id where into_id = any(v_from);
  insert into support_merged (id, into_id, org_id, merged_by) select x, c.id, c.org_id, auth.uid() from unnest(v_from) x;
  delete from support_conversations where id = any(v_from);

  perform support_event(c.id, 'merged ' || cardinality(v_from));
  select * into c from support_conversations where id = c.id;
  perform support_tell(c, true);
  return c.id;
end; $$;
revoke execute on function public.merge_support(uuid, uuid[]) from public, anon;
grant  execute on function public.merge_support(uuid, uuid[]) to authenticated;

-- The rest as it was, but it follows a merged conversation to where it went.
create or replace function public.need_support(p_conversation uuid)
returns public.support_conversations language plpgsql
set search_path = public as $$
declare c support_conversations%rowtype;
begin
  select * into c from support_conversations where id = support_now(p_conversation) for update;
  -- Merged while this waited for it.
  if c.id is null then select * into c from support_conversations where id = support_now(p_conversation) for update; end if;
  if c.id is null or not can_support(c.org_id) then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
  return c;
end; $$;

create or replace function public.read_support(p_conversation uuid, p_seq bigint, p_back boolean default false)
returns void language plpgsql security definer
set search_path = public as $$
declare c support_conversations%rowtype;
begin
  select * into c from support_conversations where id = support_now(p_conversation);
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
  p_conversation := support_now(p_conversation);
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
    elsif p_prompt is not null then
      -- What they saw before they wrote anything.
      perform support_flow_opened(c.id, p_prompt);
    end if;
  elsif c.status = 'closed' then
    perform support_event(c.id, 'reopened');
  end if;
  if v_new and s.assign = 'turns' then
    -- To whoever is online: the one with the fewest open ones, then the one who got
    -- one longest ago. With nobody there it waits in the team's inbox.
    select u into v_who from support_team(s.id) u where support_is_on(s.org_id, u)
      order by (select count(*) from support_conversations x where x.org_id = s.org_id and x.assignee_id = u and x.status = 'open'),
               (select max(x.created_at) from support_conversations x where x.org_id = s.org_id and x.assignee_id = u) nulls first, u limit 1;
  elsif c.assignee_id is not null and not support_is_on(s.org_id, c.assignee_id)
      and coalesce((select o.reassign from support_choices o where o.org_id = s.org_id and o.user_id = c.assignee_id), s.reassign) then
    -- They wrote again while whoever has it is offline: anyone can pick it up.
    update support_conversations set assignee_id = null where id = c.id;
    perform support_event(c.id, 'offline <@' || c.assignee_id || '>');
  end if;

  perform support_add(c.id, p_id, 'visitor', null, v_body, '{}', v_files);
  update support_conversations set status = 'open', snoozed_until = null, closed_at = null, closed_by = null,
      assignee_id = coalesce(assignee_id, v_who), last_message_at = clock_timestamp(), last_from = 'visitor', last_text = support_snippet(v_body, v_files),
      waiting_since = coalesce(waiting_since, clock_timestamp()), visitor_read = last_seq
    where id = c.id returning * into c;
  delete from support_uploads where path in (select f->>'path' from jsonb_array_elements(v_files) f);
  if v_new then perform support_match(v.id); end if;
  perform support_flow_chosen(c.id, v_body);
  if v_new then
    perform support_flow(c.id, 'started');
  end if;
  perform support_flow(c.id, 'message');
  -- Workflows may have given it to someone, or closed it.
  select * into c from support_conversations where id = c.id;
  if c.status = 'open' then perform support_notify(c, case when c.assignee_id is not null then array[c.assignee_id] else array(select support_team(s.id)) end,
    'support', null, left(support_called(v), 100) || E'\n' || c.last_text); end if;
  perform support_tell(c, true);
  return support_my_list(v);
end; $$;

create or replace function public.support_read_mine(p_key text, p_conversation uuid, p_after bigint default 0)
returns jsonb language plpgsql security definer
set search_path = public as $$
declare v support_visitors%rowtype; c support_conversations%rowtype;
begin
  v := support_visitor_of(p_key);
  select * into c from support_conversations where id = support_now(p_conversation) and visitor_id = v.id;
  if c.id is null then return null; end if;
  if v.last_seen < now() - interval '1 minute' then update support_visitors set last_seen = now() where id = v.id; end if;
  -- The id is another one than asked for when it was merged.
  return jsonb_build_object('id', c.id,
    'status', case when c.status = 'closed' then 'closed' else 'open' end, 'rating', c.rating,
    -- How far the team has read.
    'seen', coalesce((select max(last_read) from support_reads where conversation_id = c.id), 0),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'seq', m.seq, 'kind', m.kind, 'body', m.body, 'files', m.files, 'choices', m.choices,
          'created_at', m.created_at, 'author', case when m.kind <> 'visitor' then support_face(m.author_id) end) order by m.seq), '[]')
      from (select * from support_messages where conversation_id = c.id and kind in ('visitor','team','auto') and seq > p_after
            order by seq desc limit 300) m));
end; $$;

create or replace function public.support_seen(p_key text, p_conversation uuid, p_seq bigint)
returns void language plpgsql security definer
set search_path = public as $$
declare v support_visitors%rowtype; c support_conversations%rowtype;
begin
  v := support_visitor_of(p_key);
  update support_conversations set visitor_read = least(p_seq, last_seq) where id = support_now(p_conversation) and visitor_id = v.id and visitor_read < p_seq
    returning * into c;
  if c.id is not null then perform support_tell(c, false); end if;
end; $$;

create or replace function public.support_rate(p_key text, p_conversation uuid, p_rating integer, p_text text default null)
returns void language plpgsql security definer
set search_path = public as $$
declare v support_visitors%rowtype; c support_conversations%rowtype;
begin
  v := support_visitor_of(p_key);
  select * into c from support_conversations where id = support_now(p_conversation) and visitor_id = v.id for update;
  if c.id is null or c.first_reply_at is null or p_rating not between 1 and 5 then
    raise exception 'This conversation can''t be rated.' using errcode = 'P0001';
  end if;
  update support_conversations set rating = p_rating, rating_text = coalesce(nullif(left(btrim(p_text), 1000), ''), rating_text) where id = c.id returning * into c;
  perform support_tell(c, false);
end; $$;

commit;
