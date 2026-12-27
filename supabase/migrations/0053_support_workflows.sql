-- Support: how urgent a conversation is, the CRM's contact found by itself, and
-- workflows: what happens without anyone doing it when a customer writes, waits,
-- rates, or a conversation closes.
begin;

-- ------------------------------------------------------------
-- 1. Priority
-- ------------------------------------------------------------
alter table public.support_conversations add column priority text not null default 'normal'
  check (priority in ('low','normal','high','urgent'));

create function public.prioritize_support(p_conversation uuid, p_priority text)
returns void language plpgsql security definer
set search_path = public as $$
declare c support_conversations%rowtype;
begin
  c := need_support(p_conversation);
  if p_priority is null or p_priority not in ('low','normal','high','urgent') then raise exception 'Choose a priority.' using errcode = 'P0001'; end if;
  if c.priority = p_priority then return; end if;
  update support_conversations set priority = p_priority where id = c.id returning * into c;
  perform support_event(c.id, 'priority ' || p_priority);
  perform support_tell(c, false);
end; $$;

-- The tags in use, most used first.
create function public.support_tags(p_org uuid)
returns text[] language sql security definer stable
set search_path = public as $$
  select coalesce(array_agg(t order by n desc, t), '{}') from (
    select t, count(*) as n from support_conversations c, unnest(c.tags) t where c.org_id = p_org and can_support(p_org)
      group by t order by n desc, t limit 100) x;
$$;

drop function public.support_inbox(uuid, text, text, uuid, text, timestamptz);
create function public.support_inbox(p_org uuid, p_view text, p_query text default null, p_site uuid default null,
  p_tag text default null, p_before timestamptz default null, p_priority text default null)
returns table (
  id uuid, site_id uuid, visitor_id uuid, status text, snoozed_until timestamptz, assignee_id uuid, tags text[], last_seq bigint,
  last_message_at timestamptz, last_text text, last_from text, waiting_since timestamptz, rating smallint, created_at timestamptz,
  name text, email text, last_seen timestamptz, country text, unread boolean, priority text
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
              and m.seq > coalesce((select r.last_read from support_reads r where r.conversation_id = c.id and r.user_id = auth.uid()), 0)),
      c.priority
    from support_conversations c join support_visitors v on v.id = c.visitor_id
    where c.org_id = p_org
      and case p_view when 'mine' then c.status = 'open' and c.assignee_id = auth.uid()
                      when 'unassigned' then c.status = 'open' and c.assignee_id is null
                      when 'all' then true else c.status = p_view end
      and (p_site is null or c.site_id = p_site)
      and (p_priority is null or c.priority = p_priority)
      and (p_tag is null or p_tag = any(c.tags))
      and (p_before is null or c.last_message_at < p_before)
      and (nullif(btrim(p_query), '') is null
           or strpos(lower(coalesce(v.name, '') || ' ' || coalesce(v.email, '')), lower(btrim(p_query))) > 0
           or (q is not null and exists (select 1 from support_messages m where m.conversation_id = c.id and m.kind <> 'event' and to_tsvector('simple', m.body) @@ q)))
    order by c.last_message_at desc limit 50;
end; $$;

-- ------------------------------------------------------------
-- 2. The contact in the CRM
-- ------------------------------------------------------------
-- "This isn't them" was said about this address: not matched again.
alter table public.support_visitors add column not_email text;
create index support_visitors_email_idx on public.support_visitors(org_id, lower(email)) where contact_id is null and email is not null;

create or replace function public.support_match(p_visitor uuid)
returns void language plpgsql
set search_path = public as $$
declare v support_visitors%rowtype;
begin
  select * into v from support_visitors where id = p_visitor;
  if v.email is null or v.contact_id is not null or v.not_email = lower(v.email) then return; end if;
  update support_visitors set contact_id = (select id from crm_contacts where org_id = v.org_id and lower(email) = lower(v.email))
    where id = v.id returning * into v;
  if v.contact_id is null and (select make_leads from support_sites where id = v.site_id)
     and exists (select 1 from support_conversations where visitor_id = v.id) then
    -- A lead that can't be made is no reason to lose the message.
    begin perform support_to_crm(v);
    exception when others then raise warning 'support_match: %', sqlerrm; end;
  end if;
