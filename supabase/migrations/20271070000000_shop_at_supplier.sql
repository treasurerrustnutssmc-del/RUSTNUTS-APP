-- The club shop: an "At the supplier" stage between Paid and Posted/Collected. Once the treasurer has
-- marked an order paid, Chris checks it with the supplier (the quality check) and forwards the supplier's
-- email to the treasurer; the person who runs the shop then marks the order "At the supplier" in the app.
-- (Chris, 2 Dec 2026: "I do all of the QC work with the supplier and then forward the email to the treasurer".)
-- The weekly Monday purchase order and its Make automation are not touched.
--
--   * public.mark_shop_order_at_supplier(uuid): the people who run the shop, a paid order only.
--     Mirrors atSupplierProblem in src/domain/shop.ts.
--   * public.hand_over_shop_order(uuid) now also accepts an order at the supplier, so it can be marked
--     posted or collected when it is back (still from Paid too, for stock that never went to the supplier).
--   * Cancelling is unchanged: held or sent only, so an order at the supplier can no longer be cancelled.
--
-- Safe to run twice. This file changes no data. Moving the one order that is already at the supplier is a
-- separate one-line step, run after this and checked before and after (see the pull request).

-- The new status. Only a column check mentions the list, so drop it and put it back with the new word.
alter table public.shop_orders drop constraint if exists shop_orders_status_check;
alter table public.shop_orders add constraint shop_orders_status_check
  check (status in ('held', 'sent', 'paid', 'at_supplier', 'posted', 'collected', 'cancelled'));

-- Checked with the supplier: a paid order is now with them.
create or replace function public.mark_shop_order_at_supplier(p_order uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.shop_orders;
begin
  perform private.require_member();
  o := private.shop_order(p_order);
  if not private.runs_shop() then raise exception 'Only the people who run the shop can do that.'; end if;
  if o.status <> 'paid' then raise exception 'Only a paid order can go to the supplier.'; end if;
  update public.shop_orders set status = 'at_supplier' where id = o.id;
end;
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

revoke all on function public.mark_shop_order_at_supplier(uuid) from public, anon, authenticated;
grant execute on function public.mark_shop_order_at_supplier(uuid) to authenticated;
