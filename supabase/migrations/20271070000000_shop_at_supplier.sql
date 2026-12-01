-- The club shop: an "At the supplier" stage. A paid order waits for Monday morning's weekly purchase
-- order; once that has gone out, every paid order in it is At the supplier until it comes back to be
-- posted or collected. Chris (2 Dec 2026): "purchase orders only go out weekly on a Monday morning,
-- there is a Make automation for it."
--
-- Two ways to move orders on, both only ever from Paid:
--   * public.send_shop_orders_to_supplier(): the people who run the shop press "Mark this week's order as
--     sent" in the app. Every paid order moves. Mirrors sendOrdersToSupplierProblem in src/domain/shop.ts.
--   * public.shop_orders_to_supplier(uuid[]): for the shop-supplier Edge Function only (service role),
--     which Chris's Monday Make scenario calls once the purchase order has gone. With a list of order ids
--     only those move; with none, every paid order does. Any id that isn't Paid is left as it is.
--
-- Posting or collecting still works from Paid (stock, no supplier) as well as from At the supplier
-- (public.hand_over_shop_order is changed below). Cancelling stays as it was: held or sent only.
--
-- Safe to run twice. This file changes no data. Moving the one order that is already at the supplier is a
-- separate one-line step, run after this and checked before and after (see the pull request).

-- The new status. Only a column check mentions the list, so drop it and put it back with the new word.
alter table public.shop_orders drop constraint if exists shop_orders_status_check;
alter table public.shop_orders add constraint shop_orders_status_check
  check (status in ('held', 'sent', 'paid', 'at_supplier', 'posted', 'collected', 'cancelled'));

-- Paid orders to At the supplier: the ones named, or all of them when none are named. Returns how many moved.
create or replace function private.orders_to_supplier(p_orders uuid[])
returns int language plpgsql security definer set search_path = '' as $$
declare moved int;
begin
  update public.shop_orders set status = 'at_supplier'
  where status = 'paid' and (p_orders is null or id = any (p_orders));
  get diagnostics moved = row_count;
  return moved;
end;
$$;

-- The button: the people who run the shop, every paid order.
create or replace function public.send_shop_orders_to_supplier()
returns int language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_runs_shop();
  return private.orders_to_supplier(null);
end;
$$;

-- Make: the service role only. No list means every paid order.
create or replace function public.shop_orders_to_supplier(p_orders uuid[])
returns int language sql security definer set search_path = '' as $$
  select private.orders_to_supplier(p_orders);
$$;

-- Posted or collected, once paid: straight from Paid, or back from the supplier.
create or replace function public.hand_over_shop_order(p_order uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.shop_orders;
begin
  perform private.require_member();
  o := private.shop_order(p_order);
  if not private.runs_shop() then raise exception 'Only the people who run the shop can do that.'; end if;
  if o.status not in ('paid', 'at_supplier') then raise exception 'Mark it paid first.'; end if;
  update public.shop_orders set status = case when o.delivery = 'ship' then 'posted' else 'collected' end,
    handed_over_on = private.club_date() where id = o.id;
end;
$$;

revoke all on function private.orders_to_supplier(uuid[]), public.send_shop_orders_to_supplier(), public.shop_orders_to_supplier(uuid[])
  from public, anon, authenticated;
grant execute on function public.send_shop_orders_to_supplier() to authenticated;
grant execute on function public.shop_orders_to_supplier(uuid[]) to service_role;
