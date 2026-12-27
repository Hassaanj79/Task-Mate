-- Support: everyone chooses for themselves whether replies to their conversations go to
-- the team's inbox while they're offline. Until they do, the website's setting counts.
begin;

create table public.support_choices (
  org_id   uuid not null references public.organizations(id) on delete cascade,
  user_id  uuid not null references public.profiles(id) on delete cascade,
  reassign boolean not null,
  primary key (org_id, user_id)
);
create index support_choices_user_idx on public.support_choices(user_id);
alter table public.support_choices enable row level security;
revoke all on public.support_choices from anon, authenticated;
grant select, insert, update on public.support_choices to authenticated;
create policy support_choices_select on public.support_choices for select to authenticated
  using (user_id = (select auth.uid()) and public.can_support(org_id));
create policy support_choices_insert on public.support_choices for insert to authenticated
  with check (user_id = (select auth.uid()) and public.can_support(org_id));
create policy support_choices_update on public.support_choices for update to authenticated
  using (user_id = (select auth.uid()) and public.can_support(org_id))
  with check (user_id = (select auth.uid()) and public.can_support(org_id));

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
  perform support_notify(c, case when c.assignee_id is not null then array[c.assignee_id] else array(select support_team(s.id)) end,
    'support', null, left(support_called(v), 100) || E'\n' || c.last_text);
  perform support_tell(c, true);
  return support_my_list(v);
end; $$;

commit;
