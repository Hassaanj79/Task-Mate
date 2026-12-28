-- A deal is only won with at least one product, next to its Stripe link (0064).
-- Deals won before this, and history brought over from elsewhere, stay as they are.
create or replace function public.check_crm_deal()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_link text := btrim(coalesce(new.properties->>'stripe_url', ''));
  v_before text := case when tg_op = 'UPDATE' then btrim(coalesce(old.properties->>'stripe_url', '')) else '' end;
  v_enters boolean;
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
  if (select kind from crm_stages where id = new.stage_id) = 'won' then
    if tg_op = 'INSERT' then
      v_enters := new.hubspot_id is null and new.created_at >= now();
    else
      v_enters := (select kind from crm_stages where id = old.stage_id) is distinct from 'won';
    end if;
    if v_enters then
      if v_link = '' and new.products is null then
        raise exception 'Add the Stripe link and at least one product to mark this deal as won' using errcode = 'P0001';
      elsif v_link = '' then
        raise exception 'Add the Stripe link to mark this deal as won' using errcode = 'P0001';
      elsif new.products is null then
        raise exception 'Add at least one product to mark this deal as won' using errcode = 'P0001';
      end if;
    elsif tg_op = 'UPDATE' then
      if v_link = '' and v_before <> '' then
        raise exception 'A won deal needs its Stripe link' using errcode = 'P0001';
      elsif new.products is null and old.products is not null then
        raise exception 'A won deal needs at least one product' using errcode = 'P0001';
      end if;
    end if;
  end if;
  return new;
end; $$;
