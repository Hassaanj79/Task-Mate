-- Saved replies become macros: besides their text they can do things, such as
-- adding a tag or closing the conversation once the answer is sent.
begin;

-- [{"type": "tag" | "untag", "value"}, {"type": "priority", "value"}, {"type": "assign", "to": me | owner | nobody | id},
--  {"type": "note", "text"}, {"type": "snooze", "hours"}, {"type": "close"}]
create function public.support_macro_ok(p_actions jsonb)
returns boolean language plpgsql immutable
set search_path = public as $$
declare r jsonb; v text; v_ends integer := 0;
begin
  if jsonb_typeof(p_actions) is distinct from 'array' then return false; end if;
  if jsonb_array_length(p_actions) > 20 or octet_length(p_actions::text) > 20000 then return false; end if;
  for r in select * from jsonb_array_elements(p_actions) loop
    v := btrim(coalesce(r->>'value', r->>'to', r->>'text', ''));
    if (case r->>'type'
      when 'tag' then char_length(v) between 1 and 40
      when 'untag' then char_length(v) between 1 and 40
      when 'priority' then v in ('low','normal','high','urgent')
      when 'assign' then v in ('me','owner','nobody') or v ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      when 'note' then char_length(v) between 1 and 2000
      when 'snooze' then case when coalesce(r->>'hours', '') ~ '^[0-9]{1,4}$' then (r->>'hours')::int between 1 and 8760 else false end
      when 'close' then true end) is not true then return false; end if;
    if r->>'type' in ('snooze','close') then v_ends := v_ends + 1; end if;
  end loop;
  return v_ends <= 1;
end; $$;
revoke execute on function public.support_macro_ok(jsonb) from public, anon;
grant  execute on function public.support_macro_ok(jsonb) to authenticated;

alter table public.support_replies add column actions jsonb not null default '[]';
alter table public.support_replies add constraint support_replies_actions_check check (support_macro_ok(actions));
-- With something to do, a macro needs no text.
alter table public.support_replies drop constraint support_replies_body_check;
alter table public.support_replies add constraint support_replies_body_check
  check (char_length(body) <= 5000 and (btrim(body) <> '' or actions <> '[]'));
grant insert (actions), update (actions) on public.support_replies to authenticated;

-- An answer or a note, and what is to be done with it: all of it or nothing.
-- Without text or files only the actions are done.
create function public.send_support_macro(p_conversation uuid, p_id uuid, p_body text, p_actions jsonb, p_note boolean default false,
  p_mentions uuid[] default '{}', p_files jsonb default '[]')
returns void language plpgsql security definer
set search_path = public as $$
declare
  c      support_conversations%rowtype;
  r      jsonb;
  v_to   uuid;
  v_tags text[];
begin
  c := need_support(p_conversation);
  if support_macro_ok(p_actions) is not true then raise exception 'One of the actions isn''t complete.' using errcode = 'P0001'; end if;
  -- Sent twice, after a lost answer.
  if exists (select 1 from support_messages where id = p_id and conversation_id = c.id and author_id = auth.uid()) then return; end if;
  if btrim(coalesce(p_body, ''), E' \n\r\t') <> '' or coalesce(p_files, '[]') <> '[]' then
    perform reply_support(c.id, p_id, p_body, p_note, p_mentions, p_files);
  end if;
  -- What takes it off the list comes last.
  for r in select x from jsonb_array_elements(p_actions) with ordinality t(x, i) order by x->>'type' in ('snooze','close'), i loop
    select * into c from support_conversations where id = c.id;
    case r->>'type'
      when 'tag' then
        v_tags := c.tags || lower(btrim(r->>'value'));
        if not v_tags <@ c.tags then perform tag_support(c.id, v_tags); end if;
      when 'untag' then
        if lower(btrim(r->>'value')) = any(c.tags) then perform tag_support(c.id, array_remove(c.tags, lower(btrim(r->>'value')))); end if;
      when 'priority' then
        perform prioritize_support(c.id, r->>'value');
      when 'assign' then
        v_to := case r->>'to' when 'me' then auth.uid() when 'nobody' then null
          when 'owner' then (select coalesce(ct.owner_id, co.owner_id) from support_visitors v join crm_contacts ct on ct.id = v.contact_id
                               left join crm_companies co on co.id = ct.company_id where v.id = c.visitor_id)
          else (r->>'to')::uuid end;
        -- Someone who left since the macro was made is no reason not to send it.
        if r->>'to' = 'nobody' or exists (select 1 from organization_members m where m.org_id = c.org_id and m.user_id = v_to and m.role <> 'guest') then
          perform assign_support(c.id, v_to);
        end if;
      when 'note' then
        perform reply_support(c.id, gen_random_uuid(), r->>'text', true);
      when 'snooze' then
        perform set_support_status(c.id, 'snoozed', now() + make_interval(hours => (r->>'hours')::int));
      when 'close' then
        perform set_support_status(c.id, 'closed');
    end case;
  end loop;
end; $$;
revoke execute on function public.send_support_macro(uuid, uuid, text, jsonb, boolean, uuid[], jsonb) from public, anon;
grant  execute on function public.send_support_macro(uuid, uuid, text, jsonb, boolean, uuid[], jsonb) to authenticated;

commit;
