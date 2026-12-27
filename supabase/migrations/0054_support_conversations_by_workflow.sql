-- Workflows that talk with the customer: a first message when the chat opens,
-- questions with buttons that each lead somewhere, waiting in between, and
-- giving a conversation to some of the team in turn.
begin;

alter table public.support_messages add column choices text[];

alter table public.support_workflows drop constraint support_workflows_trigger_check;
-- opened: they open a new conversation and haven't written yet.
alter table public.support_workflows add constraint support_workflows_trigger_check
  check (trigger in ('opened','started','message','waiting','closed','rated'));

-- Where a workflow stopped: until they choose a button, or for some time.
create table public.support_flow_waits (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references public.organizations(id) on delete cascade,
  workflow_id     uuid not null references public.support_workflows(id) on delete cascade,
  conversation_id uuid not null references public.support_conversations(id) on delete cascade,
  kind            text not null check (kind in ('choice','time')),
  -- time: not gone on with once the team has answered, or the customer has written.
  until           text check (until in ('team','customer')),
  -- choice: [{"label", "steps"}]. time: the steps that are left.
  next            jsonb not null,
  resume_at       timestamptz,
  created_at      timestamptz not null default clock_timestamp()
);
create index support_flow_waits_conversation_idx on public.support_flow_waits(conversation_id);
create index support_flow_waits_workflow_idx on public.support_flow_waits(workflow_id);
create index support_flow_waits_org_idx on public.support_flow_waits(org_id);
create index support_flow_waits_due_idx on public.support_flow_waits(resume_at) where kind = 'time';
alter table public.support_flow_waits enable row level security;
revoke all on public.support_flow_waits from anon, authenticated;

