import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { BUS_ID, pageOf, parsePage, parseDetail, parseCommand, parseOutcome, pickerHash, scopeHash, type AssetCard, type AssetRecord, type RecordAccess } from './clubAssetContract';

const id = (n: number) => '20000000-0000-4000-8000-' + String(n).padStart(12, '0');
const day = '2026-12-04', read = id(30), at = day + 'T01:00:00Z';
const card: AssetCard = { id: id(1), source: 'managed', kind: 'vehicle', label: 'Practice trailer', revision: 1, status: 'active', custodianLabel: 'Pat', holderLabel: 'Club storage', mine: false, canReadHeldReturn: false, attention: false, leadCue: null };
const list = { kind: 'assets', mode: 'demo', actorId: 'person', read, cursor: null, limit: 1, day, filter: 'all', canAdd: false, canReadRetired: false } as const;
const viewer = {operator:false,staff:false,holder:false,pendingRole:'none'} as const;
const access: RecordAccess = {assetId:id(1),assetRevision:3,day, source: 'managed', kind: 'vehicle', status: 'active', operator: false, staff: true };
const records = { kind: 'records', mode: 'demo', actorId: 'person', read, cursor: null, limit: 2, day, assetId: id(1), stream: 'open', assetRevision: 3 } as const;
const encode = (x: unknown) => Buffer.from(JSON.stringify(x)).toString('base64url');
const unpack = (s: string) => JSON.parse(Buffer.from(s, 'base64url').toString());
const hiddenWork = { tag: 'work', id: id(4), taskId: null, kind: 'repair', performedOn: day, note: null, voided: false, cost: { visibility: 'hidden' } } as const;
const flag = { tag: 'task', id: id(5), kind: 'flag', type: 'damaged', state: 'open', dueOn: null, dueKm: null, cue: null, finishedOn: null, disposition: null, instruction: null, completionNote: null } as const;
const decision = { tag: 'event', id: id(6), action: 'finish_task', at, revision: 3, ordinal: 0, actorLabel: 'Former member', relatedId: id(5), change: { kind: 'decision', on: day, reason: 'service_done' } } as const;
test('shared text accepts supplementary characters through the limit and refuses embedded NUL', () => {
  for (const mode of ['demo', 'live'] as const) {
    for (const [op, field, max, input] of [
      ['register', 'label', 80, { kind: 'equipment' }],
      ['add_task', 'instruction', 240, { type: 'routine', dueOn: day, dueKm: null }],
      ['finish_task', 'note', 240, { taskId: id(4), costCents: 0, performedOn: day }],
    ] as const) {
      const cmd = (s: string) => ({ op, requestId: id(8), assetId: id(1), expected: op === 'register' ? null : 1, input: { ...input, [field]: s } });
      assert.doesNotThrow(() => parseCommand(cmd('🧰'.repeat(max)), mode));
      assert.throws(() => parseCommand(cmd('a\u0000b'), mode), /INVALID/);
      assert.throws(() => parseCommand(cmd('🧰'.repeat(max + 1)), mode), /INVALID/);
    }
  }
});
test('receipt replies are exact and bound to the submitted command', () => {
  const c = { requestId: id(8), op: 'set_work_cost', expected: null, assetId: id(1), input: { workId: id(4), expectedCostVersion: 1, costCents: 0 } } as const;
  const ack = { v: 1, requestId: id(8), op: 'set_work_cost', ok: true, assetId: id(1), workId: id(4), costVersion: 2 };
  assert.deepEqual(parseCommand(c, 'live'), c);
  assert.deepEqual(parseOutcome(ack, c, true), ack);
  for (const patch of [{ v: 2 }, { assetId: id(3) }, { requestId: id(3) }, { workId: id(3) }, { op: 'void_work' }, { revision: 1 }, { costVersion: 1 }, { costCents: 0 }])
    assert.throws(() => parseOutcome({ ...ack, ...patch }, c, true));
  assert.throws(() => parseOutcome(ack, c, false));
  assert.deepEqual(parseOutcome({ v: 1, settled: true }, c, false), { v: 1, settled: true });
  assert.throws(() => parseOutcome({ v: 1, settled: true, assetId: id(1) }, c, false));
  assert.throws(() => parseCommand({ ...c, expected: 1 }, 'demo'));
  assert.throws(() => parseCommand({ ...c, input: { ...c.input, actorId: 'board' } }, 'demo'));
  const pub = { ...c, op: 'retire', input: {}, expected: 2 } as const;
  assert.throws(() => parseOutcome({ v: 1, requestId: c.requestId, op: 'retire', ok: true, assetId: id(3), revision: 3 }, pub, true));
});
test('list cursor binds every echo, canonical encoding, row ordering and last returned boundary', () => {
  const rows = [card, { ...card, id: id(2) }];
  const first = parsePage(pageOf(list, rows), list);
  assert.deepEqual(parsePage(first, list), first);
  const tuple = unpack(first.nextCursor!);
  assert.deepEqual(tuple, [1, 'assets', read, scopeHash('demo', 'person'), 'all', first.view, 1, id(1)]);
  const q = { ...list, cursor: first.nextCursor };
  const last = pageOf(q, rows);
  assert.deepEqual(last.items, [rows[1]]);
  assert.equal(last.nextCursor, null);
  assert.deepEqual(parsePage(last, q, undefined, first), last);
  assert.throws(() => parsePage({ ...last, day: '2026-12-05' }, q, undefined, first));
  for (const invalid of [first.nextCursor + '=', encode([...tuple.slice(0, -2), '1', id(1)]), encode([...tuple.slice(0, -1), id(2)]), Buffer.from(JSON.stringify(tuple).replace('[1,', '[1.0,')).toString('base64url')])
    assert.throws(() => parsePage({ ...first, nextCursor: invalid }, list));
  for (const patch of [{ filter: 'mine' }, { read: id(4) }, { after: first.nextCursor }, { v: 2 }, { day: '2026-02-29' }, { items: [{ ...card, cents: 7 }] }, { items: [{ ...card, memberId: id(3) }] }])
    assert.throws(() => parsePage({ ...first, ...patch }, list));
  assert.throws(() => pageOf(q, [{ ...card, label: 'New name' }, rows[1]]), /VIEW_CHANGED/);
  assert.throws(() => pageOf({ ...q, actorId: 'other' }, rows), /INVALID/);
  assert.deepEqual(parsePage(pageOf(list, []), list).items, []);
});
test('picker search hash preserves Unicode scalars and IDs sort by unsigned UTF-8 bytes', () => {
  const q = { kind: 'people', mode: 'demo', actorId: 'person', read, day, cursor: null, limit: 1, assetId: id(1), purpose: 'handover', query: '  ÄBC  ', assetRevision: 1 } as const;
  const people = [{ id: '\u{10000}', label: 'Äbc A' }, { id: '\uE000', label: 'Äbc B' }];
  assert.equal(pickerHash(q.query), createHash('sha256').update('Äbc').digest('hex'));
  const first = pageOf(q, people);
  assert.equal(first.items[0].id, '\uE000');
  assert.deepEqual(parsePage(first, q), first);
  assert.equal(unpack(first.nextCursor!).at(-1), '\uE000');
  assert.throws(() => parsePage({ ...first, queryHash: pickerHash('äbc') }, q));
  assert.throws(() => parsePage(first, { ...q, mode: 'live' }));
  const escaped = Buffer.from(JSON.stringify(unpack(first.nextCursor!)).replace('\uE000', '\\ue000')).toString('base64url');
  assert.throws(() => parsePage({ ...first, nextCursor: escaped }, q));
});
test('read matrix rejects entire malformed pages, hidden money, wrong actor provenance and event ordinal', () => {
  for (const [source, status, staff, operator, stream, row, allowed] of [
    ['managed', 'active', false, false, 'open', flag, true], ['managed', 'active', true, false, 'work', hiddenWork, true],
    ['managed', 'active', false, false, 'work', hiddenWork, false], ['managed', 'active', true, false, 'custody', decision, true],
    ['managed', 'active', true, false, 'decisions', decision, false], ['managed', 'active', true, false, 'open', hiddenWork, false],
    ['managed', 'retired', true, false, 'open', flag, false], ['managed', 'retired', true, true, 'open', flag, false],
    ['rusty_bus', 'active', true, true, 'decisions', decision, true], ['rusty_bus', 'active', true, true, 'custody', decision, false],
    ['rusty_bus', 'active', true, true, 'work', hiddenWork, false], ['rusty_bus', 'active', true, true, 'open', decision, false],
  ] as const) {
    const q = { ...records, assetId: source === 'rusty_bus' ? BUS_ID : id(1), stream };
    const p = pageOf(q, [row]);
    const action = () => parsePage(p, q, { ...access, assetId:q.assetId, source, status, kind: 'vehicle', staff, operator });
    if (allowed)
      assert.deepEqual(action(), p);
    else
      assert.throws(action);
  }
  const q = { ...records, stream: 'custody' } as const, p = pageOf(q, [decision]);
  for (const change of [{ ordinal: 1 }, { actorLabel: null }, { relatedId: null }, { change: { kind: 'decision', on: day, reason: 'found' } }, { change: { kind: 'decision', on: '2026-02-29', reason: 'service_done' } }])
    assert.throws(() => parsePage({ ...p, items: [{ ...decision, ...change }] }, q, access));
  const open = pageOf(records, [flag]);
  assert.throws(() => parsePage({ ...open, items: [flag, { ...flag, id: id(7), dueKm: 0 }] }, records, access));
  const wr = { ...records, stream: 'work' } as const, pw = pageOf(wr, [hiddenWork]);
  assert.throws(() => parsePage({ ...pw, items: [{ ...hiddenWork, cost: { visibility: 'hidden', costVersion: 1 } }] }, wr, access));
  for (const cents of [0, null]) {
    const items: AssetRecord[] = [{ ...hiddenWork, cost: { visibility: 'operator', cents, costVersion: 1 } }];
    const price = pageOf(wr, items);
    assert.deepEqual(parsePage(price, wr, { ...access, operator: true }), price);
    assert.throws(() => parsePage(price, wr, access));
  }
});
test('detail binds subject and sanitizes source-specific affordances', () => {
  const bus = { ...card, viewer, id: BUS_ID, source: 'rusty_bus', kind: 'vehicle', label: 'Rusty Bus', custodianLabel: null, holderLabel: null, place: null, held: null, returnOn: null, meter: null, pending: null, actions: ['flag'], streams: ['open'], openFlags: 0, dueServices: 0, needsReading: 0 };
  const reply = { v: 1, read, day, assetId: BUS_ID, asset: bus };
  assert.deepEqual(parseDetail(reply, BUS_ID, read), reply);
  for (const patch of [{ id: id(7) }, { actions: ['flag', 'receive_store'] }, { streams: ['open', 'work'] }, { returnOn: day }, { custodianLabel: 'Sam' }])
    assert.throws(() => parseDetail({ ...reply, asset: { ...bus, ...patch } }, BUS_ID, read));
});

