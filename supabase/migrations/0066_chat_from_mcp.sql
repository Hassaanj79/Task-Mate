-- ============================================================
-- Sending team chat messages through MCP, such as from Claude. Requires 0037
-- and 0045. Safe to apply before or after deploying the matching app version.
-- Run it once, as a whole.
--
-- A connection that may make changes can see the names of the channels its
-- person sees, and send as that person. It still can't read what anyone wrote,
-- and the REST API still has nothing of chat.
-- ============================================================
begin;

-- Whether this is an MCP connection to this workspace that may make changes.
create function public.mcp_may_chat(p_org uuid)
returns boolean language sql stable security definer
set search_path = public as $$
  select coalesce(auth.jwt()->>'via' = 'mcp', false) and exists (
    select 1 from api_keys k join organization_members m on m.org_id = k.org_id and m.user_id = k.created_by
      where k.id::text = auth.jwt()->>'api_key' and k.org_id = p_org and k.created_by = auth.uid()
        and k.can_write and m.role <> 'guest');
$$;

create function public.mcp_chat_channels(p_org uuid)
returns table (id uuid, name text, topic text, is_private boolean, joined boolean)
language sql stable security definer
set search_path = public as $$
  select c.id, c.name, c.topic, c.is_private, chat_role_of(c.id, auth.uid()) = 2
  from chat_channels c
  where c.org_id = p_org and c.kind = 'channel' and c.archived_at is null
    and mcp_may_chat(p_org) and chat_role_of(c.id, auth.uid()) >= 1
  order by c.name;
$$;

-- To a channel, or to people in a direct message. Returns where it went.
create function public.mcp_send_chat(
  p_org uuid, p_id uuid, p_body text, p_channel uuid default null, p_people uuid[] default null,
  p_mentions uuid[] default '{}', p_all boolean default false
)
returns uuid language plpgsql security definer
set search_path = public as $$
declare
  v_claims  text := current_setting('request.jwt.claims', true);
  v_channel uuid := p_channel;
begin
  if not mcp_may_chat(p_org) then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
  if (p_channel is null) = (coalesce(cardinality(p_people), 0) = 0) then
    raise exception 'Choose a channel or people' using errcode = 'P0001';
  end if;
  if p_channel is not null then
    -- One they can't see is as good as not there.
    if not exists (select 1 from chat_channels c where c.id = p_channel and c.org_id = p_org and chat_role_of(c.id, auth.uid()) >= 1) then
      raise exception 'There is no such channel' using errcode = 'P0001';
    elsif chat_role_of(p_channel, auth.uid()) < 2 then
      raise exception 'Join this channel in the app first' using errcode = 'P0001';
    end if;
  end if;
  -- From here on as the person in the app, as for messages sent later (0045):
  -- the same function, with the same rules.
  perform set_config('request.jwt.claims', json_build_object('sub', auth.uid(), 'role', 'authenticated')::text, true);
  if v_channel is null then v_channel := open_chat_dm(p_org, p_people); end if;
  perform send_chat_message(v_channel, p_id, p_body, null, p_mentions, p_all);
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  return v_channel;
end; $$;

revoke execute on function public.mcp_may_chat(uuid), public.mcp_chat_channels(uuid),
  public.mcp_send_chat(uuid, uuid, text, uuid, uuid[], uuid[], boolean) from public, anon, authenticated;
grant execute on function public.mcp_chat_channels(uuid),
  public.mcp_send_chat(uuid, uuid, text, uuid, uuid[], uuid[], boolean) to authenticated;

commit;
