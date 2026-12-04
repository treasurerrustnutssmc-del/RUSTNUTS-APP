import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { EMPTY_DATA } from '../data/clubContext';
import type { Member, Position } from './types';
import { parseDetail, pageOf, parsePage, recordAccessOf, type AssetCommand, type CustodyCommand, type Working } from '../data/clubAssets/clubAssetContract';
import { assetDecision, custodyDecision, projectDetail, projectCards, projectPeople, projectEvent } from './clubAssets';

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const at = '2026-12-04T12:59:59Z';
const day = '2026-12-04';
const members: Member[] = ['board', 'keeper', 'holder', 'next', 'reader', 'expired', 'audit', 'family', 'erased', 'blocked'].map(name => ({
  id: name, fullName: name, roadName: null, chapterId: 'c', status: name === 'family' ? 'family' : 'full', approval: 'approved',
  joinedOn: null, patchedOn: null, fngStartedOn: null, bio: null, sharePhone: false, appliedOn: null, onHiatus: false,
}));
const positions: Position[] = [
  { id: 'a', memberId: 'board', chapterId: 'c', role: 'treasurer', startedOn: day, endedOn: null },
  { id: 'b', memberId: 'expired', chapterId: 'c', role: 'secretary', startedOn: '2026-11-01', endedOn: null, actingUntil: '2026-12-03' },
  { id: 'c', memberId: 'audit', chapterId: null, role: 'nec_auditor', startedOn: day, endedOn: null },
];
const raw = {
  data: { ...EMPTY_DATA, members, positions }, identityIds: new Set(members.filter(m => m.id !== 'erased').map(m => m.id)),
  labels: [] as { id: string; label: string }[], blocks: [{ blockerId: 'blocked', blockedId: 'board' }], busMeter: null,
};
const decide = (actor: string, time = at, context = raw) => assetDecision(context, actor, time, () => id(4));
const base: Working = {
  subject: { id: id(1), source: 'managed', kind: 'equipment', label: 'Training PA', status: 'active', revision: 3, createdAt: at },
  position: { assetId: id(1), custodianId: 'keeper', place: 'member', holderId: 'holder', returnOn: null, held: false, meterKm: null, meterOn: null },
  offers: [], tasks: [], work: [],
};
type ScenarioInput<C extends CustodyCommand> = C extends CustodyCommand ? Pick<C, 'op' | 'input'> : never;
function run(w: Working, actor: string, draft: ScenarioInput<CustodyCommand>, time = at, context = raw) {
  return custodyDecision(w, { requestId: id(2), assetId: id(1), expected: 3, ...draft } as CustodyCommand, decide(actor, time, context));
}
function success(r: ReturnType<typeof run>) { assert.equal(r.kind, 'public'); return r; }