test('a fresh refusal has no price authority requirement and a nonoperator cannot edit a Bus schedule', () => {
  const c = { requestId: id(8), op: 'set_work_cost', expected: null, assetId: id(1), input: { workId: id(4), expectedCostVersion: 1, costCents: 0 } } as const;
  const refusal = { v: 1, requestId: c.requestId, op: c.op, ok: false, code: 'UNAVAILABLE' };
  assert.deepEqual(parseOutcome(refusal, c, false), refusal);
  const bus = {
    ...card, viewer, id: BUS_ID, source: 'rusty_bus', label: 'Rusty Bus', custodianLabel: null, holderLabel: null,
    place: null, held: null, returnOn: null, meter: null, pending: null, actions: ['add_task'], streams: ['open'], openFlags: 0, dueServices: 0, needsReading: 0
  };
  assert.throws(() => parseDetail({ v: 1, read, day, assetId: BUS_ID, asset: bus }, BUS_ID, read));
});
test('record continuations sort descending event ordinals or ascending task IDs, including their final page', () => {
  const q = { ...records, stream: 'custody', limit: 1 } as const;
  const later = { ...decision, id: id(12), action: 'reopen', ordinal: 1, change: { kind: 'decision', on: day, reason: 'corrected' } } as const;
  const main = { ...decision, id: id(8), action: 'void_work', change: { kind: 'work', on: day, reason: 'voided' } } as const;
  const p = parsePage(pageOf(q, [main, later]), q, access);
  assert.deepEqual(unpack(p.nextCursor!).at(-1), [3, 1]);
  assert.deepEqual(parsePage(p, q, access), p);
  const next = { ...q, cursor: p.nextCursor }, last = pageOf(next, [main, later]);
  assert.deepEqual(parsePage(last, next, access, p).items, [main]);
  assert.throws(() => parsePage({ ...last, items: [later] }, next, access, p));
  const open = { ...records, limit: 1 }, two = [{ ...flag, id: id(10) }, flag], first = pageOf(open, two);
  assert.deepEqual(unpack(first.nextCursor!).at(-1), [flag.id]);
  assert.deepEqual(parsePage(first, open, access).items, [flag]);
  for (const modified of [encode([...unpack(first.nextCursor!).slice(0, -1), [flag.id.toUpperCase().replace('0000', 'AAAA')]]),
  Buffer.from(JSON.stringify(unpack(first.nextCursor!)).replace('[1,', '[01,')).toString('base64url')])
    assert.throws(() => pageOf({ ...open, cursor: modified }, two), /INVALID/);
});
test('the Bus closed task stream has terminal records, while decisions retain the dated attestation', () => {
  const closed = { ...records, assetId: BUS_ID, stream: 'closed' } as const, rights = { ...access, assetId:BUS_ID, source: 'rusty_bus', operator: true } as const;
  const done = { ...flag, kind: 'service', type: 'inspection', state: 'done', dueOn: day, instruction: 'Check stand', finishedOn: day, completionNote: 'Checked' } as const;
  const p = pageOf(closed, [done]);
  assert.deepEqual(parsePage(p, closed, rights).items, [done]);
  for (const patch of [{ finishedOn: null }, { cue: 'due' }, { state: 'open' }, { disposition: 'checked' }])
    assert.throws(() => parsePage({ ...p, items: [{ ...done, ...patch }] }, closed, rights));
  assert.throws(() => parsePage({ ...p, items: [decision] }, closed, rights));
  const managed = { ...closed, assetId: id(1) };
  assert.throws(() => parsePage(pageOf(managed, [done]), managed, access));
  const q = { ...closed, stream: 'decisions' } as const, decisions = pageOf(q, [decision]);
  assert.deepEqual(parsePage(decisions, q, rights).items, [decision]);
  assert.throws(() => parsePage({ ...decisions, items: [{ ...decision, action: 'void_work', change: { kind: 'work', on: day, reason: 'voided' } }] }, q, rights));
});
test('request receipts and drafts preserve op/input discrimination', () => {
  type Draft = import('./clubAssetContract').AssetDraft;
  // @ts-expect-error the draft must not widen its input to a union of all operation payloads
  const bad: Draft = { op: 'set_work_cost', assetId: id(1), expected: null, input: { type: 'routine' } };
  void bad;
});

