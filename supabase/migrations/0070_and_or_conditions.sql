-- ============================================================
-- AND and OR between the conditions of every kind of automation: forms,
-- projects, the CRM (workflows, routing, field rules, reports) and support.
-- "match" can be "mixed" now: a rule with "or": true starts a new group, and one
-- group whose rules are all true is enough. What's saved already works as before.
--
-- Project automations for due dates didn't look at their conditions until now.
--
-- Requires 0067 and 0068; it includes 0069. Apply it before deploying the
-- matching app code. Run it once, as a whole.
-- ============================================================
begin;

-- p_ok: whether each rule is true, in their order. No rules: true.
create function public.conditions_hold(p_match text, p_rules jsonb, p_ok boolean[])
returns boolean language sql immutable
set search_path = public as $$
  select coalesce(bool_or(g.ok), true) from (
    select bool_and(coalesce(x.ok, false)) as ok from (
      select t.ok, count(*) filter (where p_match = 'any' or (p_match = 'mixed' and p_rules->(t.n::int - 1)->'or' = 'true'::jsonb))
                     over (order by t.n) as part
        from unnest(p_ok) with ordinality t(ok, n)) x
    group by x.part) g;
$$;

-- ------------------------------------------------------------
-- 1. The CRM. As in 0033, but for how the parts are joined.
-- ------------------------------------------------------------
create or replace function public.crm_where(p_source text, p_conditions jsonb, p_tz text default 'UTC')
returns text language plpgsql stable set search_path = public as $$
declare
  r jsonb; f record; v text; vals text[]; dday text; today text; part text; v_all text;
begin
  if jsonb_typeof(p_conditions->'rules') is distinct from 'array' then return 'true'; end if;
  if jsonb_array_length(p_conditions->'rules') > 30 then
    raise exception 'At most 30 conditions' using errcode = 'P0001';
  end if;
  today := format('(now() at time zone %L)::date', p_tz);
  for r in select * from jsonb_array_elements(p_conditions->'rules') loop
    f := crm_field(p_source, r->>'field');
    v := r->>'value';
    dday := crm_as_day(f.expr, f.kind, p_tz);
    if r->>'op' in ('is','is_not') then
      -- One value or any of several. "me" is whoever is looking.
      select coalesce(array_agg(lower(case when f.kind = 'id' and x = 'me' then coalesce(auth.uid()::text, 'me') else x end)), '{}')
        into vals from jsonb_array_elements_text(
          case jsonb_typeof(r->'value') when 'array' then r->'value' else jsonb_build_array(v) end) x;
    elsif r->>'op' in ('more','less') and coalesce(v, '') !~ '^-?\d{1,15}(\.\d{1,10})?$' then
      raise exception 'Give a number to compare with' using errcode = 'P0001';
    elsif r->>'op' in ('last_days','next_days','older_days') and coalesce(v, '') !~ '^\d{1,4}$' then
      raise exception 'Give a number of days' using errcode = 'P0001';
    elsif r->>'op' in ('before','after') and coalesce(v, '') !~ '^\d{4}-\d\d-\d\d$' then
      raise exception 'Give a date' using errcode = 'P0001';
    end if;
    part := case r->>'op'
      when 'filled' then format('coalesce((%s)::text, '''') <> ''''', f.expr)
      when 'empty' then format('coalesce((%s)::text, '''') = ''''', f.expr)
      when 'is' then format('coalesce(lower((%s)::text) = any(%L::text[]), false)', f.expr, vals)
      when 'is_not' then format('coalesce(lower((%s)::text) <> all(%L::text[]), true)', f.expr, vals)
      when 'contains' then format('coalesce(strpos(lower((%s)::text), lower(%L)) > 0, false)', f.expr, v)
      when 'not_contains' then format('coalesce(strpos(lower((%s)::text), lower(%L)) = 0, true)', f.expr, v)
      when 'starts' then format('coalesce(starts_with(lower((%s)::text), lower(%L)), false)', f.expr, v)
      when 'more' then format('coalesce(%s > %L::numeric, false)', crm_as_number(f.expr, f.kind), v)
      when 'less' then format('coalesce(%s < %L::numeric, false)', crm_as_number(f.expr, f.kind), v)
      when 'after' then format('coalesce(%s > %L::date, false)', dday, v)
      when 'before' then format('coalesce(%s < %L::date, false)', dday, v)
      when 'last_days' then format('coalesce(%s between %s - %s and %s, false)', dday, today, v, today)
      when 'next_days' then format('coalesce(%s between %s and %s + %s, false)', dday, today, today, v)
      when 'older_days' then format('coalesce(%s < %s - %s, false)', dday, today, v)
      end;
    if part is null then raise exception 'Unknown comparison' using errcode = 'P0001'; end if;
    -- AND binds before OR in SQL too.
    v_all := case when v_all is null then part else v_all || case when p_conditions->>'match' = 'any'
      or (p_conditions->>'match' = 'mixed' and r->'or' = 'true'::jsonb) then ' or ' else ' and ' end || part end;
  end loop;
  return coalesce('(' || v_all || ')', 'true');
