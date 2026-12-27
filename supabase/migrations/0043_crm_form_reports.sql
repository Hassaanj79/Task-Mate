-- ============================================================
-- What customers send through a form shows on their company in the CRM: the
-- task made from the answers is linked to the contact with the email address
-- given, and to their company. Without a known address, a company with exactly
-- the name given is used. Requires 0035 and 0040. Run it as a whole; running
-- it again does no harm.
-- ============================================================
begin;

create or replace function public.link_form_to_crm()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_title text; v_contact uuid; v_company uuid; v_found uuid[];
begin
  if new.task_id is null then return null; end if;
  select f.org_id, f.title into v_org, v_title from forms f where f.id = new.form_id;
  -- Forms can't set a task's type, but a bug form is about bugs.
  if v_title ~* '\mbugs?\M' then
    update tasks set type = 'bug' where id = new.task_id and type = 'task';
  end if;

  select c.id, c.company_id into v_contact, v_company
    from jsonb_array_elements(new.answers) a join crm_contacts c
      on c.org_id = v_org and lower(c.email) = lower(btrim(a->>'value'))
    order by c.company_id is null, c.created_at limit 1;
  if v_company is null then
    select array_agg(distinct c.id) into v_found
      from jsonb_array_elements(new.answers) a join crm_companies c
        on c.org_id = v_org and lower(btrim(c.name)) = lower(btrim(a->>'value'))
      where a->>'label' ~* '\m(company|shop|store|business)\M';
    if cardinality(v_found) = 1 then v_company := v_found[1]; end if;
  end if;

  if v_company is not null then
    insert into crm_links (org_id, company_id, task_id) values (v_org, v_company, new.task_id) on conflict do nothing;
  end if;
  if v_contact is not null then
    insert into crm_links (org_id, contact_id, task_id) values (v_org, v_contact, new.task_id) on conflict do nothing;
  end if;
  return null;
exception when others then
  -- The answers matter more than the link.
  raise warning 'form not linked to the CRM: %', sqlerrm;
  return null;
end; $$;
revoke execute on function public.link_form_to_crm() from public, anon, authenticated;
drop trigger if exists trg_link_crm on public.form_submissions;
create trigger trg_link_crm after insert on public.form_submissions
  for each row execute function public.link_form_to_crm();

-- Answers that came in before.
insert into public.crm_links (org_id, contact_id, task_id)
  select distinct c.org_id, c.id, s.task_id from public.form_submissions s join public.forms f on f.id = s.form_id
    cross join jsonb_array_elements(s.answers) a
    join public.crm_contacts c on c.org_id = f.org_id and lower(c.email) = lower(btrim(a->>'value'))
    where s.task_id is not null
  on conflict do nothing;
insert into public.crm_links (org_id, company_id, task_id)
  select distinct c.org_id, c.company_id, l.task_id from public.crm_links l join public.crm_contacts c on c.id = l.contact_id
    where c.company_id is not null and l.task_id in (select s.task_id from public.form_submissions s)
  on conflict do nothing;

commit;
