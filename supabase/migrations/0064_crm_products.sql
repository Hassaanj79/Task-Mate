-- What a deal sells, and proof of payment for the ones that are won.
begin;

-- ------------------------------------------------------------
-- 1. The products the workspace sells. Everyone in the CRM picks from them,
-- admins keep the list.
-- ------------------------------------------------------------
create table public.crm_products (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 200),
  price      numeric(12,2) not null default 0 check (price >= 0),
  billing    text not null default 'once' check (billing in ('once','month','year')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index crm_products_name_idx on public.crm_products(org_id, lower(btrim(name)));
create trigger trg_touch before update on public.crm_products
  for each row execute function public.touch_updated_at();
create trigger trg_log after insert or update or delete on public.crm_products
  for each row execute function public.log_crm_change('product');

alter table public.crm_products enable row level security;
create policy "crm: read" on public.crm_products for select to authenticated using (can_use_crm(org_id));
create policy "crm: admins add" on public.crm_products for insert to authenticated
  with check (has_org_role(org_id, array['owner','admin']));
create policy "crm: admins change" on public.crm_products for update to authenticated
  using (has_org_role(org_id, array['owner','admin']));
create policy "crm: admins delete" on public.crm_products for delete to authenticated
  using (has_org_role(org_id, array['owner','admin']));

revoke all on public.crm_products from anon, authenticated;
grant select, delete on public.crm_products to authenticated;
grant insert (org_id, name, price, billing), update (name, price, billing) on public.crm_products to authenticated;

-- ------------------------------------------------------------
-- 2. The products of a deal: [{"product_id", "name", "billing", "quantity", "price"}].
-- With their own name and price, so changing the list leaves earlier deals as
-- they were sold. On the deal itself, so the change log shows them.
-- ------------------------------------------------------------
alter table public.crm_deals add column products jsonb;
grant insert (products), update (products) on public.crm_deals to authenticated;

-- ------------------------------------------------------------
-- 3. A deal is only won with a Stripe link, whichever way it's moved. Deals won
-- before this, and history brought over from elsewhere, stay as they are.
-- ------------------------------------------------------------
create function public.check_crm_deal()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_link text := btrim(coalesce(new.properties->>'stripe_url', ''));
  v_before text := case when tg_op = 'UPDATE' then btrim(coalesce(old.properties->>'stripe_url', '')) else '' end;
  p jsonb;
begin
  if new.products is not null and (tg_op = 'INSERT' or new.products is distinct from old.products) then
    if jsonb_typeof(new.products) <> 'array' then
      raise exception 'The products of a deal are a list' using errcode = 'P0001';
    end if;
    if jsonb_array_length(new.products) > 50 then
      raise exception 'A deal can have up to 50 products' using errcode = 'P0001';
    end if;
    for p in select * from jsonb_array_elements(new.products) loop
      if (jsonb_typeof(p) = 'object'
          and char_length(p->>'name') between 1 and 200
          and char_length(p->>'product_id') <= 36
          and p->>'billing' in ('once','month','year')
          and p->>'quantity' ~ '^[1-9]\d{0,4}$'
          and p->>'price' ~ '^\d{1,9}(\.\d{1,2})?$') is not true then
        raise exception 'Check the quantity and price of each product' using errcode = 'P0001';
      end if;
    end loop;
    if jsonb_array_length(new.products) = 0 then new.products := null; end if;
  end if;

  if v_link <> '' and v_link <> v_before and v_link !~* '^https://([a-z0-9-]+\.)*stripe\.com/\S+$' then
    raise exception 'The Stripe link has to start with https:// and be on stripe.com' using errcode = 'P0001';
  end if;
  if v_link = '' and (select kind from crm_stages where id = new.stage_id) = 'won' then
    if tg_op = 'INSERT' then
      if new.hubspot_id is null and new.created_at >= now() then
        raise exception 'Add the Stripe link to mark this deal as won' using errcode = 'P0001';
      end if;
    elsif v_before <> '' then
      raise exception 'A won deal needs its Stripe link' using errcode = 'P0001';
    elsif (select kind from crm_stages where id = old.stage_id) is distinct from 'won' then
      raise exception 'Add the Stripe link to mark this deal as won' using errcode = 'P0001';
    end if;
  end if;
  return new;
end; $$;
revoke execute on function public.check_crm_deal() from public, anon, authenticated;
create trigger trg_check_deal before insert or update on public.crm_deals
  for each row execute function public.check_crm_deal();

commit;