test('appointment confirms responsibility only, and the due day never confirms receipt', () => {
  const nomination = success(run(base, 'holder', { op: 'offer', input: { recipientId: 'next', dueOn: day } }));
  const appointed = success(run(nomination.next, 'board', { op: 'appoint', input: { memberId: 'reader' } }));
  assert.deepEqual(appointed.next.position, { ...base.position, custodianId: 'reader' });
  assert.equal(appointed.next.offers[0].state, 'pending');
  assert.equal(appointed.next.subject?.revision, 3);
  assert.equal(base.offers.length, 0);
  const received = success(run(appointed.next, 'next', { op: 'accept', input: { offerId: id(4) } }));
  assert.equal(received.next.position?.holderId, 'next');
  assert.equal(received.next.position?.returnOn, day);
  assert.equal(appointed.next.position?.holderId, 'holder');
  assert.equal(run(appointed.next, 'next', { op: 'accept', input: { offerId: id(4) } }, '2026-12-04T13:00:00Z').kind, 'refused');
});
test('appointments, targets, receipt and pickers recheck current identity, bilateral blocks and original authority', () => {
  for (const actor of ['audit', 'expired', 'family', 'erased'])
    assert.equal(run(base, actor, { op: 'appoint', input: { memberId: 'next' } }).kind, 'refused');
  for (const memberId of ['blocked', 'family', 'erased'])
    assert.equal(run(base, 'board', { op: 'appoint', input: { memberId } }).kind, 'refused');
  assert.deepEqual(projectPeople(base, decide('board'), 'custodian', '  BL '), []);
  const stored = success(run(base, 'keeper', { op: 'receive_store', input: {} })).next;
  const offered = success(run(stored, 'keeper', { op: 'offer', input: { recipientId: 'next', dueOn: null } })).next;
  const replaced = success(run(offered, 'board', { op: 'appoint', input: { memberId: 'board' } }));
  assert.deepEqual(replaced.events.map(e => e.action), ['appoint', 'cancel_offer']);
  assert.equal(replaced.next.offers[0].state, 'cancelled');
  const dual = success(run(replaced.next, 'board', { op: 'offer', input: { recipientId: 'next', dueOn: null } })).next;
  assert.equal(dual.offers.at(-1)?.origin, 'store_operator');
  const demoted = { ...raw, data: { ...raw.data, positions: [] } };
  assert.equal(run(dual, 'next', { op: 'accept', input: { offerId: id(4) } }, at, demoted).kind, 'refused');
  const blocked = { ...raw, blocks: [{ blockerId: 'next', blockedId: 'keeper' }] };
  assert.equal(run(offered, 'next', { op: 'accept', input: { offerId: id(4) } }, at, blocked).kind, 'refused');
  assert.equal(run(offered, 'next', { op: 'decline', input: { offerId: id(4) } }, at, blocked).kind, 'public');
});
test('private return dates do not change a bystander card/detail or filter at Melbourne midnight', () => {
  for (const time of [at, '2026-12-04T13:00:00Z']) {
    const d = decide('reader', time);
    const expected = projectDetail(base, d);
    for (const returnOn of [null, '2026-12-03', day, '2026-12-05']) {
      const w: Working = { ...base, position: { ...base.position!, place: 'member', holderId: 'holder', returnOn } };
      assert.deepEqual(projectDetail(w, d), expected);
      assert.equal(projectCards([w], d, 'all').length, 1);
      for (const filter of ['attention', 'mine'] as const)
        assert.deepEqual(projectCards([w], d, filter), []);
    }
  }
  const due: Working = { ...base, position: { ...base.position!, place: 'member', holderId: 'holder', returnOn: day } };
  assert.equal(projectDetail(due, decide('holder'))?.leadCue, 'return_today');
  assert.equal(projectDetail(due, decide('keeper', '2026-12-04T13:00:00Z'))?.leadCue, 'return_overdue');
  assert.equal(projectDetail(due, decide('erased')), null);
});
test('ineligible holders remain in possession until recovery, historical human and system actors differ', () => {
  const d = decide('board', at, { ...raw, identityIds: new Set([...raw.identityIds].filter(x => x !== 'holder')) });
  assert.equal(projectDetail(base, d)?.holderLabel, 'Needs checking');
  assert.equal(projectDetail(base, d)?.leadCue, 'custody_check');
  const returned = success(custodyDecision(base, { requestId: id(2), assetId: id(1), expected: 3, op: 'receive_store', input: {} }, d));
  assert.equal(returned.next.position?.place, 'store');
  const event = { id: id(5), assetId: id(1), at, revision: 3, ordinal: 0, actorId: null } as const;
  assert.equal(projectEvent(base, { ...event, action: 'identity_removed', relatedId: null, change: { kind: 'none' } }, d).actorLabel, null);
  assert.equal(projectEvent(base, { ...event, action: 'register', relatedId: null, change: { kind: 'none' } }, d).actorLabel, 'Former member');
});

// A draft must retain the same discrimination as the submitted command.
// @ts-expect-error a retire operation cannot carry the cost input
const wrongCommand: AssetCommand = { op: 'retire', expected: 1, assetId: id(1), requestId: id(2), input: { workId: id(2), expectedCostVersion: 1, costCents: 0 } };
void wrongCommand;

