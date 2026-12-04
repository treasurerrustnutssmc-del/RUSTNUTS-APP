import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as rules from '../domain/shop';
import { shopQueues } from '../domain/shopAdmin';
import { homeNeedsYou } from '../domain/homeNeedsYou';
import { club, who } from '../domain/stage4.testkit';
import type { ClubData, ShopOrder, ShopOrderStatus } from '../domain/types';
import * as actions from './shopActions';
import { toShop, type OrderJson } from './shopLive';

const NOW = '2026-12-02T10:00:00.000Z';
const order = (over: Partial<ShopOrder> = {}): ShopOrder => ({
  id: 'cancelled', memberId: 'rider', clientRef: 'cart', buyerName: 'Rider', roadName: null,
  email: 'rider@example.com', phone: null, delivery: 'collect', street: null, suburb: null, state: null,
  postcode: null, shippingMethod: null, subtotalCents: 4500, shippingCents: 0, status: 'cancelled',
  makeSentAt: NOW, makeError: null, paidOn: null, paidCents: null, ledgerEntryId: null, handedOverOn: null,
  cancelledAt: NOW, cancelledBy: 'rider', orderedAt: NOW,
  lines: [{ id: 'line', orderId: 'cancelled', garmentId: null, designName: 'Club', garmentName: 'Tee', size: 'M', colour: 'Black', qty: 1, unitCents: 4500 }],
  ...over,
});
const data = (orders: ShopOrder[] = [order()]): ClubData => club({ shopOrders: orders });
const ctx = (d = data(), member = 'tre') => ({ data: d, me: who(d, member), today: '2026-12-02', now: NOW });

test('only an approved shop runner can archive or restore a visible cancelled order', () => {
  const d = data();
  assert.equal(rules.setShopOrderArchivedProblem(who(d, 'tre'), 'cancelled', d), null);
  assert.equal(rules.setShopOrderArchivedProblem(who(d, 'rider'), 'cancelled', d), 'Only the people who run the shop can do that.');
  assert.equal(rules.setShopOrderArchivedProblem(who(d, 'sec'), 'cancelled', d), 'No such order.');
  assert.equal(rules.setShopOrderArchivedProblem(who(d, 'applicant'), 'cancelled', d), 'Only approved members can do that.');
  assert.equal(rules.setShopOrderArchivedProblem(null, 'cancelled', d), 'Sign in first.');
  assert.equal(rules.setShopOrderArchivedProblem(who(d, 'tre'), 'missing', d), 'No such order.');
  assert.throws(() => actions.setShopOrderArchived(ctx(d, 'rider'), 'cancelled', true), /Only the people who run the shop/);
});

test('every other order status refuses both archive and restore', () => {
  for (const status of ['held', 'sent', 'paid', 'at_supplier', 'posted', 'collected'] as ShopOrderStatus[]) {
    const d = data([order({ status })]);
    for (const archived of [true, false]) {
      assert.throws(() => actions.setShopOrderArchived(ctx(d), 'cancelled', archived), /Only cancelled orders can be archived or restored/);
    }
  }
});

test('archive and restore retain the order, lines and all financial references exactly', () => {
  const original = order({ ledgerEntryId: 'historical-ledger', paidOn: '2026-12-01', paidCents: 4500 });
  const d = data([original]);
  const archived = actions.setShopOrderArchived(ctx(d), 'cancelled', true);
  assert.deepEqual(archived, { ...d, shopOrders: [{ ...original, archivedAt: NOW, archivedBy: 'tre' }] });
  const again = actions.setShopOrderArchived({ ...ctx(archived), now: '2026-12-03T10:00:00.000Z' }, 'cancelled', true);
  assert.deepEqual(again, archived, 'a retry keeps the first archive actor and time');
  const removedActor = data([order({ archivedAt: NOW, archivedBy: null })]);
  assert.deepEqual(actions.setShopOrderArchived({ ...ctx(removedActor), now: '2026-12-03T10:00:00.000Z' }, 'cancelled', true), removedActor,
    'a retry does not replace an archive actor removed since the first action');
  const restored = actions.setShopOrderArchived(ctx(archived), 'cancelled', false);
  assert.deepEqual(restored, { ...d, shopOrders: [{ ...original, archivedAt: null, archivedBy: null }] });
  assert.deepEqual(actions.setShopOrderArchived(ctx(restored), 'cancelled', false), restored);
});

test('routine lists hide archived cancellations, while archive history remains available', () => {
  const archived = order({ archivedAt: NOW, archivedBy: 'tre' });
  const normal = order({ id: 'normal' });
  const active = order({ id: 'active', status: 'sent' });
  const d = data([archived, normal, active]);
  assert.deepEqual(rules.routineShopOrders(d.shopOrders!).map((o) => o.id), ['normal', 'active']);
  assert.deepEqual(shopQueues(d.shopOrders!).done.map((o) => o.id), ['normal']);
  assert.deepEqual(shopQueues(d.shopOrders!).archived.map((o) => o.id), ['cancelled']);
  assert.equal(rules.seesShopOrder(who(d, 'rider'), archived, d), true, 'buyer still has access to retained history');
  assert.deepEqual(rules.routineShopOrders([order({ status: 'paid', archivedAt: NOW })]).map((o) => o.id), ['cancelled'], 'inconsistent stale data must not hide a payable order');
});

test('cancelled orders never create the Home shop action, whether archived or not', () => {
  for (const archivedAt of [undefined, NOW]) {
    const d = data([order({ archivedAt })]);
    assert.equal(homeNeedsYou(who(d, 'tre'), d, '2026-12-02', NOW).some((item) => item.key === 'shop'), false);
  }
});

const raw = (over: Partial<OrderJson> = {}): OrderJson => ({
  id: 'cancelled', member_id: 'rider', client_ref: 'cart', buyer_name: 'Rider', road_name: null, email: '', phone: null,
  delivery: 'collect', street: null, suburb: null, state: null, postcode: null, shipping_method: null,
  subtotal_cents: 4500, shipping_cents: 0, status: 'cancelled', make_sent_at: null, make_error: null,
  paid_on: null, paid_cents: null, ledger_entry_id: null, handed_over_on: null, cancelled_at: NOW,
  cancelled_by: 'rider', ordered_at: NOW, lines: [], ...over,
});

test('live archive fields survive reload, and older payloads remain ordinary orders', () => {
  const older = toShop(null, [raw()]).shopOrders[0];
  assert.equal(older.archivedAt, null);
  assert.equal(older.archivedBy, null);
  const archived = toShop(null, [raw({ archived_at: NOW, archived_by: 'tre' })]).shopOrders[0];
  assert.equal(archived.archivedAt, NOW);
  assert.equal(archived.archivedBy, 'tre');
});