end; $$;

create or replace function public.link_support_visitor(p_visitor uuid, p_contact uuid default null, p_unlink boolean default false)
returns uuid language plpgsql security definer
set search_path = public as $$
declare v support_visitors%rowtype;
begin
  select * into v from support_visitors where id = p_visitor for update;
  if v.id is null or not can_support(v.org_id) then raise exception 'You don''t have access to do that.' using errcode = '42501'; end if;
  if p_unlink then update support_visitors set contact_id = null, not_email = lower(email) where id = v.id; return null; end if;
  if p_contact is not null then
    if not exists (select 1 from crm_contacts where id = p_contact and org_id = v.org_id) then
      raise exception 'That contact isn''t there anymore.' using errcode = 'P0001';
    end if;
    update support_visitors set contact_id = p_contact, not_email = null where id = v.id;
    return p_contact;
  end if;
  v.contact_id := support_to_crm(v);
  if v.contact_id is null then raise exception 'There is no name or email address to go by yet.' using errcode = 'P0001'; end if;
  return v.contact_id;
end; $$;

-- A contact that comes later, or gets its address later, is found as well.
create function public.support_contact_came()
returns trigger language plpgsql security definer
set search_path = public as $$
begin
  if new.email is not null then
    update support_visitors set contact_id = new.id
      where org_id = new.org_id and lower(email) = lower(new.email) and contact_id is null and not_email is distinct from lower(new.email);
  end if;
  return null;
end; $$;
create trigger trg_support_contact_added after insert on public.crm_contacts
  for each row execute function public.support_contact_came();
create trigger trg_support_contact_email after update of email on public.crm_contacts
  for each row when (new.email is distinct from old.email) execute function public.support_contact_came();
update public.support_visitors v set contact_id = c.id from public.crm_contacts c
  where v.contact_id is null and c.org_id = v.org_id and lower(c.email) = lower(v.email);

-- ------------------------------------------------------------
-- 3. Workflows
-- ------------------------------------------------------------
create table public.support_workflows (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  -- null: for all websites.
  site_id    uuid,
  name       text not null check (char_length(btrim(name)) between 1 and 80 and name !~ E'\n'),
  -- started: a new conversation · message: each message of a customer · waiting: no
  -- answer for some minutes · closed · rated
  trigger    text not null check (trigger in ('started','message','waiting','closed','rated')),
  minutes    integer check (minutes between 1 and 10080),
  -- {"match": "all"|"any", "rules": [{"field", "op", "value"}]}
  conditions jsonb not null default '{"match":"all","rules":[]}',
  -- [{"type": "reply"|"note", "text"} · {"type": "priority"|"tag"|"untag", "value"} · {"type": "assign", "to"}
  --  · {"type": "tell", "who", "text"} · {"type": "close"}]
  steps      jsonb not null,
  -- One time per conversation.
  once       boolean not null default true,
  enabled    boolean not null default false,
  enabled_at timestamptz,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (trigger <> 'waiting' or minutes is not null),
  foreign key (org_id, site_id) references public.support_sites(org_id, id) on delete cascade
);
create index support_workflows_org_idx on public.support_workflows(org_id, trigger) where enabled;
create index support_workflows_site_idx on public.support_workflows(org_id, site_id);