end; $$;

-- ------------------------------------------------------------
-- 2. Support. As in 0053 and 0054.
-- ------------------------------------------------------------
create or replace function public.support_meets(p_facts jsonb, p_conditions jsonb)
returns boolean language plpgsql immutable
set search_path = public as $$
declare r jsonb; v text; v_words text[]; ok boolean; v_ok boolean[] := '{}';
begin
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
    v_ok := v_ok || ok;
  end loop;
  return conditions_hold(p_conditions->>'match', p_conditions->'rules', v_ok);
end; $$;

create or replace function public.support_workflow_check()
returns trigger language plpgsql security definer
set search_path = public as $$
declare r jsonb;
begin
  if jsonb_typeof(new.conditions->'rules') is distinct from 'array' or jsonb_array_length(new.conditions->'rules') > 20
     or coalesce(new.conditions->>'match', '') not in ('all','any','mixed') then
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

-- ------------------------------------------------------------
-- 3. Forms. As in 0067 and 0069.
-- ------------------------------------------------------------
create or replace function public.check_form_automation()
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

  v_ok := new.conditions->>'match' in ('all','any','mixed') and jsonb_typeof(new.conditions->'rules') = 'array';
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

create or replace function public.run_form_automations()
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
      select conditions_hold(a.conditions->>'match', a.conditions->'rules', array_agg(form_rule_ok(r, f, new.answers) order by n))
        into v_ok from jsonb_array_elements(a.conditions->'rules') with ordinality t(r, n);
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

create or replace function public.test_form_automation(p_automation uuid, p_only_me boolean default false)
returns jsonb language plpgsql security definer
set search_path = public as $$
declare
  a         form_automations%rowtype;
  f         forms%rowtype;
  sub       form_submissions%rowtype;
  s         jsonb;
  x         jsonb;
  v_example boolean := false;
  v_matches boolean;
  v_ok      boolean := true;
  v_name    text;
  v_did     text[] := '{}';
begin
  select * into a from form_automations where id = p_automation;
  select * into f from forms where id = a.form_id;
  if f.id is null or auth.uid() is null or auth.jwt()->>'via' is not null
     or form_role(f.id, f.project_id, f.created_by, f.access, f.access_role) < 2 then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;

  -- The newest one whose task is still there, for its link.
  select * into sub from form_submissions where form_id = f.id order by task_id is null, created_at desc limit 1;
  if sub.id is not null and not (sub.answers->0 ? 'id') then
    -- From before 0067: found by the question's words, and the choice by its name.
    select jsonb_agg(e || jsonb_strip_nulls(jsonb_build_object('id', q.id, 'choice', case q.type
        when 'select' then (select o->'id' from jsonb_array_elements(q.options) o where o->>'name' = e->>'value' limit 1)
        when 'multi_select' then (select jsonb_agg(o->'id') from jsonb_array_elements(q.options) o
                                  where o->>'name' = any(string_to_array(e->>'value', ', '))) end)) order by n)
      into sub.answers from jsonb_array_elements(sub.answers) with ordinality t(e, n)
      left join lateral (select * from form_questions(f) x where x.label = e->>'label' order by x.ord limit 1) q on true;
  end if;
  if sub.id is null then
    v_example := true;
    select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', q.id, 'label', q.label,
        'value', case
          when q.type in ('select','multi_select') then coalesce(q.options->0->>'name', 'Example')
          when q.type = 'date' then current_date::text
          when q.type = 'number' then '1'
          when q.type = 'checkbox' then 'Yes'
          when q.type = 'email' then 'someone@example.com'
          when q.type = 'url' then 'https://example.com'
          else 'Example answer' end,
        'choice', case q.type when 'select' then q.options->0->'id'
                              when 'multi_select' then jsonb_build_array(q.options->0->'id') end)) order by q.ord), '[]')
      into sub.answers from form_questions(f) q;
  end if;
  select conditions_hold(a.conditions->>'match', a.conditions->'rules', array_agg(form_rule_ok(r, f, sub.answers) order by n))
    into v_matches from jsonb_array_elements(a.conditions->'rules') with ordinality t(r, n);

  for s in select * from jsonb_array_elements(a.actions) loop
    begin
      v_name := null;
      if s->>'type' in ('chat','notify') then
        x := s || jsonb_build_object('text', case s->>'type' when 'chat' then E'*Test run*\n' else 'Test run: ' end
          || case when sub.task_id is null then replace(s->>'text', '{{task}}', '(link to the task)') else s->>'text' end);
        if p_only_me is not false then
          x := x || jsonb_build_object('everyone', false, 'people',
            case when jsonb_array_length(s->'people') > 0 or s->'everyone' = 'true'::jsonb then jsonb_build_array(auth.uid()) else '[]'::jsonb end);
        end if;
        v_did := v_did || form_do(a, f, sub, x);
      elsif s->>'type' = 'assign' then
        select chat_names(array_agg(m.user_id)) into v_name from organization_members m
          where m.org_id = f.org_id and s->'people' ? m.user_id::text;
        if v_name is null then raise exception 'The people to give the task to left the workspace.' using errcode = 'P0001'; end if;
        v_did := v_did || ('would give the task to ' || v_name);
      elsif s->>'type' = 'status' then
        select name into v_name from task_statuses where id::text = s->>'value' and project_id = f.project_id;
        if v_name is null then raise exception 'The status was deleted.' using errcode = 'P0001'; end if;
        v_did := v_did || ('would set the status to ' || v_name);
      elsif s->>'type' = 'label' then
        select name into v_name from labels where id::text = s->>'value' and org_id = f.org_id;
        if v_name is null then raise exception 'The type was deleted.' using errcode = 'P0001'; end if;
        v_did := v_did || ('would add the type ' || v_name);
      elsif s->>'type' = 'priority' then
        v_did := v_did || ('would set the priority to ' || (s->>'value'));
      elsif s->>'type' = 'due' then
        v_did := v_did || ('would set the due date to ' || to_char(current_date + (s->>'days')::int, 'FMMonth FMDD'));
      end if;
    exception when others then
      v_ok := false;
      v_did := v_did || case when sqlstate in ('P0001','42501') then sqlerrm else 'An action couldn''t be done (' || (s->>'type') || ').' end;
    end;
  end loop;
  return jsonb_build_object('ok', v_ok, 'did', to_jsonb(v_did), 'example', v_example, 'matches', coalesce(v_matches, true));