test('a secondary event requires its matching main event, including across page boundaries', () => {
  const q = { ...records, stream: 'custody', limit: 2 } as const;
  const secondary = { ...decision, id: id(7), ordinal: 1, action: 'cancel_offer', change: { kind: 'cancel', reason: 'appointment_changed' } } as const;
  const appoint = { ...decision, id: id(8), ordinal: 0, action: 'appoint', relatedId: null, change: { kind: 'assignment', fromLabel: 'Old', toLabel: 'New' } } as const;
  assert.deepEqual(parsePage(pageOf(q, [secondary, appoint]), q, access).items, [secondary, appoint]);
  assert.throws(() => parsePage(pageOf(q, [secondary, decision]), q, access));
  assert.throws(() => parsePage(pageOf(q, [secondary]), q, access));
  const q1 = { ...q, limit: 1 }, p = parsePage(pageOf(q1, [secondary, decision]), q1, access), q2 = { ...q1, cursor: p.nextCursor };
  assert.throws(() => parsePage(pageOf(q2, [secondary, decision]), q2, access, p));
});
test('a managed detail cannot publish contradictory flag counts or return cues to a bystander', () => {
  const detail = { ...card, viewer, place: 'store', held: false, returnOn: null, meter: null, pending: null, actions: ['flag'], streams: ['open'], openFlags: 0, dueServices: 0, needsReading: 0 };
  const reply = { v: 1, read, day, assetId: card.id, asset: detail };
  assert.deepEqual(parseDetail(reply, card.id, read), reply);
  assert.throws(() => parseDetail({ ...reply, asset: { ...detail, openFlags: 1 } }, card.id, read));
  const badCard = { ...card, attention: true, leadCue: 'return_today' as const };
  assert.throws(() => parsePage(pageOf(list, [badCard]), list));
});

