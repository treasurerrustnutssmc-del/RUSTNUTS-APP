-- Isolated fixtures for reversible cancelled-order archiving. Never run against live.
\set ON_ERROR_STOP 1
begin;

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-00000000ac01', 'archive-runner@example.com', now()),
  ('00000000-0000-0000-0000-00000000ac02', 'archive-buyer@example.com', now()),
  ('00000000-0000-0000-0000-00000000ac03', 'archive-pending@example.com', now());
insert into public.members (id, chapter_id, full_name, status, approval)
select v.id::uuid, c.id, v.name, 'full'::member_status, v.approval::approval_state
from (values
  ('00000000-0000-0000-0000-00000000ac01', 'Archive runner', 'approved'),
  ('00000000-0000-0000-0000-00000000ac02', 'Archive buyer', 'approved'),
  ('00000000-0000-0000-0000-00000000ac03', 'Archive pending', 'pending')
) v(id, name, approval) join public.chapters c on c.slug = 'west';
insert into public.shop_runners (member_id) values ('00000000-0000-0000-0000-00000000ac01');
-- Retained historical payment references must be safe even if a cancelled record has them.
insert into public.ledger_entries (id, code, description, amount_cents, received_on, entry_on, state, recorded_by)
values ('00000000-0000-0000-0000-00000000ac20', 'CR-005', 'Archive history fixture', 4500, '2026-12-01', '2026-12-01',
  'paid', '00000000-0000-0000-0000-00000000ac01');
insert into public.shop_orders (id, member_id, client_ref, buyer_name, email, delivery, subtotal_cents, status, cancelled_at, cancelled_by)
values ('00000000-0000-0000-0000-00000000ac10', '00000000-0000-0000-0000-00000000ac02', gen_random_uuid(),
  'Archive buyer', 'archive-buyer@example.com', 'collect', 4500, 'cancelled', now(), '00000000-0000-0000-0000-00000000ac02');
insert into public.shop_order_lines (order_id, design_name, garment_name, size, colour, qty, unit_cents)
values ('00000000-0000-0000-0000-00000000ac10', 'Club', 'Tee', 'M', 'Black', 1, 4500);
update public.shop_orders set paid_on = '2026-12-01', paid_cents = 4500, ledger_entry_id = '00000000-0000-0000-0000-00000000ac20'
where id = '00000000-0000-0000-0000-00000000ac10';

create function pg_temp.try_archive_as(who uuid, stmt text) returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(who::text, ''), true);
  if who is null then set local role anon; else set local role authenticated; end if;
  begin execute stmt;
  exception when others then
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    return sqlerrm;
  end;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  return null;
end $$;

do $$
declare
  runner uuid := '00000000-0000-0000-0000-00000000ac01';
  buyer uuid := '00000000-0000-0000-0000-00000000ac02';
  pending uuid := '00000000-0000-0000-0000-00000000ac03';
  target_order uuid := '00000000-0000-0000-0000-00000000ac10';
  archive_call text := format('select public.set_shop_order_archived(%L, true)', target_order);
  restore_call text := format('select public.set_shop_order_archived(%L, false)', target_order);
  original jsonb;
  original_lines jsonb;
  original_ledger jsonb;
  first_archived_at timestamptz;
  returned jsonb;
  stage text;
