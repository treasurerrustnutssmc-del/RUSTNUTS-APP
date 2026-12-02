-- Hide cancelled test orders from routine lists without deleting their history or financial links.
-- Mirrors setShopOrderArchivedProblem / setShopOrderArchived in the app and demo.
alter table public.shop_orders add column if not exists archived_at timestamptz;
alter table public.shop_orders add column if not exists archived_by uuid references public.members(id) on delete set null;
create index if not exists shop_orders_archived_by on public.shop_orders (archived_by);
alter table public.shop_orders drop constraint if exists shop_orders_archive_cancelled_check;
alter table public.shop_orders add constraint shop_orders_archive_cancelled_check
  check (archived_at is null or status = 'cancelled');

-- Existing RPC reads keep archived records available to their existing authorised readers.
create or replace function private.shop_order_json(o public.shop_orders)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', o.id, 'member_id', o.member_id, 'client_ref', o.client_ref, 'buyer_name', o.buyer_name, 'road_name', o.road_name,
    'email', o.email, 'phone', o.phone, 'delivery', o.delivery, 'street', o.street, 'suburb', o.suburb, 'state', o.state,
    'postcode', o.postcode, 'shipping_method', o.shipping_method, 'subtotal_cents', o.subtotal_cents, 'shipping_cents', o.shipping_cents,
    'status', o.status, 'make_sent_at', o.make_sent_at, 'make_error', o.make_error, 'paid_on', o.paid_on, 'paid_cents', o.paid_cents,
    'ledger_entry_id', o.ledger_entry_id, 'handed_over_on', o.handed_over_on, 'cancelled_at', o.cancelled_at, 'cancelled_by', o.cancelled_by,
    'archived_at', o.archived_at, 'archived_by', o.archived_by, 'ordered_at', o.ordered_at,
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id, 'order_id', l.order_id, 'garment_id', l.garment_id, 'design_name', l.design_name, 'garment_name', l.garment_name,
        'size', l.size, 'colour', l.colour, 'qty', l.qty, 'unit_cents', l.unit_cents) order by l.design_name, l.garment_name, l.size, l.colour)
      from public.shop_order_lines l where l.order_id = o.id), '[]'::jsonb));
$$;
revoke all on function private.shop_order_json(public.shop_orders) from public, anon, authenticated;

-- Table writes stay unavailable to callers; the definer RPC checks membership, visibility and role,
-- then operates on the row lock obtained by private.shop_order. Neither action changes order status.
create or replace function public.set_shop_order_archived(p_order uuid, p_archived boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_member(); o public.shop_orders;
begin
  o := private.shop_order(p_order);
  if not private.runs_shop() then raise exception 'Only the people who run the shop can do that.'; end if;
  if o.status <> 'cancelled' then raise exception 'Only cancelled orders can be archived or restored.'; end if;
  if p_archived is null then raise exception 'Choose whether to archive the order.'; end if;
  if p_archived then
    -- A repeated request preserves the original archive actor/time, including an actor since removed.
    if o.archived_at is null then
      update public.shop_orders set archived_at = now(), archived_by = me where id = o.id;
    end if;
  else
    update public.shop_orders set archived_at = null, archived_by = null where id = o.id;
  end if;
end;
$$;
revoke all on function public.set_shop_order_archived(uuid, boolean) from public, anon, authenticated;
grant execute on function public.set_shop_order_archived(uuid, boolean) to authenticated;