test('private rows forbid flag instructions, live missing thresholds and nonpending identities in open offers', () => {
  type InternalTask = import('./clubAssetContract').TaskRow;
  type InternalOffer = import('./clubAssetContract').OfferRow;
  const meta = { id: id(7), assetId: id(1), authorId: null, instructionAuthorId: null, completionAuthorId: null, createdAt: at, updatedAt: at, completionNote: null };
  // @ts-expect-error structured member flags never contain private copy
  const privateFlag: InternalTask = { ...meta, kind: 'flag', type: 'damaged', state: 'open', dueOn: null, dueKm: null, finishedOn: null, disposition: null, instruction: 'unstructured' };
  // @ts-expect-error service schedules require a date or km threshold
  const unscheduled: InternalTask = { ...meta, kind: 'service', type: 'routine', state: 'open', dueOn: null, dueKm: null, finishedOn: null, disposition: null, instruction: null };
  // @ts-expect-error original holder authority cannot be attached to a storage offer
  const badOrigin: InternalOffer = { id: id(8), assetId: id(1), senderId: 'a', recipientId: 'b', sourcePlace: 'store', origin: 'holder', dueOn: null, state: 'pending', openedAt: at, endedAt: null };
  void [privateFlag, unscheduled, badOrigin];
});

test('only a nonempty continuation of an accepted page can complete each traversal', () => {
  const people = { kind: 'people', mode: 'demo', actorId: 'person', read, cursor: null, limit: 1, day, assetId: id(1), assetRevision: 3, purpose: 'handover', query: '' } as const;
  const sources = [
    (bad: boolean, prior: boolean) => {
      const rows = [card, { ...card, id: id(2) }], first = parsePage(pageOf(list, rows), list), q = { ...list, cursor: first.nextCursor }, last = pageOf(q, rows);
      return parsePage(bad ? { ...last, items: [], nextCursor: null } : last, q, undefined, prior ? first : undefined);
    },
    (bad: boolean, prior: boolean) => {
      const r = { ...records, limit: 1, stream: 'work' } as const, rows = [hiddenWork, { ...hiddenWork, id: id(7) }], first = parsePage(pageOf(r, rows), r, access);
      const q = { ...r, cursor: first.nextCursor }, last = pageOf(q, rows);
      return parsePage(bad ? { ...last, items: [], nextCursor: null } : last, q, access, prior ? first : undefined);
    },
    (bad: boolean, prior: boolean) => {
      const rows = [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], first = parsePage(pageOf(people, rows), people), q = { ...people, cursor: first.nextCursor }, last = pageOf(q, rows);
      return parsePage(bad ? { ...last, items: [], nextCursor: null } : last, q, undefined, prior ? first : undefined);
    }
  ];
  for (const check of sources) {
    assert.equal(check(false, true).items.length, 1);
    assert.throws(() => check(true, true), /INVALID/);
    assert.throws(() => check(false, false), /INVALID/);
  }
  assert.deepEqual(parsePage(pageOf(records, []), records, { ...access, status: 'retired', operator: true }).items, []);
  assert.deepEqual(parsePage(pageOf(people, []), people).items, []);
  const self = [{ id: 'person', label: 'Self' }];
  assert.throws(() => parsePage(pageOf(people, self), people), /INVALID/);
  const appointment = { ...people, purpose: 'custodian' } as const;
  assert.deepEqual(parsePage(pageOf(appointment, self), appointment).items, self);
});
test('cold detail validates offer expiry, storage retirement, unknown location and exact viewer scope', () => {
  const asset = { ...card, place: 'member', holderLabel: 'Twin', mine: true, held: false, pending: { id: id(4), recipientLabel: 'Twin', dueOn: day }, returnOn: null, meter: null, actions: ['accept', 'decline'], streams: ['open'], openFlags: 0, dueServices: 0, needsReading: 0, viewer: { ...viewer, pendingRole: 'recipient' } };
  const decode = (patch: object) => parseDetail({ v: 1, assetId: card.id, read, day, asset: { ...asset, ...patch } }, card.id, read);
  assert.ok(decode({}).asset);
  const expired = { ...asset.pending, dueOn: '2026-12-03' };
  assert.ok(decode({ pending: expired, actions: ['decline'] }).asset);
  assert.throws(() => decode({ pending: expired }), /INVALID/);
  for (const invalidViewer of [{ ...viewer, operator: true }, { ...viewer, pendingRole: 'friend' }, { ...viewer, actorId: 'private' }, { holder: false, staff: false, pendingRole: 'none' }])
    assert.throws(() => decode({ viewer: invalidViewer }), /INVALID/);
  assert.throws(() => decode({ canReadHeldReturn: true }), /INVALID/);
  const op = { viewer: { ...viewer, operator: true, staff: true }, mine: false, canReadHeldReturn: true, actions: ['retire'], streams: ['open', 'closed', 'work', 'custody'], pending: null };
  assert.throws(() => decode(op), /INVALID/);
  assert.ok(decode({ ...op, place: 'store', holderLabel: 'Club storage' }).asset);
  assert.throws(() => decode({ ...op, place: 'store', held: true, leadCue: 'hold', attention: true }), /INVALID/);
  for (const place of ['unknown', 'recheck']) {
    const unresolved = { ...op, actions: [], place };
    assert.throws(() => decode(unresolved), /INVALID/);
    for (const high of [{ openFlags: 1, leadCue: 'flag' }, { held: true, leadCue: 'hold' }, { leadCue: 'custody_check' }])
      assert.ok(decode({ ...unresolved, attention: true, ...high }).asset);
  }
});
test('ordinary meter history forbids reversals and unchanged readings; operator corrections can reduce or clear', () => {
  const q = { ...records, stream: 'custody' } as const;
  function reading(action: 'set_meter' | 'correct_meter', toOn: string | null, toKm: number | null) {
    const event = { ...decision, action, relatedId: null, change: { kind: 'reading', fromOn: '2026-12-03', fromKm: 100, toOn, toKm } } as const;
    return parsePage(pageOf(q, [event]), q, access);
  }
  for (const [on, km] of [['2026-12-02', 100], ['2026-12-03', 99], ['2026-12-02', 90], ['2026-12-03', 100]] as const)
    assert.throws(() => reading('set_meter', on, km), /INVALID/);
  assert.equal(reading('set_meter', '2026-12-03', 101).items.length, 1);
  assert.equal(reading('set_meter', day, 100).items.length, 1);
  assert.equal(reading('correct_meter', '2026-12-02', 90).items.length, 1);
  assert.equal(reading('correct_meter', null, null).items.length, 1);
});

test('a raw transport page cannot be passed as accepted traversal evidence', () => {
  const rawFirst = pageOf(list, [card, { ...card, id: id(2) }]);
  const query = { ...list, cursor: rawFirst.nextCursor };
  const certificationWithoutDecoding = () => {
    // @ts-expect-error only a page returned from the decoder carries traversal evidence
    return parsePage(pageOf(query, [card, { ...card, id: id(2) }]), query, undefined, rawFirst);
  };
  void certificationWithoutDecoding;
});