-- More steps than in 0053: {"type": "ask", "text", "choices": [{"label", "steps"}]}, always the last;
-- {"type": "wait", "minutes", "until"}; and {"type": "assign", "to": "people", "people": [ids]}.
create function public.support_steps_check(p_steps jsonb, p_depth integer)
returns void language plpgsql immutable
set search_path = public as $$
declare r jsonb; x jsonb; v text; n bigint; ok boolean; v_count integer;
begin
  if jsonb_typeof(p_steps) is distinct from 'array' then raise exception 'One of the steps isn''t complete.' using errcode = 'P0001'; end if;
  v_count := jsonb_array_length(p_steps);
  if v_count > 20 then raise exception 'Use up to 20 steps in a row.' using errcode = 'P0001'; end if;
  if p_depth > 5 then raise exception 'Use up to 4 questions after each other.' using errcode = 'P0001'; end if;
  for r, n in select * from jsonb_array_elements(p_steps) with ordinality loop
    v := btrim(coalesce(r->>'text', r->>'value', r->>'to', ''));
    ok := case r->>'type'
      when 'reply' then char_length(btrim(coalesce(r->>'text', ''))) between 1 and 2000
      when 'note' then char_length(btrim(coalesce(r->>'text', ''))) between 1 and 2000
      when 'ask' then char_length(btrim(coalesce(r->>'text', ''))) between 1 and 2000 and jsonb_typeof(r->'choices') = 'array'
      when 'wait' then coalesce(r->>'minutes', '') ~ '^[0-9]{1,5}$' and coalesce(r->>'until', '') in ('team','customer')
      when 'priority' then v in ('low','normal','high','urgent')
      when 'tag' then char_length(v) between 1 and 40
      when 'untag' then char_length(v) between 1 and 40
      when 'assign' then v in ('online','owner','nobody') or v ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or (v = 'people' and jsonb_typeof(r->'people') = 'array')
      when 'tell' then char_length(btrim(coalesce(r->>'text', ''))) between 1 and 200
        and (coalesce(r->>'who', '') in ('assignee','team','admins') or r->>'who' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
      when 'close' then true end;
    if ok is not true then raise exception 'One of the steps isn''t complete.' using errcode = 'P0001'; end if;
    if r->>'type' = 'wait' and (r->>'minutes')::int not between 1 and 10080 then raise exception 'Wait between a minute and a week.' using errcode = 'P0001'; end if;
    if r->>'type' = 'wait' and n = v_count then raise exception 'Say what happens after the wait.' using errcode = 'P0001'; end if;
    if r->>'to' = 'people' and jsonb_array_length(r->'people') not between 1 and 50 then raise exception 'Choose who gets it.' using errcode = 'P0001'; end if;
    if r->>'type' = 'ask' then
      if n < v_count then raise exception 'A question is always the last step. What comes next goes under its buttons.' using errcode = 'P0001'; end if;
      if jsonb_array_length(r->'choices') not between 1 and 8 then raise exception 'A question needs 1 to 8 buttons.' using errcode = 'P0001'; end if;
      if (select count(distinct lower(btrim(coalesce(y->>'label', '')))) from jsonb_array_elements(r->'choices') y) < jsonb_array_length(r->'choices') then
        raise exception 'Give each button its own text.' using errcode = 'P0001';
      end if;
      for x in select * from jsonb_array_elements(r->'choices') loop
        if char_length(btrim(coalesce(x->>'label', ''))) not between 1 and 60 then raise exception 'Give each button a text.' using errcode = 'P0001'; end if;
        perform support_steps_check(x->'steps', p_depth + 1);
      end loop;
    end if;
  end loop;
end; $$;

create or replace function public.support_workflow_check()
returns trigger language plpgsql security definer
set search_path = public as $$
declare r jsonb;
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
  if jsonb_typeof(new.steps) is distinct from 'array' or jsonb_array_length(new.steps) = 0 then
    raise exception 'A workflow needs at least one step.' using errcode = 'P0001';
  end if;
  if octet_length(new.steps::text) > 60000 then raise exception 'This workflow is too long. Split it in two.' using errcode = 'P0001'; end if;
  perform support_steps_check(new.steps, 1);
  if new.trigger = 'opened' and coalesce(new.steps->0->>'type', '') not in ('reply','ask') then
    raise exception 'Begin with what the customer sees: an answer or a question.' using errcode = 'P0001';
  end if;
  if new.trigger <> 'waiting' then new.minutes := null; end if;
  -- Those who already waited when it's turned on or changed are left alone.
  if new.enabled and (tg_op = 'INSERT' or not old.enabled or (old.trigger, old.minutes) is distinct from (new.trigger, new.minutes)) then
    new.enabled_at := now();
  end if;
  return new;
end; $$;

create function public.support_flow_text(p_text text, v public.support_visitors, p_site text)
returns text language sql immutable
set search_path = public as $$
  select replace(replace(btrim(coalesce(p_text, '')), '{{name}}', coalesce(nullif(split_part(btrim(coalesce(v.name, '')), ' ', 1), ''), 'there')), '{{website}}', p_site);
$$;

-- Also for someone who isn't noted down yet.
create function public.support_facts_of(c public.support_conversations, v public.support_visitors, s public.support_sites)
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
    from (select 1) one
      left join crm_contacts ct on ct.id = v.contact_id left join crm_companies co on co.id = ct.company_id,
      -- What the website says about them counts only when its server signed for it.
      lateral (select array[co.getrepair, co.properties, ct.properties, case when v.external_id is not null then v.data end] as sets) f;
$$;

create or replace function public.support_facts(c public.support_conversations)
returns jsonb language sql stable
set search_path = public as $$
  select support_facts_of(c, v, s) from support_visitors v, support_sites s where v.id = c.visitor_id and s.id = c.site_id;
$$;

-- These steps, up to a question or a wait. Whatever goes wrong in them, the
-- customer's message still arrives.
create function public.support_flow_steps(w public.support_workflows, p_conversation uuid, p_steps jsonb, p_trigger text)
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
  n      bigint;
  v_id   uuid;
begin
  select * into c from support_conversations where id = p_conversation for update;
  if c.id is null then return false; end if;
  select * into v from support_visitors where id = c.visitor_id;
  for r, n in select * from jsonb_array_elements(p_steps) with ordinality loop
    v_text := support_flow_text(r->>'text', v, (select name from support_sites where id = c.site_id));
    case r->>'type'
      when 'reply' then
        perform support_add(c.id, gen_random_uuid(), 'auto', null, v_text);
        v_did := v_did || 'answered'::text;
      when 'ask' then
        v_id := gen_random_uuid();
        perform support_add(c.id, v_id, 'auto', null, v_text);
        update support_messages set choices = array(select x->>'label' from jsonb_array_elements(r->'choices') with ordinality t(x, i) order by i) where id = v_id;
        -- One question at a time.
        delete from support_flow_waits where conversation_id = c.id and kind = 'choice';
        insert into support_flow_waits (org_id, workflow_id, conversation_id, kind, next) values (c.org_id, w.id, c.id, 'choice', r->'choices');
        v_did := v_did || 'asked a question'::text;
        exit;
      when 'wait' then
        insert into support_flow_waits (org_id, workflow_id, conversation_id, kind, until, next, resume_at)
          values (c.org_id, w.id, c.id, 'time', r->>'until',
                  (select coalesce(jsonb_agg(x order by i), '[]') from jsonb_array_elements(p_steps) with ordinality t(x, i) where i > n),
                  now() + make_interval(mins => (r->>'minutes')::int));
        v_did := v_did || ('waits ' || (r->>'minutes') || ' min');
        exit;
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
        elsif r->>'to' = 'people' then
          select m.user_id into v_to from organization_members m where m.org_id = c.org_id and m.role <> 'guest'
              and r->'people' ? m.user_id::text and support_is_on(c.org_id, m.user_id)
            order by (select count(*) from support_conversations x where x.org_id = c.org_id and x.assignee_id = m.user_id and x.status = 'open'),
                     (select max(x.created_at) from support_conversations x where x.org_id = c.org_id and x.assignee_id = m.user_id) nulls first, m.user_id limit 1;
        elsif r->>'to' <> 'nobody' then
          v_to := (r->>'to')::uuid;
        end if;
        -- With none of the people there, whoever comes first picks it up.
        if r->>'to' = 'nobody' or (r->>'to' = 'people' and v_to is null) then
          if c.assignee_id is not null then
            update support_conversations set assignee_id = null where id = c.id;
            v_did := v_did || 'put it in the team inbox'::text;
          end if;
        elsif v_to is distinct from c.assignee_id
              and exists (select 1 from organization_members m where m.org_id = c.org_id and m.user_id = v_to and m.role <> 'guest') then
          update support_conversations set assignee_id = v_to where id = c.id;
          v_did := v_did || ('gave it to <@' || v_to || '>');
          -- When a customer wrote, they hear about the message itself.
          if p_trigger not in ('opened','started','message','chosen') then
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

create or replace function public.support_flow_one(w public.support_workflows, p_conversation uuid, p_trigger text)
returns boolean language plpgsql
set search_path = public as $$
declare c support_conversations%rowtype;
begin
  select * into c from support_conversations where id = p_conversation;
  if c.id is null or not support_meets(support_facts(c), w.conditions) then return false; end if;
  return support_flow_steps(w, c.id, w.steps, p_trigger);
end; $$;

-- What to say before they write. Nothing is noted down for it.
create function public.support_first(p_site text, p_key text default null, p_who jsonb default null, p_about jsonb default null)
returns jsonb language plpgsql security definer
set search_path = public as $$
declare s support_sites%rowtype; v support_visitors%rowtype; c support_conversations%rowtype; w support_workflows%rowtype; r jsonb; v_out jsonb := '[]';
begin
  select * into s from support_sites where key = p_site and enabled;
  if s.id is null or not exists (select 1 from support_workflows where org_id = s.org_id and enabled and trigger = 'opened') then return null; end if;
  if p_key is not null then v := support_enter(p_site, p_key, p_who, p_about, false); end if;
  if v.blocked_at is not null then return null; end if;
  if v.id is null then
    v.about := support_about(p_about);
    v.name := left(btrim(p_who->>'name'), 120);
    v.email := support_email_of(p_who->>'email');
  end if;
  c.id := gen_random_uuid(); c.org_id := s.org_id; c.site_id := s.id; c.visitor_id := v.id; c.priority := 'normal'; c.tags := '{}';
  for w in select * from support_workflows x where x.org_id = s.org_id and x.enabled and x.trigger = 'opened'
             and (x.site_id is null or x.site_id = s.id) order by x.created_at, x.id loop
    continue when not support_meets(support_facts_of(c, v, s), w.conditions);
    for r in select * from jsonb_array_elements(w.steps) loop
      if r->>'type' in ('reply','ask') then
        v_out := v_out || jsonb_build_object('body', support_flow_text(r->>'text', v, s.name),
          'choices', case when r->>'type' = 'ask' then (select jsonb_agg(x->>'label' order by i) from jsonb_array_elements(r->'choices') with ordinality t(x, i)) end);
      end if;
      exit when r->>'type' in ('ask','wait','close');
    end loop;
    return jsonb_build_object('id', w.id, 'messages', v_out);
  end loop;
  return null;
end; $$;

-- They write: what they saw becomes the start of the conversation.
create function public.support_flow_opened(p_conversation uuid, p_workflow uuid)
returns void language plpgsql
set search_path = public as $$
declare w support_workflows%rowtype;
begin
  select x.* into w from support_workflows x join support_conversations c on c.id = p_conversation
    where x.id = p_workflow and x.org_id = c.org_id and x.enabled and x.trigger = 'opened' and (x.site_id is null or x.site_id = c.site_id);
  if w.id is null then return; end if;
  perform set_config('app.support_flow', 'on', true);
  perform support_flow_one(w, p_conversation, 'opened');
  perform set_config('app.support_flow', '', true);
end; $$;

-- They wrote: a button, or something else, and then a person reads it.
create function public.support_flow_chosen(p_conversation uuid, p_body text)
returns void language plpgsql
set search_path = public as $$
declare x support_flow_waits%rowtype; w support_workflows%rowtype; v_steps jsonb;
begin
  delete from support_flow_waits where conversation_id = p_conversation and kind = 'choice' returning * into x;
  if x.id is null or exists (select 1 from support_messages where conversation_id = p_conversation and kind = 'team' and created_at > x.created_at) then return; end if;
  select * into w from support_workflows where id = x.workflow_id and enabled;
  select y->'steps' into v_steps from jsonb_array_elements(x.next) y where lower(btrim(y->>'label')) = lower(btrim(p_body)) limit 1;
  if w.id is null or coalesce(jsonb_array_length(v_steps), 0) = 0 then return; end if;
  perform set_config('app.support_flow', 'on', true);
  perform support_flow_steps(w, p_conversation, v_steps, 'chosen');
  perform set_config('app.support_flow', '', true);
end; $$;

create or replace function public.support_flow_tick()
returns void language plpgsql security definer
set search_path = public as $$
declare q support_flow_waits%rowtype; w support_workflows%rowtype; v_id uuid; c support_conversations%rowtype;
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
  for q in delete from support_flow_waits where id in (select id from support_flow_waits where kind = 'time' and resume_at <= now() order by resume_at limit 500) returning * loop
    select * into c from support_conversations where id = q.conversation_id for update;
    select * into w from support_workflows where id = q.workflow_id;
    continue when c.status <> 'open' or not w.enabled or exists (select 1 from support_messages m where m.conversation_id = c.id
      and m.kind = case q.until when 'customer' then 'visitor' else 'team' end and m.created_at > q.created_at);
    if support_flow_steps(w, c.id, q.next, 'later') then
      select * into c from support_conversations where id = c.id;
      perform support_tell(c, true);
    end if;
  end loop;
  perform set_config('app.support_flow', '', true);
  delete from support_workflow_runs where not ok and created_at < now() - interval '90 days';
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

-- What workflows say counts as new for the customer too.
create or replace function public.support_my_list(v public.support_visitors)
returns jsonb language sql stable
set search_path = public as $$
  select jsonb_build_object(
    'visitor', jsonb_build_object('name', v.name, 'email', v.email, 'live', v.live, 'known', v.external_id is not null),
    'conversations', (select coalesce(jsonb_agg(jsonb_build_object(
          'id', c.id, 'status', case when c.status = 'closed' then 'closed' else 'open' end, 'last_message_at', c.last_message_at,
          'last_text', c.last_text, 'last_from', c.last_from, 'rating', c.rating,
          'author', (select support_face(m.author_id) from support_messages m where m.conversation_id = c.id and m.kind = 'team' order by m.seq desc limit 1),
          'unread', (select count(*) from support_messages m where m.conversation_id = c.id and m.kind in ('team','auto') and m.seq > c.visitor_read)
        ) order by c.last_message_at desc), '[]')
      from (select * from support_conversations where visitor_id = v.id order by last_message_at desc limit 50) c));
$$;

create or replace function public.support_read_mine(p_key text, p_conversation uuid, p_after bigint default 0)
returns jsonb language plpgsql security definer
set search_path = public as $$
declare v support_visitors%rowtype; c support_conversations%rowtype;
begin
  v := support_visitor_of(p_key);
  select * into c from support_conversations where id = p_conversation and visitor_id = v.id;
  if c.id is null then return null; end if;
  if v.last_seen < now() - interval '1 minute' then update support_visitors set last_seen = now() where id = v.id; end if;
  return jsonb_build_object(
    'status', case when c.status = 'closed' then 'closed' else 'open' end, 'rating', c.rating,
    -- How far the team has read.
    'seen', coalesce((select max(last_read) from support_reads where conversation_id = c.id), 0),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'seq', m.seq, 'kind', m.kind, 'body', m.body, 'files', m.files, 'choices', m.choices,
          'created_at', m.created_at, 'author', case when m.kind <> 'visitor' then support_face(m.author_id) end) order by m.seq), '[]')
      from (select * from support_messages where conversation_id = c.id and kind in ('visitor','team','auto') and seq > p_after
            order by seq desc limit 300) m));
end; $$;

do $$
declare f text;
begin
  foreach f in array array['support_steps_check(jsonb, integer)', 'support_flow_text(text, support_visitors, text)', 'support_facts_of(support_conversations, support_visitors, support_sites)',
    'support_flow_steps(support_workflows, uuid, jsonb, text)', 'support_flow_opened(uuid, uuid)', 'support_flow_chosen(uuid, text)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;
revoke execute on function public.support_first(text, text, jsonb, jsonb) from public;
grant execute on function public.support_first(text, text, jsonb, jsonb) to anon, authenticated;

commit;