create table public.support_workflow_runs (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references public.organizations(id) on delete cascade,
  workflow_id     uuid not null references public.support_workflows(id) on delete cascade,
  conversation_id uuid not null references public.support_conversations(id) on delete cascade,
  ok              boolean not null,
  -- What it did, or what went wrong.
  text            text not null,
  created_at      timestamptz not null default clock_timestamp()
);
create index support_workflow_runs_idx on public.support_workflow_runs(workflow_id, conversation_id, created_at);
create index support_workflow_runs_conversation_idx on public.support_workflow_runs(conversation_id);
create index support_workflow_runs_org_idx on public.support_workflow_runs(org_id, created_at);

alter table public.support_workflows enable row level security;
alter table public.support_workflow_runs enable row level security;
revoke all on public.support_workflows, public.support_workflow_runs from anon, authenticated;
grant select, delete on public.support_workflows to authenticated;
grant insert (org_id, site_id, name, trigger, minutes, conditions, steps, once, enabled),
      update (site_id, name, trigger, minutes, conditions, steps, once, enabled) on public.support_workflows to authenticated;
grant select on public.support_workflow_runs to authenticated;
create policy "support: admins" on public.support_workflows for all to authenticated
  using (can_run_support(org_id)) with check (can_run_support(org_id));
create policy "support: admins read" on public.support_workflow_runs for select to authenticated using (can_run_support(org_id));