test('a sampled decision does not acquire subsequent roster, role, label or block changes', () => {
  const current = { ...raw, data: { ...raw.data, members: members.map(m => ({ ...m })), positions: positions.map(p => ({ ...p })) }, blocks: raw.blocks.map(p => ({ ...p })), labels: [{ id: id(7), label: 'Reserved' }] };
  const frozen = decide('board', at, current), before = projectDetail(base, frozen);
  current.data.members.find(m => m.id === 'keeper')!.fullName = 'New keeper';
  current.data.positions[0].endedOn = day;
  current.blocks.push({ blockerId: 'board', blockedId: 'next' });
  current.labels[0].label = 'Available';
  assert.deepEqual(projectDetail(base, frozen), before);
  assert.equal(frozen.policy.blocked('board', 'next'), false);
  assert.equal(frozen.policy.labelTaken('reserved', id(1)), true);
  assert.notDeepEqual(projectDetail(base, decide('board', at, current)), before);
});
test('actual receipt and deliberate release are required before retiring a kit on hold', () => {
  const offered = success(run(base, 'holder', { op: 'offer', input: { recipientId: 'next', dueOn: null } }));
  const held = success(run(offered.next, 'board', { op: 'set_hold', input: { held: true } }));
  assert.deepEqual(held.events.map(e => e.action), ['set_hold', 'cancel_offer']);
  assert.equal(run(held.next, 'board', { op: 'retire', input: {} }).kind, 'refused');
  const stored = success(run(held.next, 'keeper', { op: 'receive_store', input: {} }));
  assert.equal(run(stored.next, 'board', { op: 'retire', input: {} }).kind, 'refused');
  const free = success(run(stored.next, 'board', { op: 'set_hold', input: { held: false } }));
  const retired = success(run(free.next, 'board', { op: 'retire', input: {} }));
  assert.equal(projectDetail(retired.next, decide('keeper')), null);
  assert.deepEqual(projectDetail(retired.next, decide('board'))?.actions, []);
  assert.equal(projectCards([retired.next], decide('board'), 'retired').length, 1);
  assert.deepEqual(projectCards([retired.next], decide('board'), 'all'), []);
});

test('historical events emit only the fields of their public change constructor', () => {
  const row = {
    id: id(10), assetId: id(1), at, revision: 3, ordinal: 0, actorId: 'keeper', action: 'flag', relatedId: id(7),
    change: { kind: 'flag', type: 'damaged', costVersion: 12, writerId: id(50) }
  } as const;
  assert.deepEqual(projectEvent(base, row, decide('keeper')).change, { kind: 'flag', type: 'damaged' });
});
test('registration reserves the Bus anchor and all retained names; appointment never creates storage', () => {
  const empty: Working = { subject: null, position: null, offers: [], tasks: [], work: [] };
  const reg = { op: 'register', assetId: id(10), requestId: id(8), expected: null, input: { kind: 'equipment', label: '  Practice stand  ' } } as const;
  const d = decide('board', at, { ...raw, labels: [{ id: id(6), label: 'Previous KIT' }] });
  const registered = success(custodyDecision(empty, reg, d)).next;
  assert.equal(registered.subject?.label, 'Practice stand');
  assert.equal(registered.position?.place, 'unknown');
  assert.equal(registered.position?.custodianId, null);
  for (const label of [' PREVIOUS kit ', 'Rusty BUS'])
    assert.deepEqual(custodyDecision(empty, { ...reg, input: { ...reg.input, label } }, d), { kind: 'refused', code: 'LABEL_TAKEN' });
  assert.equal(custodyDecision(empty, reg, decide('audit')).kind, 'refused');
  assert.equal(custodyDecision(empty, { ...reg, assetId: '00000000-0000-4000-8000-000000000004' }, d).kind, 'refused');
});

