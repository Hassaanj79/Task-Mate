-- ============================================================
-- Automations of a form: what happens by itself the moment a response comes
-- in, such as a message in a team chat channel that tags people. Everyone who
-- may change the form sets up its own, in the form's settings.
-- Requires 0042 and 0063. Apply it before or after deploying the matching app
-- version; until then the settings say so. Run it once, as a whole.
-- ============================================================
begin;

-- Messages nobody wrote: they come from a form, and are shown under its name.
alter table public.chat_messages add column sender text check (char_length(sender) <= 200);

create table public.form_automations (
  id         uuid primary key default gen_random_uuid(),
  form_id    uuid not null references public.forms(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  enabled    boolean not null default true,
  -- {"match": all | any, "rules": [{"question","op","value"}]}
  conditions jsonb not null default '{"match":"all","rules":[]}',
  -- [{"type", ...}]: chat, notify, assign, status, priority, label or due.
  actions    jsonb not null,
  -- Who set it up last: it reaches only the private channels they are in.
  run_as     uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index form_automations_form_idx on public.form_automations(form_id, created_at);
create index form_automations_run_as_idx on public.form_automations(run_as);

create table public.form_automation_runs (
  id            uuid primary key default gen_random_uuid(),
  automation_id uuid not null references public.form_automations(id) on delete cascade,
  submission_id uuid not null references public.form_submissions(id) on delete cascade,
  task_id       uuid references public.tasks(id) on delete set null,
  ok            boolean not null,
  text          text not null,
  created_at    timestamptz not null default now()
);
create index form_automation_runs_idx on public.form_automation_runs(automation_id, created_at desc);
create index form_automation_runs_submission_idx on public.form_automation_runs(submission_id);
create index form_automation_runs_task_idx on public.form_automation_runs(task_id);

alter table public.form_automations     enable row level security;
alter table public.form_automation_runs enable row level security;
-- The subqueries run as the caller, so they only find what they can open.
create policy "form automations: read" on public.form_automations
  for select to authenticated using (exists (select 1 from public.forms f where f.id = form_id));
create policy "form automations: add" on public.form_automations
  for insert to authenticated with check (exists (select 1 from public.forms f
    where f.id = form_id and form_role(f.id, f.project_id, f.created_by, f.access, f.access_role) >= 2));
create policy "form automations: change" on public.form_automations
  for update to authenticated using (exists (select 1 from public.forms f
    where f.id = form_id and form_role(f.id, f.project_id, f.created_by, f.access, f.access_role) >= 2));
create policy "form automations: remove" on public.form_automations
  for delete to authenticated using (exists (select 1 from public.forms f
    where f.id = form_id and form_role(f.id, f.project_id, f.created_by, f.access, f.access_role) >= 2));
create policy "form automation runs: read" on public.form_automation_runs
  for select to authenticated using (exists (select 1 from public.form_automations a where a.id = automation_id));
revoke all on public.form_automations, public.form_automation_runs from anon, authenticated;
grant select on public.form_automations, public.form_automation_runs to authenticated;
grant insert (form_id, name, enabled, conditions, actions), update (name, enabled, conditions, actions), delete
  on public.form_automations to authenticated;

-- ------------------------------------------------------------
-- Saving one
-- ------------------------------------------------------------
create function public.check_form_automation()
returns trigger language plpgsql security definer
set search_path = public as $$
declare f forms%rowtype; r jsonb; s jsonb; v_ok boolean;
begin
  -- Only switched on or off: it stays with whoever set it up.
  if tg_op = 'UPDATE' and new.enabled <> old.enabled
     and (new.name, new.conditions, new.actions) is not distinct from (old.name, old.conditions, old.actions) then
    return new;
  end if;
  -- Forgotten along with a deleted profile, not saved by anyone.
  if auth.uid() is null or (tg_op = 'UPDATE' and new.run_as is distinct from old.run_as) then return new; end if;
  select * into f from forms where id = new.form_id;
  if tg_op = 'INSERT' and (select count(*) from form_automations where form_id = new.form_id) >= 50 then
    raise exception 'A form can have up to 50 automations.' using errcode = 'P0001';
  end if;
  if octet_length(new.conditions::text) > 65536 or octet_length(new.actions::text) > 65536 then
    raise exception 'This automation is too long.' using errcode = 'P0001';
  end if;

  v_ok := new.conditions->>'match' in ('all','any') and jsonb_typeof(new.conditions->'rules') = 'array';
  if v_ok is not true or jsonb_array_length(new.conditions->'rules') > 20 then
    raise exception 'Check the conditions.' using errcode = 'P0001';
  end if;
  for r in select * from jsonb_array_elements(new.conditions->'rules') loop
    v_ok := jsonb_typeof(r) = 'object' and r->>'question' <> ''
      and r->>'op' in ('is','is_not','contains','not_contains','more','less','answered','not_answered')
      and (r->>'op' in ('answered','not_answered') or btrim(r->>'value') <> '');
    if v_ok is not true then raise exception 'Fill in every condition.' using errcode = 'P0001'; end if;
  end loop;

  if jsonb_typeof(new.actions) <> 'array' or jsonb_array_length(new.actions) not between 1 and 20 then
    raise exception 'Add at least one action, and at most 20.' using errcode = 'P0001';
  end if;
  for s in select * from jsonb_array_elements(new.actions) loop
    v_ok := case s->>'type'
      when 'chat'     then btrim(s->>'text') <> '' and jsonb_typeof(s->'people') = 'array' and jsonb_array_length(s->'people') <= 50
                           and s->>'channel' ~ '^[0-9a-f-]{36}$'
      when 'notify'   then btrim(s->>'text') <> '' and jsonb_typeof(s->'people') = 'array' and jsonb_array_length(s->'people') between 1 and 50
      when 'assign'   then jsonb_typeof(s->'people') = 'array' and jsonb_array_length(s->'people') between 1 and 50
      when 'status'   then exists (select 1 from task_statuses x where x.id::text = s->>'value' and x.project_id = f.project_id)
      when 'label'    then exists (select 1 from labels x where x.id::text = s->>'value' and x.org_id = f.org_id)
      when 'priority' then s->>'value' in ('urgent','high','medium','low','none')
      when 'due'      then s->>'days' ~ '^\d{1,3}$'
    end;
    if v_ok is not true then raise exception 'Fill in every action.' using errcode = 'P0001'; end if;
    if s->>'type' = 'chat' and not exists (select 1 from chat_channels c where c.id = (s->>'channel')::uuid
         and c.org_id = f.org_id and c.kind = 'channel' and c.archived_at is null and chat_role(c.id) >= 1) then
      raise exception 'Choose a channel you can open.' using errcode = 'P0001';
    end if;
  end loop;
  new.run_as := auth.uid();
  return new;
end; $$;
revoke execute on function public.check_form_automation() from public, anon, authenticated;
create trigger trg_check_form_automation before insert or update on public.form_automations
  for each row execute function public.check_form_automation();

-- ------------------------------------------------------------
-- Running them
-- ------------------------------------------------------------
create function public.form_rule_ok(p_rule jsonb, p_form public.forms, p_answers jsonb)
returns boolean language plpgsql stable
set search_path = public as $$
declare
  a     jsonb;
  v     text := lower(btrim(p_rule->>'value'));
  said  text;
  v_op  text := p_rule->>'op';
  v_is  boolean;
begin
  -- About a question that was removed: never true.
  if not exists (select 1 from jsonb_array_elements(p_form.questions) q where q->>'id' = p_rule->>'question') then return false; end if;
  select x into a from jsonb_array_elements(p_answers) x where x->>'id' = p_rule->>'question' limit 1;
  if v_op = 'answered' then return a is not null; elsif v_op = 'not_answered' then return a is null; end if;
  said := lower(btrim(coalesce(a->>'value', '')));
  if v_op in ('is','is_not') then
    v_is := case jsonb_typeof(a->'choice')
      when 'array'  then a->'choice' ? (p_rule->>'value')
      when 'string' then a->>'choice' = p_rule->>'value'
      else a is not null and said = v end;
    return coalesce(v_is, false) = (v_op = 'is');
  elsif v_op in ('contains','not_contains') then
    return (position(v in said) > 0) = (v_op = 'contains');
  end if;
  if said !~ '^-?\d+(\.\d+)?$' or v !~ '^-?\d+(\.\d+)?$' then return false; end if;
  return case v_op when 'more' then said::numeric > v::numeric when 'less' then said::numeric < v::numeric else false end;
end; $$;

-- Puts the answers in a text: {{form}}, {{answers}}, {{task}} and {{q:id}}. Goes
-- over it once, so nothing in an answer is filled in, or tags anyone.
create function public.form_fill(p_text text, p_form public.forms, p_answers jsonb, p_task uuid)
returns text language plpgsql stable
set search_path = public as $$
declare v_rest text := p_text; v_out text := ''; m text[]; v text;
begin
  loop
    m := regexp_match(v_rest, '^(.*?)\{\{(form|answers|task|q:[A-Za-z0-9_-]{1,64})\}\}(.*)$');
    exit when m is null;
    v := case
      when m[2] = 'form' then p_form.title
      when m[2] = 'answers' then (select string_agg('*' || (x->>'label') || '*: ' || left(x->>'value', 1500), E'\n' order by n)
                                  from jsonb_array_elements(p_answers) with ordinality t(x, n))
      when m[2] = 'task' then coalesce(
        (select c.app_url || '/' || o.slug || '/projects/' || p_form.project_id || '/board?task=' || p_task
           from app_config c, organizations o where o.id = p_form.org_id and c.app_url is not null limit 1),
        (select title from tasks where id = p_task))
      else (select left(x->>'value', 1500) from jsonb_array_elements(p_answers) x where x->>'id' = substr(m[2], 3) limit 1)
    end;
    v_out := v_out || m[1] || replace(replace(coalesce(v, '(no answer)'), '<@', '< @'), '<!', '< !');
    v_rest := m[3];
  end loop;
  return v_out || v_rest;
end; $$;

-- As send_chat_message (0045), but from the form: whoever set it up can be
-- tagged as well.
create function public.form_send_chat(p_run_as uuid, p_form public.forms, p_channel uuid, p_text text, p_people uuid[], p_all boolean)
returns void language plpgsql
set search_path = public as $$
declare
  c        chat_channels%rowtype;
  v_id     uuid := gen_random_uuid();
  v_seq    bigint;
  v_people uuid[];
  v_kind   text;
  v_body   text;
  m        record;
begin
  select * into c from chat_channels where id = p_channel and org_id = p_form.org_id and kind = 'channel' for update;
  if c.id is null then raise exception 'The chat channel was deleted.' using errcode = 'P0001'; end if;
  if c.archived_at is not null then raise exception 'The chat channel is archived.' using errcode = 'P0001'; end if;
  if c.is_private and coalesce(chat_role_of(c.id, p_run_as), 0) < 2 then
    raise exception 'Whoever set this up is no longer in the private channel. Someone who is has to save it again.' using errcode = 'P0001';
  end if;
  -- Only people who can read it are told about it.
  select coalesce(array_agg(u order by n), '{}') into v_people from unnest(p_people) with ordinality x(u, n)
    where chat_role_of(c.id, u) >= 1;
  v_body := left(concat_ws(E'\n', nullif(concat_ws(' ', case when p_all then '<!all>' end,
    (select string_agg('<@' || u || '>', ' ' order by n) from unnest(v_people) with ordinality x(u, n))), ''), p_text), 12000);
  update chat_channels set last_seq = last_seq + 1, last_message_at = now() where id = c.id returning last_seq into v_seq;
  insert into chat_messages (id, seq, channel_id, sender, body, mentions, mentions_all)
    values (v_id, v_seq, c.id, p_form.title, v_body, v_people, p_all);

  perform chat_announce('chat:' || c.id, 'message', jsonb_build_object('id', v_id, 'seq', v_seq, 'thread', null));
  for m in select user_id, notify from chat_members where channel_id = c.id loop
    v_kind := case when m.notify = 'none' then null when p_all or m.user_id = any(v_people) then 'mention' when m.notify = 'all' then 'all' end;
    perform chat_announce('chat-user:' || m.user_id, 'message', jsonb_build_object('channel', c.id, 'id', v_id, 'thread', null, 'why', v_kind));
    if v_kind is not null then perform chat_alert(m.user_id, c.org_id, v_id, v_kind); end if;
  end loop;
  perform chat_alert(u, c.org_id, v_id, 'mention') from unnest(v_people) u
    where not exists (select 1 from chat_members x where x.channel_id = c.id and x.user_id = u);
  insert into notifications (org_id, recipient_id, type, body, chat_message_id)
    select c.org_id, u, 'workflow', '“' || p_form.title || '” tagged you in', v_id from unnest(v_people) u
    where not exists (select 1 from chat_members x where x.channel_id = c.id and x.user_id = u and x.notify = 'none');
end; $$;

-- Does one action, and says what it did.
create function public.form_do(a public.form_automations, p_form public.forms, p_sub public.form_submissions, s jsonb)
returns text language plpgsql
set search_path = public as $$
declare v_people uuid[]; v_name text;
begin
  if jsonb_typeof(s->'people') = 'array' then
    select coalesce(array_agg(m.user_id order by n), '{}') into v_people
      from (select x, min(n) as n from jsonb_array_elements_text(s->'people') with ordinality e(x, n) group by x) p
      join organization_members m on m.org_id = p_form.org_id and m.user_id::text = p.x;
  end if;
  case s->>'type'
    when 'chat' then
      perform form_send_chat(a.run_as, p_form, (s->>'channel')::uuid, form_fill(s->>'text', p_form, p_sub.answers, p_sub.task_id),
        v_people, coalesce(s->'everyone' = 'true'::jsonb, false));
      return 'sent a chat message';
    when 'notify' then
      if cardinality(v_people) = 0 then raise exception 'The people to notify left the workspace.' using errcode = 'P0001'; end if;
      insert into notifications (org_id, recipient_id, type, task_id, body)
        select p_form.org_id, u, 'workflow', p_sub.task_id, left(form_fill(s->>'text', p_form, p_sub.answers, p_sub.task_id), 500)
          from unnest(v_people) u;
      return 'notified ' || chat_names(v_people);
    when 'assign' then
      select coalesce(array_agg(u order by n), '{}') into v_people from unnest(v_people) with ordinality x(u, n)
        join organization_members m on m.org_id = p_form.org_id and m.user_id = u
        join projects p on p.id = p_form.project_id
        where p.visibility = 'workspace' or p.created_by = u or m.role in ('owner','admin')
           or exists (select 1 from project_members pm where pm.project_id = p.id and pm.user_id = u);
      if cardinality(v_people) = 0 then raise exception 'Nobody to give the task to can open its project.' using errcode = 'P0001'; end if;
      with added as (
        insert into task_assignees (task_id, user_id, org_id) select p_sub.task_id, u, p_form.org_id from unnest(v_people) u
          on conflict do nothing returning user_id)
      -- A person who sends the form in while signed in is named by 0045 instead.
      insert into notifications (org_id, recipient_id, type, task_id, body)
        select p_form.org_id, user_id, 'workflow', p_sub.task_id, 'You were given a task' from added where auth.uid() is null;
      return 'gave the task to ' || chat_names(v_people);
    when 'status' then
      update tasks t set status_id = x.id from task_statuses x
        where t.id = p_sub.task_id and x.id::text = s->>'value' and x.project_id = t.project_id returning x.name into v_name;
      if v_name is null then raise exception 'The status was deleted.' using errcode = 'P0001'; end if;
      return 'set the status to ' || v_name;
    when 'label' then
      select name into v_name from labels where id::text = s->>'value' and org_id = p_form.org_id;
      if v_name is null then raise exception 'The type was deleted.' using errcode = 'P0001'; end if;
      insert into task_labels (task_id, label_id, org_id) values (p_sub.task_id, (s->>'value')::uuid, p_form.org_id) on conflict do nothing;
      return 'added the type ' || v_name;
    when 'priority' then
      update tasks set priority = (s->>'value')::task_priority where id = p_sub.task_id;
      return 'set the priority to ' || (s->>'value');
    when 'due' then
      update tasks set due_date = greatest(current_date + (s->>'days')::int, start_date)::timestamp at time zone 'UTC' where id = p_sub.task_id;
      return 'set the due date';
  end case;
end; $$;

create function public.run_form_automations()
returns trigger language plpgsql security definer
set search_path = public as $$
declare
  f      forms%rowtype;
  a      form_automations%rowtype;
  s      jsonb;
  v_ok   boolean;
  v_did  text[];
begin
  select * into f from forms where id = new.form_id;
  for a in select * from form_automations where form_id = new.form_id and enabled order by created_at, id loop
    -- The response matters more than what follows from it.
    begin
      select case a.conditions->>'match' when 'any' then bool_or(form_rule_ok(r, f, new.answers)) else bool_and(form_rule_ok(r, f, new.answers)) end
        into v_ok from jsonb_array_elements(a.conditions->'rules') r;
      if v_ok is false then continue; end if;
      v_ok := true;
      v_did := '{}';
      for s in select * from jsonb_array_elements(a.actions) loop
        begin
          v_did := v_did || form_do(a, f, new, s);
        exception when others then
          v_ok := false;
          v_did := v_did || case when sqlstate in ('P0001','42501') then sqlerrm else 'An action couldn''t be done (' || (s->>'type') || ').' end;
          raise warning 'form automation %: %', a.id, sqlerrm;
        end;
      end loop;
      insert into form_automation_runs (automation_id, submission_id, task_id, ok, text)
        values (a.id, new.id, new.task_id, v_ok, array_to_string(v_did, ' · '));
    exception when others then
      raise warning 'form automation %: %', a.id, sqlerrm;
    end;
  end loop;
  return null;
end; $$;

revoke execute on function public.form_rule_ok(jsonb, public.forms, jsonb), public.form_fill(text, public.forms, jsonb, uuid),
  public.form_send_chat(uuid, public.forms, uuid, text, uuid[], boolean),
  public.form_do(public.form_automations, public.forms, public.form_submissions, jsonb),
  public.run_form_automations() from public, anon, authenticated;
create trigger trg_form_automations after insert on public.form_submissions
  for each row execute function public.run_form_automations();

-- As in 0040. Answers also keep which question they are to, and the choice made.
create or replace function public.submit_form(p_token text, p_id uuid, p_answers jsonb)
returns jsonb language plpgsql security definer
set search_path = public as $$
declare
  f        forms%rowtype;
  q        record;
  v        jsonb;
  t        text;
  shown    text;
  v_title  text;
  v_desc   jsonb := '[]';
  v_extra  jsonb := '[]';
  v_fields jsonb := '[]';
  v_seen   jsonb := '[]';
  v_prio   text;
  v_start  date;
  v_due    date;
  v_label  uuid;
  v_status uuid;
  v_who    uuid;
  v_task   uuid := gen_random_uuid();
  v_pos    numeric;
  v_people uuid[];
begin
  if p_id is null or p_answers is null or jsonb_typeof(p_answers) <> 'object'
     or octet_length(p_answers::text) > 131072 then
    raise exception 'These answers are too long or can''t be read.' using errcode = 'P0001';
  end if;
  -- One at a time per form: keeps the limits below exact.
  select x.* into f from forms x join projects p on p.id = x.project_id and not p.archived
    where x.token = p_token for update of x;
  if f.id is null or (f.audience = 'workspace' and (auth.uid() is null or not is_org_member(f.org_id))) then
    raise exception 'This form doesn''t exist.' using errcode = 'P0001';
  end if;
  if exists (select 1 from form_submissions s where s.id = p_id and s.form_id = f.id) then
    return jsonb_build_object('thanks', f.thanks);
  end if;
  if not f.open then raise exception 'This form is closed.' using errcode = 'P0001'; end if;
  if (select count(*) from form_submissions s where s.form_id = f.id and s.created_at > now() - interval '1 minute') >= 30
     or (select count(*) from form_submissions s where s.form_id = f.id and s.created_at > now() - interval '1 day') >= 2000 then
    raise exception 'This form is getting a lot of answers right now. Try again in a few minutes.' using errcode = 'P0001';
  end if;

  for q in select * from form_questions(f) loop
    v := p_answers -> q.id;
    if jsonb_typeof(v) = 'string' then
      v := to_jsonb(btrim(regexp_replace(v #>> '{}', '\r\n?', E'\n', 'g'), E' \n\t'));
    end if;
    if v is null or v in ('null'::jsonb, '""'::jsonb, '[]'::jsonb, 'false'::jsonb) then
      if q.required then
        raise exception '“%” needs an answer.', q.label using errcode = 'P0001';
      end if;
      continue;
    end if;
    t := v #>> '{}';
    shown := t;

    if q.target = 'field' then
      if not custom_value_ok(q.field_id, f.project_id, v) then
        raise exception 'The answer to “%” doesn''t fit.', q.label using errcode = 'P0001';
      end if;
      v_fields := v_fields || jsonb_build_object('id', q.field_id, 'value', v);
      if q.type in ('select','multi_select') then
        select string_agg(o->>'name', ', ') into shown from jsonb_array_elements(q.options) o
          where o->>'id' = t or (jsonb_typeof(v) = 'array' and v ? (o->>'id'));
      elsif q.type = 'checkbox' then shown := 'Yes';
      end if;
    else
      if jsonb_typeof(v) <> 'string' or char_length(t) > (case q.type when 'long_text' then 20000 else 2000 end) then
        raise exception 'The answer to “%” is too long or doesn''t fit.', q.label using errcode = 'P0001';
      end if;
      if q.type = 'select' then
        select o->>'name' into shown from jsonb_array_elements(q.options) o where o->>'id' = t;
        if shown is null then
          raise exception 'Pick one of the choices for “%”.', q.label using errcode = 'P0001';
        end if;
      elsif q.type = 'date' then
        begin
          if t !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'x'; end if;
          perform t::date;
        exception when others then
          raise exception 'Pick a date for “%”.', q.label using errcode = 'P0001';
        end;
      elsif q.type = 'email' and t !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
        raise exception 'Enter an email address for “%”.', q.label using errcode = 'P0001';
      end if;
      case q.target
        when 'title'      then v_title := coalesce(v_title || ' ', '') || regexp_replace(t, '\s+', ' ', 'g');
        when 'priority'   then v_prio  := t;
        when 'label'      then v_label := t::uuid;
        when 'start_date' then v_start := t::date;
        when 'due_date'   then v_due   := t::date;
        when 'description' then
          v_desc := v_desc || (select jsonb_agg(case when line = '' then '{"type":"paragraph"}'::jsonb else
              jsonb_build_object('type', 'paragraph', 'content',
                jsonb_build_array(jsonb_build_object('type', 'text', 'text', line))) end order by n)
            from unnest(string_to_array(t, E'\n')) with ordinality l(line, n));
        else
          -- Not a property of the task: kept in its description.
          v_extra := v_extra || jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
            jsonb_build_object('type', 'text', 'text', q.label, 'marks', '[{"type":"bold"}]'::jsonb)))
            || (select jsonb_agg(case when line = '' then '{"type":"paragraph"}'::jsonb else
                jsonb_build_object('type', 'paragraph', 'content',
                  jsonb_build_array(jsonb_build_object('type', 'text', 'text', line))) end order by n)
              from unnest(string_to_array(t, E'\n')) with ordinality l(line, n));
      end case;
    end if;
    v_seen := v_seen || jsonb_strip_nulls(jsonb_build_object('id', q.id, 'label', q.label, 'value', shown,
      'choice', case when q.type in ('select','multi_select') then v end));
  end loop;
  if jsonb_array_length(v_seen) = 0 then
    raise exception 'Answer at least one question first.' using errcode = 'P0001';
  end if;
  if v_start > v_due then
    raise exception 'The start date can''t be after the due date.' using errcode = 'P0001';
  end if;

  -- The person who filled it in, when they're a member; else the form's maker.
  select m.user_id into v_who from organization_members m where m.org_id = f.org_id
    order by (m.user_id = auth.uid()) desc nulls last, (m.user_id = f.created_by) desc nulls last,
             (m.role = 'owner') desc, m.created_at limit 1;
  select s.id into v_status from task_statuses s where s.project_id = f.project_id
    order by (s.id = f.status_id) desc nulls last, (s.category = 'todo') desc, (s.category = 'done'), s.position limit 1;
  select coalesce(max(position), 0) + 1000 into v_pos from tasks
    where project_id = f.project_id and status_id = v_status and parent_id is null;
  -- Still able to see the project.
  select coalesce(array_agg(a.id order by a.n), '{}') into v_people
    from unnest(f.assignee_ids) with ordinality a(id, n)
    join organization_members m on m.org_id = f.org_id and m.user_id = a.id
    join projects p on p.id = f.project_id
    where p.visibility = 'workspace' or p.created_by = a.id or m.role in ('owner','admin')
       or exists (select 1 from project_members pm where pm.project_id = p.id and pm.user_id = a.id);

  insert into tasks (id, org_id, project_id, status_id, title, description, priority, assignee_id,
                     start_date, due_date, position, created_by)
    values (v_task, f.org_id, f.project_id, v_status,
            left(coalesce(nullif(v_title, ''), f.title || ': new response'), 500),
            case when jsonb_array_length(v_desc || v_extra) > 0
                 then jsonb_build_object('type', 'doc', 'content', v_desc || v_extra) end,
            coalesce(v_prio, f.priority)::task_priority, v_people[1], v_start,
            v_due::timestamp at time zone 'UTC', v_pos, v_who);
  insert into task_assignees (task_id, user_id, org_id)
    select v_task, x, f.org_id from unnest(v_people[2:]) x on conflict do nothing;
  if v_label is not null then
    insert into task_labels (task_id, label_id, org_id) values (v_task, v_label, f.org_id);
  end if;
  insert into custom_field_values (task_id, field_id, org_id, value)
    select v_task, (x->>'id')::uuid, f.org_id, x->'value' from jsonb_array_elements(v_fields) x
    on conflict (task_id, field_id) do nothing;
  insert into activity_log (org_id, task_id, actor_id, action, meta)
    values (f.org_id, v_task, auth.uid(), 'form_submitted', jsonb_build_object('form', f.title));
  insert into form_submissions (id, form_id, task_id, answers, user_id)
    values (p_id, f.id, v_task, v_seen, case when is_org_member(f.org_id) then auth.uid() end);
  insert into notifications (org_id, recipient_id, type, task_id, body)
    select f.org_id, m.user_id, 'workflow', v_task, 'New answers to “' || f.title || '”'
      from organization_members m
      where m.org_id = f.org_id and (m.user_id = any(v_people) or m.user_id = f.created_by)
        and m.user_id is distinct from auth.uid();
  return jsonb_build_object('thanks', f.thanks);
end; $$;

-- As in 0063, with the form's name for messages it sent.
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
      coalesce(nullif(btrim(a.full_name), ''), split_part(a.email, '@', 1), m.sender),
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

-- As in 0045, likewise.
create or replace function public.take_chat_emails()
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
      coalesce(nullif(btrim(a.full_name), ''), split_part(a.email, '@', 1), m.sender, 'Someone'), chat_summary(m.id),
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

commit;
