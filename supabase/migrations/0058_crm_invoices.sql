-- Invoices of a company, as the GetRepair admin panel sends them through the
-- API. Only shown here: nobody types one in or changes one by hand.
begin;

create table public.crm_invoices (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  company_id  uuid not null,
  -- What the panel calls it. Sent again, the same invoice is updated.
  external_id text not null check (char_length(external_id) between 1 and 200),
  number      text check (char_length(number) <= 100),
  status      text not null check (char_length(status) between 1 and 60),
  amount      numeric(14,2) not null,
  currency    text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  issued_on   date not null,
  due_on      date,
  paid_on     date,
  description text check (char_length(description) <= 1000),
  url         text check (url ~ '^https://' and char_length(url) <= 2000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  foreign key (org_id, company_id) references public.crm_companies(org_id, id) on delete cascade,
  unique (org_id, external_id)
);
create index crm_invoices_company_idx on public.crm_invoices(org_id, company_id, issued_on desc);
create trigger trg_touch before update on public.crm_invoices
  for each row execute function public.touch_updated_at();

alter table public.crm_invoices enable row level security;
create policy "crm: read" on public.crm_invoices for select to authenticated using (can_use_crm(org_id));
create policy "crm: add by api" on public.crm_invoices for insert to authenticated
  with check (can_use_crm(org_id) and crm_via() <> 'app');
create policy "crm: change by api" on public.crm_invoices for update to authenticated
  using (can_use_crm(org_id) and crm_via() <> 'app') with check (can_use_crm(org_id) and crm_via() <> 'app');

revoke all on public.crm_invoices from anon, authenticated;
grant select on public.crm_invoices to authenticated;
-- Sending one again writes every column it was sent with.
grant insert (org_id, company_id, external_id, number, status, amount, currency, issued_on, due_on, paid_on, description, url),
      update (org_id, company_id, external_id, number, status, amount, currency, issued_on, due_on, paid_on, description, url)
  on public.crm_invoices to authenticated;

commit;
