-- Tasks linked to companies, contacts and deals of the CRM.
-- Needs 0029 and 0033. Run it once, as a whole.
begin;

-- One row links one record to one thing from another part of the app. A task is
-- the only such thing now. Chat adds a column of its own (say channel_id) and
-- counts it in crm_links_thing; the rest stays as it is.
create table public.crm_links (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  company_id uuid,
  contact_id uuid,
  deal_id    uuid,
  task_id    uuid references public.tasks(id) on delete cascade,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (org_id, company_id) references public.crm_companies(org_id, id) on delete cascade,
  foreign key (org_id, contact_id) references public.crm_contacts(org_id, id) on delete cascade,
  foreign key (org_id, deal_id) references public.crm_deals(org_id, id) on delete cascade,
  constraint crm_links_record check (num_nonnulls(company_id, contact_id, deal_id) = 1),
  constraint crm_links_thing check (num_nonnulls(task_id) = 1),
  unique (task_id, company_id),
  unique (task_id, contact_id),
  unique (task_id, deal_id)
);
create index crm_links_company_idx on public.crm_links(org_id, company_id) where company_id is not null;
create index crm_links_contact_idx on public.crm_links(org_id, contact_id) where contact_id is not null;
create index crm_links_deal_idx on public.crm_links(org_id, deal_id) where deal_id is not null;

-- A link shows only to people who have the CRM and can open the task: tasks of
-- private projects stay private.
alter table public.crm_links enable row level security;
create policy "crm: read" on public.crm_links for select to authenticated
  using (can_use_crm(org_id) and can_access_task(task_id));
create policy "crm: link" on public.crm_links for insert to authenticated
  with check (can_use_crm(org_id) and can_write_task(task_id)
    and exists (select 1 from public.tasks t where t.id = task_id and t.org_id = crm_links.org_id));
create policy "crm: unlink" on public.crm_links for delete to authenticated
  using (can_use_crm(org_id) and can_write_task(task_id));
revoke all on public.crm_links from anon, authenticated;
grant select, delete on public.crm_links to authenticated;
grant insert (org_id, company_id, contact_id, deal_id, task_id) on public.crm_links to authenticated;

-- In the record's history, which everyone with the CRM reads, a task of a
-- private project goes without its title. In the task's, which guests can read,
-- the record goes without its name.
create function public.log_crm_link()
returns trigger language plpgsql security definer
set search_path = public as $$
declare
  l crm_links := case when tg_op = 'DELETE' then old else new end;
  v_entity text := case when l.company_id is not null then 'company' when l.contact_id is not null then 'contact' else 'deal' end;
  v_record uuid := coalesce(l.company_id, l.contact_id, l.deal_id);
  v_name text; v_task text; v_via text := crm_via();
  v_action text := case tg_op when 'INSERT' then 'linked_crm' else 'unlinked_crm' end;
  v_actor uuid := (select p.id from profiles p where p.id = auth.uid());
begin
  v_name := case v_entity when 'company' then (select name from crm_companies where id = v_record)
                          when 'contact' then (select name from crm_contacts where id = v_record)
                          else (select name from crm_deals where id = v_record) end;
  select case when p.visibility = 'workspace' then t.title else 'a task in a private project' end into v_task
    from tasks t join projects p on p.id = t.project_id where t.id = l.task_id;

  -- A deleted record or task has its own entry, or none left to add to.
  if v_name is not null and exists (select 1 from organizations where id = l.org_id) then
    v_task := coalesce(v_task, 'a deleted task');
    insert into crm_changes (org_id, entity, record_id, label, action, changes, actor_id, via, api_key)
    values (l.org_id, v_entity, v_record, left(v_name, 200), 'updated',
            jsonb_build_object('task', case tg_op when 'INSERT' then jsonb_build_array(null, v_task) else jsonb_build_array(v_task, null) end),
            case when v_via not in ('workflow','routing') then v_actor end, v_via,
            case when v_via in ('workflow','routing') then substr(current_setting('crm.by', true), length(v_via) + 2)
                 when v_via <> 'app' then (select k.name from api_keys k where k.id::text = auth.jwt()->>'api_key') end);
  end if;
  -- A deal is linked together with its company and contact: one line for all.
  if v_actor is not null and v_via not in ('workflow','routing') and exists (select 1 from tasks where id = l.task_id)
     and not exists (select 1 from activity_log a where a.task_id = l.task_id and a.actor_id = v_actor
       and a.action = v_action and a.created_at > now() - interval '5 seconds') then
    insert into activity_log (org_id, task_id, actor_id, action)
    values (l.org_id, l.task_id, v_actor, v_action);
  end if;
  return null;
end; $$;
revoke execute on function public.log_crm_link() from public, anon, authenticated;
create trigger trg_log after insert or delete on public.crm_links
  for each row execute function public.log_crm_link();