test('a holder and a pending-only recipient cold-decode their own equipment with identical directory labels', () => {
  const sameNames = {
...raw, data: {
...raw.data, members: members.map(m =>
        ['holder', 'next'].includes(m.id) ? { ...m, roadName: 'Twin' } : m)
}
};
  const recipient = decide('next', at, sameNames);
  const nominated = success(run(base, 'holder', { op: 'offer', input: { recipientId: 'next', dueOn: day } })).next;
  const asHolder: Working = { ...nominated, offers: [], position: { ...base.position!, place: 'member', holderId: 'next', returnOn: null } };
  const q = { kind: 'assets', mode: 'demo', actorId: 'next', filter: 'mine', day, read: id(31), cursor: null, limit: 1, canAdd: false, canReadRetired: false } as const;
  const mine = (w: Working) => projectCards([w], recipient, 'mine')[0];
  const held = mine(asHolder), offered = mine(nominated);
  assert.equal(held.canReadHeldReturn, true);
  assert.equal(offered.canReadHeldReturn, false);
  assert.deepEqual(held, { ...offered, canReadHeldReturn: true });
  assert.notEqual(pageOf(q, [held]).view, pageOf(q, [offered]).view);
  const decode = (w: Working, d = recipient) => parseDetail({ v: 1, read: q.read, assetId: id(1), day: d.day, asset: projectDetail(w, d) }, id(1), q.read);
  assert.deepEqual(decode(asHolder).asset?.viewer, { operator: false, staff: false, holder: true, pendingRole: 'none' });
  assert.deepEqual(decode(nominated).asset?.viewer, { operator: false, staff: false, holder: false, pendingRole: 'recipient' });
  assert.deepEqual(decode(nominated, decide('holder')).asset?.viewer, { operator: false, staff: false, holder: true, pendingRole: 'sender' });
  const first = decode(nominated);
  const rights = recordAccessOf(first);
  const records = { kind: 'records', mode: 'demo', actorId: 'next', read: q.read, cursor: null, limit: 1, day, assetId: id(1), assetRevision: 3, stream: 'open' } as const;
  assert.deepEqual(parsePage(pageOf(records, []), records, rights).items, []);
  for (const mismatch of [{ day: '2026-12-05' }, { assetId: id(99) }, { assetRevision: 4 }]) {
    const wrong = { ...records, ...mismatch }; assert.throws(() => parsePage(pageOf(wrong, []), wrong, rights), /INVALID/);
  }
  for (const date of [null, '2026-12-03', day, '2026-12-05']) {
    const w: Working = { ...nominated, position: { ...base.position!, place: 'member', holderId: 'holder', returnOn: date } };
    assert.deepEqual(mine(w), offered);
    assert.deepEqual(decode(w), first);
    assert.deepEqual(projectCards([w], recipient, 'attention'), []);
  }
  assert.throws(() => parsePage(pageOf(q, [{ ...offered, leadCue: 'return_today', attention: true }]), q), /INVALID/);
});
test('a former operator who nominated from storage can see and cancel the pending exchange', () => {
  const stored = success(run(base, 'board', { op: 'receive_store', input: {} })).next;
  const offered = success(run(stored, 'board', { op: 'offer', input: { recipientId: 'next', dueOn: day } })).next;
  const former = decide('board', at, { ...raw, data: { ...raw.data, positions: [] } });
  const reply = parseDetail({ v: 1, read: id(31), assetId: id(1), day, asset: projectDetail(offered, former) }, id(1), id(31));
  assert.deepEqual(reply.asset?.viewer, { operator: false, staff: false, holder: false, pendingRole: 'sender' });
  assert.equal(reply.asset?.canReadHeldReturn, false);
  assert.ok(reply.asset?.actions.includes('cancel_offer'));
});
test('custodian choices skip the current appointee before search and paging, and allow self appointment', () => {
  const d = decide('board');
  assert.deepEqual(projectPeople(base, d, 'custodian', 'keeper'), []);
  assert.deepEqual(projectPeople(base, d, 'custodian', 'board'), [{ id: 'board', label: 'board' }]);
  const matching = { ...raw, data: { ...raw.data, members: members.map(m => ['keeper', 'reader'].includes(m.id) ? { ...m, roadName: 'Training team' } : m) } };
  const q = { kind: 'people', mode: 'demo', actorId: 'board', read: id(31), day, cursor: null, assetId: id(1), purpose: 'custodian', query: 'team', limit: 1, assetRevision: 3 } as const;
  const first = pageOf(q, projectPeople(base, decide('board', at, matching), 'custodian', q.query));
  assert.deepEqual(first.items, [{ id: 'reader', label: 'Training team' }]);
  assert.equal(first.nextCursor, null);
});