create function public.support_workflow_check()
returns trigger language plpgsql
set search_path = public as $$
declare r jsonb; v text; ok boolean;
begin
  if jsonb_typeof(new.conditions->'rules') is distinct from 'array' or jsonb_array_length(new.conditions->'rules') > 20
     or coalesce(new.conditions->>'match', '') not in ('all','any') then
    raise exception 'Something is wrong with the conditions.' using errcode = 'P0001';
  end if;
  for r in select * from jsonb_array_elements(new.conditions->'rules') loop
    if coalesce(r->>'field', '') not in ('message','email','page','country','language','hours','online','returning','assigned','priority','tags','plan','status','kind','rating')
       or coalesce(r->>'op', '') not in ('is','is_not','contains','contains_not','known','unknown') or char_length(r->>'value') > 500
       or (r->>'op' not in ('known','unknown') and coalesce(btrim(r->>'value'), '') = '') then
      raise exception 'One of the conditions isn''t complete.' using errcode = 'P0001';
    end if;
  end loop;
  if jsonb_typeof(new.steps) is distinct from 'array' or jsonb_array_length(new.steps) not between 1 and 20 then
    raise exception 'A workflow needs 1 to 20 steps.' using errcode = 'P0001';
  end if;
  for r in select * from jsonb_array_elements(new.steps) loop
    v := btrim(coalesce(r->>'text', r->>'value', r->>'to', ''));
    ok := case r->>'type'
      when 'reply' then char_length(btrim(coalesce(r->>'text', ''))) between 1 and 2000
      when 'note' then char_length(btrim(coalesce(r->>'text', ''))) between 1 and 2000
      when 'priority' then v in ('low','normal','high','urgent')
      when 'tag' then char_length(v) between 1 and 40
      when 'untag' then char_length(v) between 1 and 40
      when 'assign' then v in ('online','owner','nobody') or v ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      when 'tell' then char_length(btrim(coalesce(r->>'text', ''))) between 1 and 200
        and (coalesce(r->>'who', '') in ('assignee','team','admins') or r->>'who' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
      when 'close' then true end;
    if ok is not true then raise exception 'One of the steps isn''t complete.' using errcode = 'P0001'; end if;
  end loop;
  if new.trigger <> 'waiting' then new.minutes := null; end if;
  -- Those who already waited when it's turned on or changed are left alone.
  if new.enabled and (tg_op = 'INSERT' or not old.enabled or (old.trigger, old.minutes) is distinct from (new.trigger, new.minutes)) then
    new.enabled_at := now();
  end if;
  return new;
end; $$;
create trigger trg_support_workflow before insert or update on public.support_workflows
  for each row execute function public.support_workflow_check();

-- The first of the sets that has one of the names, "getrepair_" in front or not.
create function public.support_fact(p_sets jsonb[], p_names text[])
returns text language sql immutable
set search_path = public as $$
  select nullif(btrim(e.x #>> '{}'), '') from unnest(p_sets) with ordinality s(j, a), unnest(p_names) with ordinality n(name, b),
      jsonb_each(case when jsonb_typeof(s.j) = 'object' then s.j else '{}' end) e(k, x)
    where regexp_replace(lower(e.k), '^getrepair_', '') = n.name and jsonb_typeof(e.x) in ('string','number') and btrim(e.x #>> '{}') <> ''
    order by a, b limit 1;
$$;

-- What the conditions look at. Same names for plan and status as lib/support/account.ts.
create function public.support_facts(c public.support_conversations)
returns jsonb language sql stable
set search_path = public as $$
  select jsonb_build_object(
      'message', (select m.body from support_messages m where m.conversation_id = c.id and m.kind = 'visitor' order by m.seq desc limit 1),
      'email', v.email, 'page', v.about->>'page', 'country', v.about->>'country', 'language', v.about->>'lang',
      'hours', case when s.hours is null or support_open_seconds(s.hours, now(), now() + interval '1 second') > 0 then 'open' else 'closed' end,
      'online', case when exists (select 1 from support_team(s.id) u where support_is_on(s.org_id, u)) then 'yes' else 'no' end,
      'returning', case when exists (select 1 from support_conversations x where x.visitor_id = v.id and x.id <> c.id) then 'yes' else 'no' end,
      'assigned', case when c.assignee_id is null then 'no' else 'yes' end,
      'priority', c.priority, 'tags', nullif(array_to_string(c.tags, ','), ''), 'rating', c.rating::text,
      'plan', support_fact(f.sets, '{plan,plan_name,subscription_plan,subscription}'),
      'status', support_fact(f.sets, '{status,subscription_status,account_status,plan_status}'),
      'kind', coalesce(co.lifecycle, ct.lifecycle))
    from support_visitors v join support_sites s on s.id = c.site_id
      left join crm_contacts ct on ct.id = v.contact_id left join crm_companies co on co.id = ct.company_id,
      -- What the website says about them counts only when its server signed for it.
      lateral (select array[co.getrepair, co.properties, ct.properties, case when v.external_id is not null then v.data end] as sets) f
    where v.id = c.visitor_id;
$$;

create function public.support_meets(p_facts jsonb, p_conditions jsonb)
returns boolean language plpgsql immutable
set search_path = public as $$
declare r jsonb; v text; v_words text[]; ok boolean; v_any boolean := p_conditions->>'match' = 'any';
begin
  if jsonb_array_length(p_conditions->'rules') = 0 then return true; end if;
  for r in select * from jsonb_array_elements(p_conditions->'rules') loop
    v := lower(coalesce(p_facts->>(r->>'field'), ''));
    -- "refund, invoice": any of them.
    select coalesce(array_agg(btrim(w)), '{}') into v_words from unnest(string_to_array(lower(r->>'value'), ',')) w where btrim(w) <> '';
    ok := case r->>'op'
      when 'known' then v <> ''
      when 'unknown' then v = ''
      when 'is' then v = any(v_words)
      when 'is_not' then v <> all(v_words)
      when 'contains' then exists (select 1 from unnest(v_words) w where strpos(v, w) > 0)
      else not exists (select 1 from unnest(v_words) w where strpos(v, w) > 0) end;
    if ok and v_any then return true; end if;
    if not ok and not v_any then return false; end if;
  end loop;
  return not v_any;
end; $$;

-- One workflow on one conversation. Whatever goes wrong in it, the customer's
-- message still arrives.
create function public.support_flow_one(w public.support_workflows, p_conversation uuid, p_trigger text)
returns boolean language plpgsql
set search_path = public as $$
declare
  c      support_conversations%rowtype;
  v      support_visitors%rowtype;
  r      jsonb;
  v_to   uuid;
  v_text text;
  v_did  text[] := '{}';
  v_seq  bigint;
begin
  select * into c from support_conversations where id = p_conversation for update;
  if c.id is null or not support_meets(support_facts(c), w.conditions) then return false; end if;
  select * into v from support_visitors where id = c.visitor_id;
  for r in select * from jsonb_array_elements(w.steps) loop
    v_text := replace(replace(btrim(coalesce(r->>'text', '')), '{{name}}', coalesce(nullif(split_part(btrim(coalesce(v.name, '')), ' ', 1), ''), 'there')),
      '{{website}}', (select name from support_sites where id = c.site_id));
    case r->>'type'
      when 'reply' then
        perform support_add(c.id, gen_random_uuid(), 'auto', null, v_text);
        v_did := v_did || 'answered'::text;
      when 'note' then
        perform support_add(c.id, gen_random_uuid(), 'note', null, v_text);
        v_did := v_did || 'left a note'::text;
      when 'priority' then
        if c.priority <> r->>'value' then
          update support_conversations set priority = r->>'value' where id = c.id;
          v_did := v_did || ('set the priority to ' || (r->>'value'));
        end if;
      when 'tag' then
        v_text := lower(btrim(r->>'value'));
        if not v_text = any(c.tags) and cardinality(c.tags) < 20 then
          update support_conversations set tags = array(select distinct t from unnest(tags || v_text) t order by 1) where id = c.id;
          v_did := v_did || ('added the tag ' || v_text);
        end if;
      when 'untag' then
        v_text := lower(btrim(r->>'value'));
        if v_text = any(c.tags) then
          update support_conversations set tags = array_remove(tags, v_text) where id = c.id;
          v_did := v_did || ('removed the tag ' || v_text);
        end if;
      when 'assign' then
        v_to := null;
        if r->>'to' = 'online' then
          select u into v_to from support_team(c.site_id) u where support_is_on(c.org_id, u)
            order by (select count(*) from support_conversations x where x.org_id = c.org_id and x.assignee_id = u and x.status = 'open'),
                     (select max(x.created_at) from support_conversations x where x.org_id = c.org_id and x.assignee_id = u) nulls first, u limit 1;
        elsif r->>'to' = 'owner' then
          select coalesce(ct.owner_id, co.owner_id) into v_to from crm_contacts ct left join crm_companies co on co.id = ct.company_id where ct.id = v.contact_id;
        elsif r->>'to' <> 'nobody' then
          v_to := (r->>'to')::uuid;
        end if;
        if r->>'to' = 'nobody' then
          if c.assignee_id is not null then
            update support_conversations set assignee_id = null where id = c.id;
            v_did := v_did || 'put it in the team inbox'::text;
          end if;
        elsif v_to is distinct from c.assignee_id
              and exists (select 1 from organization_members m where m.org_id = c.org_id and m.user_id = v_to and m.role <> 'guest') then
          update support_conversations set assignee_id = v_to where id = c.id;
          v_did := v_did || ('gave it to <@' || v_to || '>');
          -- When a customer wrote, they hear about the message itself.
          if p_trigger not in ('started','message') then
            perform support_notify(c, array[v_to], 'workflow', null, 'You''re now taking care of the conversation with');
          end if;
        end if;
      when 'tell' then
        perform support_notify(c, case r->>'who'
            when 'assignee' then array[c.assignee_id]
            when 'team' then array(select support_team(c.site_id))
            when 'admins' then array(select m.user_id from organization_members m where m.org_id = c.org_id and m.role in ('owner','admin'))
            else array[(r->>'who')::uuid] end, 'workflow', null, v_text);
        v_did := v_did || 'told the team'::text;
      when 'close' then
        if c.status <> 'closed' then
          update support_conversations set status = 'closed', snoozed_until = null, closed_at = now(), closed_by = null, waiting_since = null where id = c.id;
          v_did := v_did || 'closed the conversation'::text;
        end if;
    end case;
    select * into c from support_conversations where id = c.id;
  end loop;
  v_text := coalesce(nullif(array_to_string(v_did, ', '), ''), 'nothing to change');
  insert into support_workflow_runs (org_id, workflow_id, conversation_id, ok, text) values (w.org_id, w.id, c.id, true, v_text);
  if cardinality(v_did) > 0 then
    v_seq := support_add(c.id, gen_random_uuid(), 'event', null, 'flow ' || w.name || E'\n' || v_text);
  end if;
  return true;
exception when others then
  insert into support_workflow_runs (org_id, workflow_id, conversation_id, ok, text) values (w.org_id, w.id, p_conversation, false, left(sqlerrm, 500));
  return false;
end; $$;

create function public.support_flow(p_conversation uuid, p_trigger text)
returns void language plpgsql
set search_path = public as $$
declare w support_workflows%rowtype; c support_conversations%rowtype;
begin
  -- What a workflow does never starts another one.
  if current_setting('app.support_flow', true) = 'on' then return; end if;
  perform set_config('app.support_flow', 'on', true);
  select * into c from support_conversations where id = p_conversation;
  for w in select * from support_workflows x where x.org_id = c.org_id and x.enabled and x.trigger = p_trigger
             and (x.site_id is null or x.site_id = c.site_id) order by x.created_at, x.id loop
    continue when w.once and exists (select 1 from support_workflow_runs r where r.workflow_id = w.id and r.conversation_id = c.id and r.ok);
    perform support_flow_one(w, c.id, p_trigger);
  end loop;
  perform set_config('app.support_flow', '', true);
end; $$;

create function public.support_flow_changed()
returns trigger language plpgsql security definer
set search_path = public as $$
begin
  if new.status = 'closed' and old.status <> 'closed' then perform support_flow(new.id, 'closed'); end if;
  if new.rating is distinct from old.rating and new.rating is not null then perform support_flow(new.id, 'rated'); end if;
  return null;
end; $$;
create trigger trg_support_flow after update of status, rating on public.support_conversations
  for each row execute function public.support_flow_changed();

create function public.support_flow_tick()
returns void language plpgsql security definer
set search_path = public as $$
declare w support_workflows%rowtype; v_id uuid; c support_conversations%rowtype;
begin
  perform set_config('app.support_flow', 'on', true);
  for w in select * from support_workflows where enabled and trigger = 'waiting' order by created_at, id loop
    for v_id in select x.id from support_conversations x where x.org_id = w.org_id and (w.site_id is null or x.site_id = w.site_id)
        and x.status = 'open' and x.waiting_since <= now() - make_interval(mins => w.minutes)
        and x.waiting_since > w.enabled_at - make_interval(mins => w.minutes)
        -- Once for each time they wait.
        and not exists (select 1 from support_workflow_runs r where r.workflow_id = w.id and r.conversation_id = x.id and (w.once or r.created_at >= x.waiting_since))
        order by x.waiting_since limit 200 loop
      if support_flow_one(w, v_id, 'waiting') then
        select * into c from support_conversations where id = v_id;
        perform support_tell(c, true);
      end if;
    end loop;
  end loop;
  perform set_config('app.support_flow', '', true);
  delete from support_workflow_runs where not ok and created_at < now() - interval '90 days';
end; $$;
select cron.schedule('support-workflows', '* * * * *', $$select public.support_flow_tick()$$);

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
  if v_new then
    perform support_match(v.id);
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


do $$
declare f text;
begin
  foreach f in array array['support_contact_came()', 'support_workflow_check()', 'support_fact(jsonb[], text[])', 'support_facts(support_conversations)',
    'support_meets(jsonb, jsonb)', 'support_flow_one(support_workflows, uuid, text)', 'support_flow(uuid, text)', 'support_flow_changed()', 'support_flow_tick()'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['prioritize_support(uuid, text)', 'support_tags(uuid)', 'support_inbox(uuid, text, text, uuid, text, timestamptz, text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

commit;
