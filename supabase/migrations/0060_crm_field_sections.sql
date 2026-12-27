-- A field can be in a section, such as "Health": a card of its own on the
-- record's page. Without one it's with the details, as before.
begin;

alter table public.crm_fields add column section text check (char_length(btrim(section)) between 1 and 60);
grant insert (section), update (section) on public.crm_fields to authenticated;

-- As in 0032, now also when a field goes to another section.
drop trigger trg_log_change on public.crm_fields;
create trigger trg_log_change after update on public.crm_fields
  for each row when ((old.label, old.options, old.required, old.hidden, old.applies_to, old.section)
    is distinct from (new.label, new.options, new.required, new.hidden, new.applies_to, new.section))
  execute function public.log_crm_change('field');

commit;
