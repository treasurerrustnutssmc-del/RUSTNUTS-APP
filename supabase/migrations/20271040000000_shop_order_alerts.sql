-- Shop order alerts. Make emails the buyer their invoice and nobody else, so the shop runner only found
-- a new order by checking the Orders sheet or the app (29 Nov 2026: Chris never heard about Diesel's
-- order). Now each named shop runner gets a phone alert the moment an order is placed, whether or not
-- Make has taken it yet. Not the board seats who can also run the shop: they'd get every order. Not a
-- runner's own order. Goes on the Club news channel like any other club push; tapping opens the order.

-- "$222", or "$65.50" when there are cents.
create or replace function private.shop_dollars(cents int)
returns text language sql immutable set search_path = '' as $$
  select '$' || case when cents % 100 = 0 then (cents / 100)::text else to_char(cents / 100.0, 'FM999999990.00') end;
$$;

create or replace function private.push_shop_order_placed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  who text := (select private.short_name(m) from public.members m where m.id = new.member_id);
begin
  insert into private.push_outbox (member_id, dedupe_key, title, body, data)
  select r.member_id, 'shop-order:' || new.id, 'New shop order',
    coalesce(who, new.buyer_name) || ' ordered ' || private.shop_dollars(new.subtotal_cents + new.shipping_cents) || ' of gear, '
      || case when new.delivery = 'ship' then 'to be posted' else 'to collect at a club meeting' end || '. Not paid yet.',
    jsonb_build_object('kind', 'shop-order', 'orderId', new.id)
  from public.shop_runners r
  join public.members m on m.id = r.member_id
  where m.approval = 'approved' and r.member_id <> new.member_id
  on conflict (member_id, dedupe_key) do nothing;
  return new;
end;
$$;

drop trigger if exists shop_orders_push_placed on public.shop_orders;
create trigger shop_orders_push_placed after insert on public.shop_orders
  for each row execute function private.push_shop_order_placed();

revoke all on function private.shop_dollars(int), private.push_shop_order_placed() from public, anon, authenticated;