-- As in 0033, now also linking the task a workflow makes.
create or replace function public.crm_step(r public.crm_runs, w public.crm_workflows, st jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_table text := case r.entity when 'company' then 'crm_companies' when 'contact' then 'crm_contacts' else 'crm_deals' end;
  rec jsonb; v_owner uuid; v_who uuid; v_people uuid[]; v_id uuid; v_text text; v_field text; v_day date;
  v_company uuid; v_contact uuid; v_deal uuid; v_zone text := 'UTC'; stg crm_stages; v_cast text; v_url text;
begin
  execute format('select to_jsonb(d) from %I d where d.org_id = $1 and d.id = $2', v_table) into rec using r.org_id, r.record_id;
  if rec is null then raise exception 'The record is gone'; end if;
  v_owner := (rec->>'owner_id')::uuid;
  v_company := case r.entity when 'company' then r.record_id else (rec->>'company_id')::uuid end;
  v_contact := case r.entity when 'contact' then r.record_id else (rec->>'contact_id')::uuid end;
  v_deal := case r.entity when 'deal' then r.record_id end;
  rec := coalesce((select jsonb_object_agg(lower(key), value) from jsonb_each(rec->'properties')), '{}') || rec
    || jsonb_build_object(
      'owner', (select coalesce(full_name, email) from profiles where id = v_owner),
      'company', (select name from crm_companies where org_id = r.org_id and id = v_company),
      'contact', (select name from crm_contacts where org_id = r.org_id and id = v_contact),
      'stage', (select name from crm_stages where id = (rec->>'stage_id')::uuid));
  select z.name into v_zone from profiles p join pg_timezone_names z on z.name = p.timezone where p.id = coalesce(v_owner, w.created_by);
  v_day := (now() at time zone coalesce(v_zone, 'UTC'))::date + coalesce((st->>'days')::int, 0);
  -- "owner", a member's id, or nobody.
  v_who := case when st->>'who' = 'owner' then v_owner
                when st->>'who' ~ '^[0-9a-f-]{36}$' then (st->>'who')::uuid end;
  if v_who is not null and not exists (select 1 from organization_members where org_id = r.org_id and user_id = v_who and role <> 'guest') then
    v_who := null;
  end if;

  case st->>'type'
  when 'assign' then
    if v_owner is not null and coalesce((st->>'only_empty')::boolean, false) then return 'Kept its owner'; end if;
    select array_agg(x::uuid) into v_people from jsonb_array_elements_text(coalesce(st->'people', '[]')) x;
    v_who := crm_pick(r.org_id, w.id || ':' || r.step, coalesce(st->>'how', 'turns'), coalesce(v_people, '{}'),
                      coalesce((st->>'in_hours')::boolean, false), v_company);
    if v_who is null then raise exception 'Nobody was free to take it'; end if;
    if v_who is distinct from v_owner then
      execute format('update %I set owner_id = $1 where id = $2', v_table) using v_who, r.record_id;
      perform crm_tell(r.org_id, array[v_who], 'assigned', format('made you the owner of a %s', r.entity), r.entity, r.record_id, r.label);
    end if;
    return 'Owner: ' || (select coalesce(full_name, email) from profiles where id = v_who);

  when 'set' then
    v_field := st->>'field';
    if v_field like 'p:_%' then
      v_field := substr(v_field, 3);
      execute format('update %I set properties = case when $1 = ''null''::jsonb then properties - $2 else properties || jsonb_build_object($2, $1) end where id = $3', v_table)
        using coalesce(nullif(st->'value', '""'::jsonb), 'null'::jsonb), v_field, r.record_id;
    elsif v_field = 'stage_id' and r.entity = 'deal' then
      -- Checked here: the database itself would only find out at the very end, and refuse the whole change.
      select * into stg from crm_stages where org_id = r.org_id and id::text = st->>'value';
      if stg.id is null then raise exception 'That stage is gone'; end if;
      update crm_deals set pipeline_id = stg.pipeline_id, stage_id = stg.id where id = r.record_id;
      return 'Stage: ' || stg.name;
    elsif v_field in ('lifecycle','description') and r.entity <> 'deal'
       or v_field in ('amount','close_date','description','lost_reason') and r.entity = 'deal'
       or v_field in ('industry','city','state','zip','country') and r.entity = 'company'
       or v_field = 'job_title' and r.entity = 'contact' then
      v_cast := case v_field when 'amount' then '::numeric' when 'close_date' then '::date' else '' end;
      if v_field = 'close_date' and coalesce(st->>'value', '') ~ '^\d{1,4}$' then
        st := st || jsonb_build_object('value', (now() at time zone coalesce(v_zone, 'UTC'))::date + (st->>'value')::int);
      end if;
      execute format('update %I set %I = nullif($1, '''')%s where id = $2', v_table, v_field, v_cast)
        using st->>'value', r.record_id;
    else raise exception 'This field can''t be set'; end if;
    return 'Changed a field';

  when 'followup' then
    v_text := left(crm_fill(st->>'title', rec), 500);
    insert into crm_activities (org_id, type, subject, body, due_date, company_id, contact_id, deal_id, owner_id, created_by)
      values (r.org_id, 'task', v_text, nullif(crm_fill(st->>'text', rec), ''), v_day, v_company, v_contact, v_deal, v_who, null);
    if v_who is not null then
      perform crm_tell(r.org_id, array[v_who], 'assigned', 'gave you a follow-up', r.entity, r.record_id, r.label, v_text);
    end if;
    return 'Follow-up: ' || v_text;

  when 'note' then
    insert into crm_activities (org_id, type, body, company_id, contact_id, deal_id, created_by)
      values (r.org_id, 'note', crm_fill(st->>'text', rec), v_company, v_contact, v_deal, null);
    return 'Added a note';

  when 'task' then
    if not exists (select 1 from projects where org_id = r.org_id and id::text = st->>'project_id' and not archived) then
      raise exception 'The project is gone or archived';
    end if;
    v_text := left(crm_fill(st->>'title', rec), 500);
    v_url := w.app_url || '/' || (select slug from organizations where id = r.org_id) || '/crm/'
      || case r.entity when 'company' then 'companies' else r.entity || 's' end || '/' || r.record_id;
    insert into tasks (org_id, project_id, status_id, title, description, priority, assignee_id, due_date, position, created_by)
      select r.org_id, p.id, s.id, v_text,
        jsonb_build_object('type', 'doc', 'content', jsonb_strip_nulls(jsonb_build_array(
          case when crm_fill(st->>'text', rec) <> '' then jsonb_build_object('type', 'paragraph', 'content',
            jsonb_build_array(jsonb_build_object('type', 'text', 'text', crm_fill(st->>'text', rec)))) else jsonb_build_object('type', 'paragraph') end,
          jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
            jsonb_build_object('type', 'text', 'text', 'CRM: '),
            jsonb_build_object('type', 'text', 'text', r.label, 'marks', case when v_url is not null then
              jsonb_build_array(jsonb_build_object('type', 'link', 'attrs', jsonb_build_object('href', v_url))) end)))))),
        coalesce(nullif(st->>'priority', ''), 'none')::task_priority, v_who,
        case when st ? 'days' then v_day::timestamp at time zone 'UTC' end,
        coalesce((select max(position) from tasks t where t.project_id = p.id and t.parent_id is null and t.status_id is not distinct from s.id), 0) + 1000,
        coalesce(w.created_by, (select user_id from organization_members where org_id = r.org_id and role = 'owner' limit 1))
      from projects p
      left join lateral (select x.id from task_statuses x where x.project_id = p.id
        order by (x.category <> 'todo'), x.position limit 1) s on true
      where p.id::text = st->>'project_id'
      returning id into v_id;
    insert into crm_links (org_id, task_id, company_id, created_by) select r.org_id, v_id, v_company, null where v_company is not null;
    insert into crm_links (org_id, task_id, contact_id, created_by) select r.org_id, v_id, v_contact, null where v_contact is not null;
    insert into crm_links (org_id, task_id, deal_id, created_by) select r.org_id, v_id, v_deal, null where v_deal is not null;
    if v_who is not null then
      perform crm_tell(r.org_id, array[v_who], 'assigned', 'gave you a task', r.entity, r.record_id, r.label, v_text, v_id);
    end if;
    return 'Task: ' || v_text;

  when 'deal' then
    if r.entity = 'deal' then raise exception 'It is a deal already'; end if;
    select * into stg from crm_stages where org_id = r.org_id and id::text = st->>'stage_id';
    if stg.id is null then raise exception 'That stage is gone'; end if;
    if exists (select 1 from crm_deals d join crm_stages s on s.id = d.stage_id where d.org_id = r.org_id and s.kind = 'open'
        and d.pipeline_id = stg.pipeline_id
        and case r.entity when 'contact' then d.contact_id = v_contact else d.company_id = v_company end) then
      return 'It already has an open deal';
    end if;
    v_text := left(coalesce(nullif(crm_fill(st->>'title', rec), ''), r.label), 300);
    insert into crm_deals (org_id, name, pipeline_id, stage_id, amount, company_id, contact_id, owner_id, created_by)
      values (r.org_id, v_text, stg.pipeline_id, stg.id, nullif(st->>'amount', '')::numeric, v_company, v_contact, v_owner, null);
    return 'Deal: ' || v_text;

  when 'tell' then
    v_people := case st->>'who' when 'admins' then
        (select array_agg(user_id) from organization_members where org_id = r.org_id and role in ('owner','admin'))
      when 'team' then (select array_agg(user_id) from organization_members where org_id = r.org_id and role <> 'guest')
      else array_remove(array[v_who], null) end;
    if coalesce(cardinality(v_people), 0) = 0 then return 'Nobody to tell'; end if;
    perform crm_tell(r.org_id, v_people, 'updates', 'has news about', r.entity, r.record_id, r.label, crm_fill(st->>'text', rec));
    return 'Told ' || case when cardinality(v_people) = 1 then (select coalesce(full_name, email) from profiles where id = v_people[1])
                           else cardinality(v_people) || ' people' end;
  else raise exception 'Unknown step';
  end case;
end; $$;

commit;
