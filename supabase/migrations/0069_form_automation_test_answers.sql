-- ============================================================
-- As in 0068, but a test run also uses responses from before automations were
-- there (0067), with the link to their task. Requires 0068. Run it once, as a
-- whole.
-- ============================================================
begin;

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
  select case a.conditions->>'match' when 'any' then bool_or(form_rule_ok(r, f, sub.answers)) else bool_and(form_rule_ok(r, f, sub.answers)) end
    into v_matches from jsonb_array_elements(a.conditions->'rules') r;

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

commit;