begin
  select to_jsonb(o) - 'archived_at' - 'archived_by' into original from public.shop_orders o where o.id = target_order;
  select jsonb_agg(to_jsonb(l) order by l.id) into original_lines from public.shop_order_lines l where l.order_id = target_order;
  select to_jsonb(e) into original_ledger from public.ledger_entries e where e.id = '00000000-0000-0000-0000-00000000ac20';
  assert not has_function_privilege('anon', 'public.set_shop_order_archived(uuid,boolean)', 'execute'), 'anonymous cannot invoke archive';
  assert has_function_privilege('authenticated', 'public.set_shop_order_archived(uuid,boolean)', 'execute'), 'signed-in RPC grant exists';
  assert pg_temp.try_archive_as(buyer, archive_call) = 'Only the people who run the shop can do that.', 'buyer cannot archive';
  assert pg_temp.try_archive_as(buyer, restore_call) = 'Only the people who run the shop can do that.', 'buyer cannot restore';
  assert pg_temp.try_archive_as(pending, archive_call) = 'Only approved members can do that.', 'pending member refused';
  assert pg_temp.try_archive_as(runner, format('select public.set_shop_order_archived(%L, true)', gen_random_uuid())) = 'No such order.', 'missing order refused';
  assert pg_temp.try_archive_as(runner, format('select public.set_shop_order_archived(%L, null)', target_order)) = 'Choose whether to archive the order.', 'null action refused';
  assert pg_temp.try_archive_as(runner, format('update public.shop_orders set archived_at = now() where id = %L', target_order)) is not null,
    'direct table update remains forbidden';

  foreach stage in array array['held', 'sent', 'paid', 'at_supplier', 'posted', 'collected'] loop
    update public.shop_orders set status = stage where id = target_order;
    assert pg_temp.try_archive_as(runner, archive_call) = 'Only cancelled orders can be archived or restored.', 'active archive refused';
    assert pg_temp.try_archive_as(runner, restore_call) = 'Only cancelled orders can be archived or restored.', 'active restore refused';
  end loop;
  update public.shop_orders set status = 'cancelled' where id = target_order;

  assert pg_temp.try_archive_as(runner, archive_call) is null, 'named runner archives';
  select archived_at into first_archived_at from public.shop_orders where id = target_order;
  assert first_archived_at is not null, 'timestamp persisted';
  assert (select archived_by = runner from public.shop_orders where id = target_order), 'actor persisted';
  -- now() is fixed within this test transaction; use an earlier timestamp to detect retry writes.
  first_archived_at := first_archived_at - interval '1 day';
  update public.shop_orders set archived_at = first_archived_at, archived_by = null where id = target_order;
  assert pg_temp.try_archive_as(runner, archive_call) is null, 'archive retry accepted';
  assert (select archived_at = first_archived_at from public.shop_orders where id = target_order), 'retry preserves timestamp';
  assert (select archived_by is null from public.shop_orders where id = target_order), 'retry does not replace a removed actor';
  assert (select to_jsonb(o) - 'archived_at' - 'archived_by' = original from public.shop_orders o where o.id = target_order), 'all order fields preserved';
  assert (select jsonb_agg(to_jsonb(l) order by l.id) = original_lines from public.shop_order_lines l where l.order_id = target_order), 'all lines preserved';

  perform set_config('request.jwt.claim.sub', buyer::text, true);
  set local role authenticated;
  returned := public.shop_orders();
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  assert exists(select 1 from jsonb_array_elements(returned) x where x->>'id' = target_order::text and x->>'archived_at' is not null),
    'buyer retains authorised read access and JSON archive metadata';
  begin
    update public.shop_orders set status = 'paid' where id = target_order;
    raise exception 'constraint allowed an archived active order';
  exception when check_violation then null;
  end;
  assert pg_temp.try_archive_as(runner, restore_call) is null, 'runner restores';
  assert (select archived_at is null and archived_by is null and status = 'cancelled' from public.shop_orders where id = target_order),
    'restored order remains cancelled';
  assert pg_temp.try_archive_as(runner, restore_call) is null, 'restore retry accepted';
  assert (select to_jsonb(o) - 'archived_at' - 'archived_by' = original from public.shop_orders o where o.id = target_order), 'restore preserves history';
  assert (select to_jsonb(e) = original_ledger from public.ledger_entries e where e.id = '00000000-0000-0000-0000-00000000ac20'),
    'linked financial record remains exactly unchanged';
end $$;
rollback;
\echo 'Cancelled-order archive: authorised, reversible, retained history and guarded statuses'
