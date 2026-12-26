-- ============================================================
-- Forms: a page of questions whose answers become a task. Questions fill in
-- the task's own properties and the project's custom fields. Requires 0031.
-- Safe to apply before or after deploying the matching app version; until it
-- is applied, the forms page says so.
-- ============================================================

create table public.forms (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations(id) on delete cascade,
  project_id   uuid not null references public.projects(id) on delete cascade,
  title        text not null check (char_length(btrim(title)) between 1 and 200),
  description  text not null default '' check (char_length(description) <= 5000),
  -- [{"id","to","label","help","required", "field_id" | "kind"}]; "to" is
  -- title, description, priority, start_date, due_date, label, field or answer.
  questions    jsonb not null default '[]'::jsonb
               check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) <= 100
                      and octet_length(questions::text) <= 131072),
  button       text not null default 'Submit' check (char_length(btrim(button)) between 1 and 40),
  thanks       text not null default '' check (char_length(thanks) <= 1000),
  -- What every task made from the form starts with.
  status_id    uuid references public.task_statuses(id) on delete set null,
  priority     text not null default 'none' check (priority in ('urgent','high','medium','low','none')),
  assignee_ids uuid[] not null default '{}' check (cardinality(assignee_ids) <= 50),
  -- link: anyone who has it. workspace: members, signed in.
  audience     text not null default 'link' check (audience in ('link','workspace')),
  open         boolean not null default true,
  token        text not null unique default replace(gen_random_uuid()::text, '-', ''),
  created_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index forms_project_idx on public.forms(project_id, created_at);
create index forms_org_idx on public.forms(org_id);
create trigger trg_touch before update on public.forms
  for each row execute function public.touch_updated_at();

-- True when the project belongs to that workspace.
create function public.project_in_org(p_project uuid, p_org uuid)
returns boolean language sql security definer stable
set search_path = public as $$
  select exists (select 1 from projects where id = p_project and org_id = p_org);
$$;
revoke execute on function public.project_in_org(uuid, uuid) from public, anon;
grant  execute on function public.project_in_org(uuid, uuid) to authenticated;

alter table public.forms enable row level security;
create policy "forms: read" on public.forms
  for select to authenticated using (can_access_project(project_id));
create policy "forms: add" on public.forms
  for insert to authenticated with check (
    can_write_project(project_id) and project_in_org(project_id, org_id));
create policy "forms: change" on public.forms
  for update to authenticated using (can_write_project(project_id)) with check (can_write_project(project_id));
create policy "forms: remove" on public.forms
  for delete to authenticated using (can_write_project(project_id));
revoke all on public.forms from anon, authenticated;
grant select, delete on public.forms to authenticated;
grant insert (org_id, project_id, title, description, questions, button, thanks, status_id, priority,
              assignee_ids, audience, open) on public.forms to authenticated;
grant update (title, description, questions, button, thanks, status_id, priority,
              assignee_ids, audience, open) on public.forms to authenticated;

create table public.form_submissions (
  -- Chosen by the sender, so sending twice counts once.
  id         uuid primary key,
  form_id    uuid not null references public.forms(id) on delete cascade,
  task_id    uuid references public.tasks(id) on delete set null,
  -- [{"label","value"}] as shown to people, kept even when the form changes.
  answers    jsonb not null,
  user_id    uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index form_submissions_form_idx on public.form_submissions(form_id, created_at desc);
create index form_submissions_task_idx on public.form_submissions(task_id);

alter table public.form_submissions enable row level security;
-- The subquery runs as the caller, so it only finds forms they can read.
create policy "submissions: read" on public.form_submissions
  for select to authenticated using (exists (select 1 from public.forms f where f.id = form_id));
create policy "submissions: remove" on public.form_submissions
  for delete to authenticated using (
    exists (select 1 from public.forms f where f.id = form_id and can_write_project(f.project_id)));
revoke all on public.form_submissions from anon, authenticated;
grant select, delete on public.form_submissions to authenticated;

-- ------------------------------------------------------------
-- The questions as they work now: a field deleted since, or one of another
-- project, drops out. Adds each one's type and choices.
-- ------------------------------------------------------------
create function public.form_questions(p_form public.forms)
returns table (id text, target text, field_id uuid, label text, help text, required boolean,
               type text, options jsonb, ord bigint)
language sql stable
set search_path = public as $$
  select q->>'id', q->>'to', cf.id,
         coalesce(nullif(btrim(q->>'label'), ''), cf.name, 'Question'), coalesce(q->>'help', ''),
         q->'required' = 'true'::jsonb,
         case q->>'to'
           when 'title' then 'text'
           when 'description' then 'long_text'
           when 'priority' then 'select'
           when 'label' then 'select'
           when 'start_date' then 'date'
           when 'due_date' then 'date'
           when 'field' then cf.type
           else case when q->>'kind' in ('long_text','email') then q->>'kind' else 'text' end
         end,
         case q->>'to'
           when 'priority' then '[{"id":"urgent","name":"Urgent"},{"id":"high","name":"High"},{"id":"medium","name":"Medium"},{"id":"low","name":"Low"}]'::jsonb
           when 'label' then (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name) order by l.name), '[]'::jsonb)
                              from labels l where l.org_id = p_form.org_id)
           when 'field' then (select coalesce(jsonb_agg(jsonb_build_object('id', o->>'id', 'name', o->>'name') order by n), '[]'::jsonb)
                              from jsonb_array_elements(cf.options) with ordinality x(o, n))
           else '[]'::jsonb
         end,
         i
  from jsonb_array_elements(p_form.questions) with ordinality e(q, i)
  left join custom_fields cf
    on q->>'to' = 'field' and cf.id::text = q->>'field_id' and cf.org_id = p_form.org_id
   and (cf.project_id is null or cf.project_id = p_form.project_id)
  where jsonb_typeof(q) = 'object' and q->>'id' is not null
    and (q->>'to' in ('title','description','priority','start_date','due_date','label','answer') or cf.id is not null)
  order by i;
$$;
revoke execute on function public.form_questions(public.forms) from public, anon, authenticated;

-- What the form's page shows. {"state"} is open, closed, signin or missing.
create function public.get_form(p_token text)
returns jsonb language plpgsql security definer stable
set search_path = public as $$
declare f forms%rowtype;
begin
  select x.* into f from forms x join projects p on p.id = x.project_id and not p.archived
    where x.token = p_token;
  if f.id is null then return '{"state":"missing"}'; end if;
  if f.audience = 'workspace' then
    if auth.uid() is null then return '{"state":"signin"}'; end if;
    if not is_org_member(f.org_id) then return '{"state":"missing"}'; end if;
  end if;
  if not f.open then return jsonb_build_object('state', 'closed', 'title', f.title); end if;
  return jsonb_build_object(
    'state', 'open', 'title', f.title, 'description', f.description, 'button', f.button,
    'questions', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', q.id, 'label', q.label, 'help', q.help, 'required', q.required,
        'type', q.type, 'options', q.options) order by q.ord), '[]'::jsonb)
      from form_questions(f) q));
end; $$;
revoke execute on function public.get_form(text) from public;
grant  execute on function public.get_form(text) to anon, authenticated;

-- Checks the answers ({question id: value}) and makes the task. Anyone may
-- call this for a public form, so nothing in p_answers is trusted.
create function public.submit_form(p_token text, p_id uuid, p_answers jsonb)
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
    v_seen := v_seen || jsonb_build_object('label', q.label, 'value', shown);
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
revoke execute on function public.submit_form(text, uuid, jsonb) from public;
grant  execute on function public.submit_form(text, uuid, jsonb) to anon, authenticated;