end; $$;

-- ------------------------------------------------------------
-- 4. Project automations that run on a schedule. The others are checked by the
-- app: the same comparisons as evalOne in lib/automation/engine.ts.
-- ------------------------------------------------------------
create function public.task_meets(p_task uuid, p_conditions jsonb)
returns boolean language plpgsql stable
set search_path = public as $$
declare
  t      tasks%rowtype;
  r      jsonb;
  v      text;
  v_op   text;
  v_has  boolean;
  v_today date := (now() at time zone 'UTC')::date;
  v_due  date;
  v_ok   boolean[] := '{}';
begin
  if jsonb_typeof(p_conditions->'rules') is distinct from 'array' then return true; end if;
  select * into t from tasks where id = p_task;
  v_due := (t.due_date at time zone 'UTC')::date;
  for r in select * from jsonb_array_elements(p_conditions->'rules') loop
    v := coalesce(r->>'value', '');
    v_op := r->>'op';
    v_has := case r->>'field'
      when 'status' then case when v_op in ('is','is_not') then t.status_id::text = v else t.status_id is not null end
      when 'assignee' then exists (select 1 from task_assignees a where a.task_id = t.id and (v_op not in ('is','is_not') or a.user_id::text = v))
      when 'priority' then t.priority::text = v
      when 'label' then exists (select 1 from task_labels l where l.task_id = t.id and l.label_id::text = v)
      when 'due' then case v_op when 'overdue' then v_due < v_today
        when 'due_within' then v_due <= v_today + case when v ~ '^\d{1,5}$' then v::int else 0 end
        else v_due is not null end
      end;
    v_ok := v_ok || case when v_op in ('is_not','is_empty','not_has_label') then not coalesce(v_has, false) else coalesce(v_has, false) end;
  end loop;
  return conditions_hold(case p_conditions->>'op' when 'or' then 'any' when 'mixed' then 'mixed' else 'all' end, p_conditions->'rules', v_ok);
end; $$;
revoke execute on function public.task_meets(uuid, jsonb) from public, anon, authenticated;

create or replace function public.run_due_automations()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r   automations%rowtype;
  t   record;
  act jsonb;
  whenv text;
begin
  for r in select * from automations where enabled and trigger->>'type' = 'due_date' loop
    whenv := coalesce(r.trigger->'config'->>'when','today');
    for t in
      select * from tasks
      where org_id = r.org_id
        and archived_at is null
        and due_date is not null
        and not exists (select 1 from task_statuses s
                        where s.id = tasks.status_id and s.category = 'done')
        and (r.project_id is null or project_id = r.project_id)
        and (
          (whenv = 'today'   and (due_date at time zone 'UTC')::date = current_date) or
          (whenv = 'overdue' and (due_date at time zone 'UTC')::date < current_date)
        )
    loop
      continue when not task_meets(t.id, r.conditions);
      for act in select * from jsonb_array_elements(r.actions) loop
        perform apply_automation_action(r.org_id, t.id, r.created_by, act);
      end loop;
    end loop;
    update automations set run_count = run_count + 1, last_run_at = now() where id = r.id;
  end loop;
end;
$$;

commit;
